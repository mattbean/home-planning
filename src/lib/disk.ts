import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Project } from '../store/types'
import { listPlans, loadPlan, setMirror, validate, writeLocalPlan, type PlanMeta } from './storage'

/**
 * In the Mac app every plan is also a JSON file in
 * ~/Library/Application Support/com.mattbean.roomy/Plans. The files are the
 * lasting copy: WebKit's localStorage is small and can be lost, so here it's
 * only a fast cache that the files refill on each launch.
 */

interface StoredPlan {
  id: string
  json: string
  updated: number
}

type Status = { ok: true } | { ok: false; message: string }
let report: (status: Status) => void = (s) => {
  if (!s.ok) console.error(s.message)
}
/** Hears whether the latest write to disk worked. */
export function onDiskStatus(fn: (status: Status) => void) {
  report = fn
}

/** Which plans to copy each way: whichever side is missing a plan or has an older copy gets the newer one. */
export function planCopies(local: Pick<PlanMeta, 'id' | 'updated'>[], disk: Pick<StoredPlan, 'id' | 'updated'>[]) {
  const localTime = new Map(local.map((m) => [m.id, m.updated]))
  const diskTime = new Map(disk.map((d) => [d.id, d.updated]))
  return {
    toLocal: disk.filter((d) => (localTime.get(d.id) ?? -1) < d.updated).map((d) => d.id),
    toDisk: local.filter((m) => (diskTime.get(m.id) ?? -1) < m.updated).map((m) => m.id),
  }
}

// One write at a time, in the order the edits happened.
let queue: Promise<void> = Promise.resolve()
function enqueue(task: () => Promise<unknown>) {
  queue = queue.then(
    () =>
      task().then(
        () => report({ ok: true }),
        (e) => report({ ok: false, message: String(e) }),
      ),
  )
}
/** Resolves once every write so far has reached disk (or failed). */
export const flushDisk = () => queue

// The time of each plan's latest save from this app, so the folder watcher
// can tell Roomy's own writes from Claude's.
const ownWrites = new Map<string, number>()
const saveToDisk = (id: string, p: Project, updated: number) => {
  ownWrites.set(id, updated)
  enqueue(() => invoke('save_plan', { id, json: JSON.stringify(p), updated }))
}

/** Loads the plan files into the cache and sends every later change to disk. Must run before the store loads. */
export async function loadPlansFromDisk() {
  if (!isTauri()) return
  try {
    const files = await invoke<StoredPlan[]>('load_plans')
    const readable = new Map<string, { project: Project; updated: number }>()
    for (const f of files) {
      let project: Project | null = null
      try {
        project = validate(JSON.parse(f.json))
      } catch {
        // Falls through to the warning below.
      }
      if (project) readable.set(f.id, { project, updated: f.updated })
      else console.warn(`Skipped ${f.id}.json: it isn't a readable plan`)
    }
    const { toLocal, toDisk } = planCopies(listPlans(), files)
    for (const id of toLocal) {
      const f = readable.get(id)
      if (f) writeLocalPlan(id, f.project, f.updated)
    }
    const times = new Map(listPlans().map((m) => [m.id, m.updated]))
    for (const id of toDisk) {
      // Never overwrite a file we couldn't read: it may still be recoverable by hand.
      if (files.some((f) => f.id === id) && !readable.has(id)) continue
      const p = loadPlan(id)
      if (p) saveToDisk(id, p, times.get(id)!)
    }
  } catch (e) {
    report({ ok: false, message: `Couldn't read your saved plans: ${e}` })
  }
  setMirror({
    save: saveToDisk,
    remove: (id) => enqueue(() => invoke('delete_plan', { id })),
  })
}

interface Watchers {
  /** A plan changed on disk from outside Roomy (Claude, through the MCP server). */
  changed(id: string, project: Project): void
  /** Claude asked to show a plan. */
  open(id: string): void
}

/** Reads one plan file into the cache if it's newer than the cached copy. */
async function refresh(id: string): Promise<Project | null> {
  const f = await invoke<StoredPlan | null>('read_plan', { id })
  if (!f || ownWrites.get(id) === f.updated) return null
  const cached = listPlans().find((m) => m.id === id)
  if (cached && cached.updated >= f.updated) return null
  let project: Project | null = null
  try {
    project = validate(JSON.parse(f.json))
  } catch {
    // A plan being written by hand; the next change will read it whole.
  }
  if (project) writeLocalPlan(id, project, f.updated)
  return project
}

/** Follows changes Claude makes to the plan files while Roomy is open. */
export async function watchDisk(on: Watchers) {
  if (!isTauri()) return
  const { listen } = await import('@tauri-apps/api/event')
  await listen<string[]>('plans-changed', async (e) => {
    for (const id of e.payload) {
      const project = await refresh(id).catch(() => null)
      if (project) on.changed(id, project)
    }
  })
  const openRequested = async () => {
    const id = await invoke<string | null>('take_open_request')
    if (!id) return
    await refresh(id).catch(() => null)
    on.open(id)
  }
  await listen('open-requested', openRequested)
  // A request made while Roomy was closed.
  await openRequested()
}
