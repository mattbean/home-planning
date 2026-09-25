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

// Every save names the file version it was based on, and the Rust side
// refuses it if the file changed since (Claude edited it); a lock shared with
// the MCP server makes that check and the write one step. A version is its
// file time plus a hash of its text.
//
// Nothing the person made is ever only in memory: a version that can't reach
// the plan file (Claude's came first, or it was queued before Claude's) goes
// to Plans/History/<id>/, and so does a version from Claude that the app
// writes over. Claude's plan_history and revert_plan read that folder.
interface Version {
  t: number
  h: number
}
/** Each plan's file version as this app last knew it. */
const landed = new Map<string, Version>()
/** This app's recent writes per plan: time → hash, so the watcher can skip them. */
const ownWrites = new Map<string, Map<number, number>>()
/** Counts Claude's versions taken per plan; saves queued before one are kept aside, not written. */
const era = new Map<string, number>()
let startupLoaded = false

/** FNV-1a, enough to tell two versions saved in the same millisecond apart. */
function hash(s: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}
const isOwn = (id: string, t: number, h: number) => ownWrites.get(id)?.get(t) === h
const isKnown = (id: string, t: number, h: number) => (landed.get(id)?.t === t && landed.get(id)?.h === h) || isOwn(id, t, h)
function markOwn(id: string, t: number, h: number) {
  const own = ownWrites.get(id) ?? new Map<number, number>()
  own.set(t, h)
  if (own.size > 50) own.delete(own.keys().next().value!)
  ownWrites.set(id, own)
}
function parse(json: string): Project | null {
  try {
    return validate(JSON.parse(json))
  } catch {
    return null
  }
}
/** Puts a version of a plan in its History folder. Runs inside a queued task. */
const keep = (id: string, json: string, t = Date.now()) => invoke('keep_version', { id, json, updated: t })

type SaveResult = { status: 'saved' } | { status: 'conflict'; json: string; updated: number }

const saveToDisk = (id: string, p: Project, updated: number) => {
  const json = JSON.stringify(p)
  const h = hash(json)
  const startedIn = era.get(id) ?? 0
  enqueue(async () => {
    // Claude's version replaced the one this was based on: keep this one aside.
    if ((era.get(id) ?? 0) !== startedIn) return void (await keep(id, json))
    for (let attempt = 0; attempt < 3; attempt++) {
      const base = landed.get(id)
      // Always later than the version it replaces, so each version has its own time.
      const t = Math.max(updated, (base?.t ?? 0) + 1)
      markOwn(id, t, h)
      const res = await invoke<SaveResult>('save_plan', { id, json, updated: t, base: base?.t ?? null, keepPrevious: !!base && !isOwn(id, base.t, base.h) })
      if (res.status === 'saved') return void landed.set(id, { t, h })
      const theirs = hash(res.json)
      // One of this app's own writes that it lost track of: save on top of it.
      if (isOwn(id, res.updated, theirs)) {
        landed.set(id, { t: res.updated, h: theirs })
        continue
      }
      const project = parse(res.json)
      if (!project) {
        // The file was changed outside Roomy and can't be read: keep it in History, then save over it.
        await keep(id, res.json, res.updated)
        landed.set(id, { t: res.updated, h: theirs })
        continue
      }
      // Claude changed the plan first. Keep the person's version and show Claude's.
      await keep(id, json)
      accept(id, res.json, res.updated, project, true)
      return
    }
    throw new Error(`Couldn't save “${p.name}”: its file kept changing. Your change is saved with the next one.`)
  })
}

/** Keeps a version that's on screen but will never be saved (Claude's came first). */
export function keepVersion(id: string, p: Project) {
  if (isTauri()) enqueue(() => keep(id, JSON.stringify(p)))
}

let onExternal: ((id: string, project: Project, fromConflict: boolean) => void) | null = null

/** Takes a version of a plan that came from outside Roomy, unless it's already known or unreadable. */
function accept(id: string, json: string, updated: number, parsed: Project | null = null, fromConflict = false) {
  const h = hash(json)
  if (isKnown(id, updated, h)) return
  const project = parsed ?? parse(json)
  // Unreadable (edited by hand, half written): the next save keeps it in History.
  if (!project) return
  landed.set(id, { t: updated, h })
  era.set(id, (era.get(id) ?? 0) + 1)
  writeLocalPlan(id, project, updated)
  onExternal?.(id, project, fromConflict)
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
      // An unreadable file stays unknown, so the first save keeps it in History before replacing it.
      if (project) landed.set(f.id, { t: f.updated, h: hash(f.json) })
    }
    startupLoaded = true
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
    remove: (id) => {
      era.set(id, (era.get(id) ?? 0) + 1)
      enqueue(async () => {
        await invoke('delete_plan', { id })
        landed.delete(id)
      })
    },
  })
  // The store reads the cache next, so let the writes above settle first.
  await queue
}

interface Watchers {
  /**
   * A plan changed on disk from outside Roomy (Claude, through the MCP
   * server). `fromConflict`: found while saving the person's change, which is
   * already kept in History.
   */
  changed(id: string, project: Project, fromConflict: boolean): void
  /** Claude asked to show a plan. */
  open(id: string): void
}

/** Reads one plan's file and takes it if it's a version this app hasn't seen. */
async function refresh(id: string) {
  const f = await invoke<StoredPlan | null>('read_plan', { id })
  if (f) accept(id, f.json, f.updated)
}

/** Follows changes Claude makes to the plan files while Roomy is open. */
export async function watchDisk(on: Watchers) {
  if (!isTauri()) return
  onExternal = on.changed
  const { listen } = await import('@tauri-apps/api/event')
  await listen<string[]>('plans-changed', async (e) => {
    for (const id of e.payload) await refresh(id).catch(() => {})
  })
  const openRequested = async () => {
    const id = await invoke<string | null>('take_open_request')
    if (!id) return
    await refresh(id).catch(() => {})
    on.open(id)
  }
  await listen('open-requested', openRequested)
  // Anything Claude changed before the listeners were ready, and a request
  // made while Roomy was closed. If the first read failed, these are just
  // what's on disk: note them rather than show each as Claude's.
  for (const f of await invoke<StoredPlan[]>('load_plans').catch(() => [])) {
    if (startupLoaded) accept(f.id, f.json, f.updated)
    else if (parse(f.json)) landed.set(f.id, { t: f.updated, h: hash(f.json) })
  }
  startupLoaded = true
  await openRequested()
}
