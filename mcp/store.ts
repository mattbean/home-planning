/**
 * Plan files, shared with the Roomy app: one JSON file per plan in
 * ~/Library/Application Support/com.mattbean.roomy/Plans, the same files the
 * app autosaves. The app watches the folder, so changes show up live.
 *
 * Before every write the old file is kept in Plans/History/<id>/, so any
 * change Claude makes can be undone with revert_plan.
 */
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Project } from '../src/store/types'
import { validate } from '../src/lib/storage'
import { area } from '../src/lib/geometry'
import { formatArea } from '../src/lib/units'
import { EditError } from './model'

const KEEP_VERSIONS = 100

export const plansDir = () => process.env.ROOMY_PLANS_DIR ?? join(homedir(), 'Library', 'Application Support', 'com.mattbean.roomy', 'Plans')
const historyDir = (id: string) => join(plansDir(), 'History', id)
const file = (id: string) => join(plansDir(), `${id}.json`)
const ID = /^[A-Za-z0-9_-]{1,64}$/

/** The plan's file changed between reading and writing it (the app saved); read it again. */
export class Conflict extends Error {
  constructor() {
    super('The plan kept changing in Roomy while saving; try the change again.')
  }
}

/**
 * Runs `fn` while holding Plans/<id>.lock, the lock the Roomy app also takes
 * to save, so checking a plan's version and replacing its file is one step
 * for both. A lock older than 10 s is left over from a crash and is taken.
 */
function withLock<T>(id: string, fn: () => T): T {
  const path = join(plansDir(), `${id}.lock`)
  const started = Date.now()
  for (;;) {
    try {
      closeSync(openSync(path, 'wx'))
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      try {
        if (Date.now() - statSync(path).mtimeMs > 10_000) {
          rmSync(path, { force: true })
          continue
        }
      } catch {
        continue // Released between the two checks.
      }
      if (Date.now() - started > 3000) throw new EditError('Roomy is busy saving this plan; try again in a moment.')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
    }
  }
  try {
    return fn()
  } finally {
    rmSync(path, { force: true })
  }
}

/** The file's modified time, which identifies its version. */
const version = (id: string) => {
  try {
    return statSync(file(id)).mtimeMs
  } catch {
    return null
  }
}

export interface PlanInfo {
  id: string
  name: string
  updated: number
  floors: number
  area: string
}

function readFile(path: string): Project | null {
  try {
    return validate(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    return null
  }
}

export function listPlans(): PlanInfo[] {
  if (!existsSync(plansDir())) return []
  return readdirSync(plansDir())
    .filter((f) => f.endsWith('.json') && ID.test(f.slice(0, -5)))
    .flatMap((f) => {
      const id = f.slice(0, -5)
      const p = readFile(file(id))
      if (!p) return []
      const sqm = p.floors.flatMap((x) => x.rooms).filter((r) => r.kind !== 'outdoor').reduce((s, r) => s + area(r.points), 0)
      return [{ id, name: p.name, updated: statSync(file(id)).mtimeMs, floors: p.floors.length, area: formatArea(sqm, p.units) }]
    })
    .sort((a, b) => b.updated - a.updated)
}

/** A plan by id, or by name (case-insensitive; the most recent if several share it), and its file version. */
export function readPlan(ref: string): { id: string; project: Project; version: number | null } {
  if (ID.test(ref) && existsSync(file(ref))) {
    const v = version(ref)
    const project = readFile(file(ref))
    if (project) return { id: ref, project, version: v }
  }
  const match = listPlans().find((p) => p.name.toLowerCase() === ref.trim().toLowerCase())
  if (match) {
    const v = version(match.id)
    const project = readFile(file(match.id))
    if (project) return { id: match.id, project, version: v }
  }
  const all = listPlans()
  throw new EditError(`No plan "${ref}". ${all.length ? `Plans: ${all.map((p) => `${p.name} (${p.id})`).join(', ')}.` : 'There are no plans yet; use create_plan.'}`)
}

/**
 * Writes a temporary file, flushes it to disk, then renames it over the old
 * one, so the app never reads half a plan and a power cut can't empty it.
 * The temporary name is unique, so the app writing at the same moment can't collide.
 */
function writeAtomic(path: string, json: string, time = new Date()) {
  const tmp = `${path}.${process.pid}-${randomBytes(4).toString('hex')}.tmp`
  const fd = openSync(tmp, 'w')
  try {
    writeSync(fd, json)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  utimesSync(tmp, time, time)
  renameSync(tmp, path)
}

/**
 * Saves a plan and returns it as saved. With `basedOn` (the version read
 * earlier), it refuses with Conflict if the file has changed since, so a
 * change made in the app meanwhile is never overwritten.
 */
export function writePlan(id: string, project: Project, basedOn?: number | null): Project {
  if (!ID.test(id)) throw new EditError(`Not a valid plan id: ${id}`)
  const clean = validate(project)
  if (!clean) throw new EditError('That change would leave the plan with no usable floors.')
  mkdirSync(plansDir(), { recursive: true })
  return withLock(id, () => {
    const was = version(id)
    if (basedOn !== undefined && was !== basedOn) throw new Conflict()
    let time = Date.now()
    if (was !== null) {
      // Keep the version being replaced, named by when it was last changed.
      mkdirSync(historyDir(id), { recursive: true })
      writeFileSync(join(historyDir(id), `${Math.round(was)}.json`), readFileSync(file(id)))
      const old = readdirSync(historyDir(id)).sort()
      for (const f of old.slice(0, Math.max(0, old.length - KEEP_VERSIONS))) rmSync(join(historyDir(id), f))
      // Each version gets its own time, even within the same millisecond; the app tells versions apart by it.
      time = Math.max(time, Math.floor(was) + 1)
    }
    writeAtomic(file(id), JSON.stringify(clean), new Date(time))
    return clean
  })
}

export function createPlan(project: Project): string {
  const id = randomBytes(4).toString('hex')
  writePlan(id, project)
  return id
}

export function planHistory(id: string) {
  if (!existsSync(historyDir(id))) return []
  return readdirSync(historyDir(id))
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const p = readFile(join(historyDir(id), f))
      return { version: f.slice(0, -5), saved: new Date(Number(f.slice(0, -5))).toISOString(), name: p?.name ?? '?', rooms: p?.floors.reduce((n, x) => n + x.rooms.length, 0) ?? 0 }
    })
    .sort((a, b) => Number(b.version) - Number(a.version))
}

export function revertPlan(id: string, version: string) {
  if (!/^\d{1,16}$/.test(version)) throw new EditError(`No version ${version} of this plan. plan_history lists them.`)
  const p = readFile(join(historyDir(id), `${version}.json`))
  if (!p) throw new EditError(`No version ${version} of this plan. plan_history lists them.`)
  // The current version is kept too, so reverting can itself be undone.
  writePlan(id, p)
  return p
}

/** Asks the Roomy app to open a plan (it watches the folder for this file). */
export function requestOpen(id: string) {
  mkdirSync(plansDir(), { recursive: true })
  writeAtomic(join(plansDir(), '.open'), JSON.stringify({ id, at: Date.now() }))
}
