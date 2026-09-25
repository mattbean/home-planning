import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Project } from '../store/types'

// Stands in for the Mac app's Rust side: plan files keyed by id.
const files = new Map<string, { json: string; updated: number }>()
const calls: string[] = []
let failNext = false
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: vi.fn(async (cmd: string, args: { id: string; json: string; updated: number }) => {
    calls.push(`${cmd}${args?.id ? ` ${args.id}` : ''}`)
    if (cmd === 'load_plans') return [...files].map(([id, f]) => ({ id, ...f }))
    if (failNext) {
      failNext = false
      throw new Error('disk full')
    }
    // Early steps take longest to write, so without a queue they'd land last.
    const step = cmd === 'save_plan' ? /^Step (\d+)$/.exec(JSON.parse(args.json).name) : null
    if (step) await new Promise((r) => setTimeout(r, 20 - Number(step[1])))
    if (cmd === 'save_plan') files.set(args.id, { json: args.json, updated: args.updated })
    if (cmd === 'delete_plan') files.delete(args.id)
  }),
}))

const { planCopies, loadPlansFromDisk } = await import('./disk')
const storage = await import('./storage')
const { sampleProject } = await import('../store/sample')
const plan = (name: string): Project => ({ ...sampleProject(), name })
const idle = () => new Promise((r) => setTimeout(r, 150))
const nameOnDisk = (id: string) => JSON.parse(files.get(id)!.json).name

describe('planCopies', () => {
  it('copies whichever side is missing a plan or older', () => {
    const local = [
      { id: 'same', updated: 5 },
      { id: 'localNewer', updated: 9 },
      { id: 'onlyLocal', updated: 1 },
      { id: 'diskNewer', updated: 2 },
    ]
    const disk = [
      { id: 'same', updated: 5 },
      { id: 'localNewer', updated: 3 },
      { id: 'onlyDisk', updated: 1 },
      { id: 'diskNewer', updated: 8 },
    ]
    expect(planCopies(local, disk)).toEqual({ toLocal: ['onlyDisk', 'diskNewer'], toDisk: ['localNewer', 'onlyLocal'] })
  })
})

describe('Mac app storage', () => {
  let useStore: typeof import('../store/store').useStore

  beforeAll(async () => {
    // Before launch: one plan only on disk, one only in the old cache, one unreadable file.
    files.set('fromDisk', { json: JSON.stringify(plan('From disk')), updated: 1000 })
    files.set('broken', { json: '{ not json', updated: 1 })
    storage.writeLocalPlan('fromCache', plan('From cache'), 2000)
    storage.writeLocalPlan('broken', plan('Cached copy of broken'), 3000)
    storage.setCurrentPlan('fromDisk')

    await loadPlansFromDisk()
    await idle()
    // The store reads saved plans when it's imported, as in main.tsx.
    useStore = (await import('../store/store')).useStore
  })

  it('restores plans from their files and writes cached plans out', () => {
    expect(storage.loadPlan('fromDisk')?.name).toBe('From disk')
    expect(nameOnDisk('fromCache')).toBe('From cache')
    expect(files.get('fromCache')!.updated).toBe(2000)
  })

  it("doesn't overwrite a file it couldn't read", () => {
    expect(files.get('broken')!.json).toBe('{ not json')
  })

  it('opens the last plan', () => {
    expect(useStore.getState().planId).toBe('fromDisk')
  })

  it('writes each change to disk right away', async () => {
    useStore.getState().commit((p) => void (p.name = 'Renamed'))
    await idle()
    expect(nameOnDisk('fromDisk')).toBe('Renamed')
  })

  it('writes a drag once, when it ends', async () => {
    const st = useStore.getState()
    const before = calls.length
    st.begin()
    for (let i = 0; i < 5; i++) st.live((p) => void (p.name = `Dragging ${i}`))
    await idle()
    expect(calls.length).toBe(before)
    st.end()
    await idle()
    expect(calls.slice(before)).toEqual(['save_plan fromDisk'])
    expect(nameOnDisk('fromDisk')).toBe('Dragging 4')
  })

  it('reports a failed write, and clears it when the next one works', async () => {
    failNext = true
    useStore.getState().commit((p) => void (p.name = 'Lost?'))
    await idle()
    expect(useStore.getState().saveError).toContain('disk full')
    expect(useStore.getState().toast?.text).toMatch(/Couldn't save/)
    useStore.getState().commit((p) => void (p.name = 'Kept'))
    await idle()
    expect(useStore.getState().saveError).toBeNull()
    expect(nameOnDisk('fromDisk')).toBe('Kept')
  })

  it('writes in the order changes happen', async () => {
    const st = useStore.getState()
    for (let i = 0; i < 20; i++) st.commit((p) => void (p.name = `Step ${i}`))
    // The queued writes take 20 + 19 + … + 1 ms.
    await new Promise((r) => setTimeout(r, 400))
    expect(nameOnDisk('fromDisk')).toBe('Step 19')
  })

  it("shows Claude's change to the open plan as one undoable step, without saving it back", async () => {
    const st = useStore.getState()
    const before = st.project
    const saves = calls.length
    const changed = { ...before, name: 'Changed by Claude' }
    st.applyExternalPlan(st.planId, changed)
    await idle()
    expect(useStore.getState().project.name).toBe('Changed by Claude')
    expect(calls.slice(saves).filter((c) => c.startsWith('save_plan'))).toEqual([])
    expect(useStore.getState().toast?.text).toMatch(/Claude updated/)
    // Undo brings back what the person had, and that is saved.
    useStore.getState().undo()
    await idle()
    expect(useStore.getState().project).toBe(before)
    expect(nameOnDisk(useStore.getState().planId)).toBe(before.name)
  })

  it("switches to a plan Claude changes while another is open", async () => {
    const other = plan('Claude’s new plan')
    storage.writeLocalPlan('newOne', other, Date.now())
    useStore.getState().applyExternalPlan('newOne', other)
    expect(useStore.getState().planId).toBe('newOne')
    expect(useStore.getState().project.name).toBe('Claude’s new plan')
  })

  it('moves deleted plans off the list on disk', async () => {
    useStore.getState().deletePlan('fromCache')
    await idle()
    expect(files.has('fromCache')).toBe(false)
    expect(calls).toContain('delete_plan fromCache')
  })
})
