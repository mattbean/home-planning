/**
 * Plan files, shared with the Roomy app: one JSON file per plan in
 * ~/Library/Application Support/com.mattbean.roomy/Plans, the same files the
 * app autosaves. The app watches the folder, so changes show up live.
 *
 * Before every write the old file is kept in Plans/History/<id>/, so any
 * change Claude makes can be undone with revert_plan.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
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

/** A plan by id, or by name (case-insensitive; the most recent if several share it). */
export function readPlan(ref: string): { id: string; project: Project } {
  if (ID.test(ref) && existsSync(file(ref))) {
    const project = readFile(file(ref))
    if (project) return { id: ref, project }
  }
  const match = listPlans().find((p) => p.name.toLowerCase() === ref.trim().toLowerCase())
  if (match) return { id: match.id, project: readFile(file(match.id))! }
  const all = listPlans()
  throw new EditError(`No plan "${ref}". ${all.length ? `Plans: ${all.map((p) => `${p.name} (${p.id})`).join(', ')}.` : 'There are no plans yet; use create_plan.'}`)
}

/** Writes through a temporary file, so the app never reads half a plan. */
function writeAtomic(path: string, json: string, time = new Date()) {
  const tmp = `${path}.tmp`
  writeFileSync(tmp, json)
  utimesSync(tmp, time, time)
  renameSync(tmp, path)
}

export function writePlan(id: string, project: Project) {
  if (!ID.test(id)) throw new EditError(`Not a valid plan id: ${id}`)
  const clean = validate(project)
  if (!clean) throw new EditError('That change would leave the plan with no usable floors.')
  mkdirSync(plansDir(), { recursive: true })
  if (existsSync(file(id))) {
    // Keep the version being replaced, named by when it was last changed.
    mkdirSync(historyDir(id), { recursive: true })
    const was = statSync(file(id)).mtimeMs
    writeFileSync(join(historyDir(id), `${Math.round(was)}.json`), readFileSync(file(id)))
    const old = readdirSync(historyDir(id)).sort()
    for (const f of old.slice(0, Math.max(0, old.length - KEEP_VERSIONS))) rmSync(join(historyDir(id), f))
  }
  writeAtomic(file(id), JSON.stringify(clean))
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
