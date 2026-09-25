import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Project } from '../store/types'

// Stands in for the Mac app's Rust side: plan files keyed by id, saved only
// if unchanged since the version the save was based on (as plans.rs does).
const files = new Map<string, { json: string; updated: number }>()
const calls: string[] = []
let failNext = false
/** Runs just before the next save reaches "disk", like Claude writing in between. */
let beforeNextSave: (() => void) | null = null
/** Plans/History entries, as plans.rs keeps them. */
const history: { id: string; name: string }[] = []
const kept = (id: string) => history.filter((h) => h.id === id).map((h) => h.name)
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: vi.fn(async (cmd: string, args: { id: string; json: string; updated: number; base: number | null; keepPrevious?: boolean }) => {
    calls.push(`${cmd}${args?.id ? ` ${args.id}` : ''}`)
    if (cmd === 'load_plans') return [...files].map(([id, f]) => ({ id, ...f }))
    if (cmd === 'read_plan') return files.has(args.id) ? { id: args.id, ...files.get(args.id)! } : null
    if (cmd === 'take_open_request') return null
    if (cmd === 'keep_version') return void history.push({ id: args.id, name: nameOf(args.json) })
    if (failNext) {
      failNext = false
      throw new Error('disk full')
    }
    // Early steps take longest to write, so without a queue they'd land last.
    const step = cmd === 'save_plan' ? /^Step (\d+)$/.exec(JSON.parse(args.json).name) : null
    if (step) await new Promise((r) => setTimeout(r, 20 - Number(step[1])))
    if (cmd === 'save_plan') {
      const sneak = beforeNextSave
      beforeNextSave = null
      sneak?.()
      const cur = files.get(args.id)
      if (cur && cur.updated !== args.base) return { status: 'conflict', ...cur }
      if (cur && args.keepPrevious) history.push({ id: args.id, name: nameOf(cur.json) })
      files.set(args.id, { json: args.json, updated: args.updated })
      return { status: 'saved' }
    }
    if (cmd === 'delete_plan') files.delete(args.id)
  }),
}))
// The folder watcher's events, fired by the tests.
const handlers: Record<string, (e: { payload: unknown }) => unknown> = {}
vi.mock('@tauri-apps/api/event', () => ({ listen: async (name: string, cb: (e: { payload: unknown }) => unknown) => ((handlers[name] = cb), () => {}) }))
const watcherSees = (id: string) => handlers['plans-changed']({ payload: [id] })
function nameOf(json: string) {
  try {
    return JSON.parse(json).name as string
  } catch {
    return '(unreadable)'
  }
}
/** Claude's write, straight to the "file", as the MCP server does. */
const claudeWrites = (id: string, p: Project) => files.set(id, { json: JSON.stringify(p), updated: Date.now() + 1 })

const { planCopies, loadPlansFromDisk, watchDisk } = await import('./disk')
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
    await watchDisk({ changed: (id, p, fromConflict) => useStore.getState().applyExternalPlan(id, p, fromConflict), open: () => {} })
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

  it("never writes over a change Claude made just before the person's edit", async () => {
    const st = useStore.getState()
    const id = st.planId
    const claude = { ...st.project, name: 'Claude furnished it' }
    // Claude's write lands after the person's edit but before it's saved.
    beforeNextSave = () => claudeWrites(id, claude)
    st.commit((p) => void (p.name = 'Person moved a chair'))
    await idle()
    expect(nameOnDisk(id)).toBe('Claude furnished it')
    expect(useStore.getState().project.name).toBe('Claude furnished it')
    expect(kept(id)).toContain('Person moved a chair')
    // The person's version is one Undo away, and undoing saves it on top,
    // keeping Claude's in History.
    useStore.getState().undo()
    await idle()
    expect(useStore.getState().project.name).toBe('Person moved a chair')
    expect(nameOnDisk(id)).toBe('Person moved a chair')
    expect(kept(id)).toContain('Claude furnished it')
  })

  it("keeps Claude's change that arrives during a drag, and shows it when the drag ends", async () => {
    const st = useStore.getState()
    const id = st.planId
    st.begin()
    st.live((p) => void (p.name = 'Dragging'))
    // Claude writes twice mid-drag; the watcher reports both.
    claudeWrites(id, { ...st.project, name: 'Claude v2' })
    await watcherSees(id)
    await new Promise((r) => setTimeout(r, 5))
    claudeWrites(id, { ...st.project, name: 'Claude v3' })
    await watcherSees(id)
    st.live((p) => void (p.name = 'Dragging'))
    // The drag's own timed save must not write over Claude's version.
    await new Promise((r) => setTimeout(r, 500))
    expect(nameOnDisk(id)).toBe('Claude v3')
    useStore.getState().end()
    await idle()
    expect(useStore.getState().project.name).toBe('Claude v3')
    expect(nameOnDisk(id)).toBe('Claude v3')
    // Undo gives back the drag.
    useStore.getState().undo()
    expect(useStore.getState().project.name).toBe('Dragging')
  })

  it('keeps the drag in History when Claude changes two plans during it', async () => {
    const st = useStore.getState()
    const open = st.planId
    storage.writeLocalPlan('second', plan('Second plan'), Date.now())
    st.begin()
    st.live((p) => void (p.name = 'Dragged in the open plan'))
    claudeWrites(open, { ...st.project, name: 'Claude changed the open plan' })
    await watcherSees(open)
    claudeWrites('second', plan('Claude changed the second plan'))
    await watcherSees('second')
    st.live((p) => void (p.name = 'Dragged in the open plan'))
    useStore.getState().end()
    await idle()
    // Roomy follows Claude to the second plan, and the drag isn't lost.
    expect(useStore.getState().planId).toBe('second')
    expect(kept(open)).toContain('Dragged in the open plan')
    expect(nameOnDisk(open)).toBe('Claude changed the open plan')
  })

  it("doesn't pull the person back to a plan whose save met Claude's change", async () => {
    const other = useStore.getState().planId
    useStore.getState().openPlan('fromDisk')
    const onA = useStore.getState()
    beforeNextSave = () => claudeWrites('fromDisk', { ...onA.project, name: 'Claude on A' })
    onA.commit((p) => void (p.name = 'Person on A'))
    // The person switches away before the save runs.
    useStore.getState().openPlan(other)
    await idle()
    expect(useStore.getState().planId).toBe(other)
    expect(nameOnDisk('fromDisk')).toBe('Claude on A')
    expect(kept('fromDisk')).toContain('Person on A')
  })

  it('keeps an unreadable plan file in History instead of dropping the save', async () => {
    const id = useStore.getState().planId
    files.set(id, { json: '{ half written', updated: Date.now() + 5 })
    useStore.getState().commit((p) => void (p.name = 'Saved over the broken file'))
    await idle()
    expect(nameOnDisk(id)).toBe('Saved over the broken file')
    expect(kept(id)).toContain('(unreadable)')
    expect(useStore.getState().saveError).toBeNull()
  })

  it("tells Claude's version apart from its own write in the same millisecond", async () => {
    const id = useStore.getState().planId
    useStore.getState().commit((p) => void (p.name = 'Own write'))
    await idle()
    const t = files.get(id)!.updated
    files.set(id, { json: JSON.stringify({ ...useStore.getState().project, name: 'Claude, same ms' }), updated: t })
    await watcherSees(id)
    expect(useStore.getState().project.name).toBe('Claude, same ms')
  })

  it('moves deleted plans off the list on disk', async () => {
    useStore.getState().deletePlan('fromCache')
    await idle()
    expect(files.has('fromCache')).toBe(false)
    expect(calls).toContain('delete_plan fromCache')
  })
})
