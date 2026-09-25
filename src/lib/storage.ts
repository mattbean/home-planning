/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Project } from '../store/types'
import { catalogItem } from './catalog'

// Plans live in localStorage: a small index plus one entry per plan. In the
// Mac app each plan is also a file on disk (see lib/disk.ts), and those files
// are the lasting copy.
const INDEX = 'homeplanner.index.v1'
const CURRENT = 'homeplanner.current.v1'
const LEGACY = 'homeplanner.project.v1'
const planKey = (id: string) => `homeplanner.plan.${id}`

export interface PlanMeta {
  id: string
  name: string
  updated: number
}

/** Somewhere plans are also kept for good, told about every save and delete. */
export interface PlanMirror {
  save(id: string, p: Project, updated: number): void
  remove(id: string): void
}
let mirror: PlanMirror | null = null
export function setMirror(m: PlanMirror | null) {
  mirror = m
}

// If the browser refuses storage (private mode, blocked site data), keep
// plans in memory for this visit so nothing breaks.
const memory = new Map<string, string>()

function read<T>(key: string): T | null {
  try {
    // Memory holds a value only when the last write to localStorage failed,
    // so it's newer than whatever localStorage still has.
    const raw = memory.get(key) ?? localStorage.getItem(key) ?? null
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    const raw = memory.get(key)
    return raw ? (JSON.parse(raw) as T) : null
  }
}

function write(key: string, value: unknown) {
  const raw = JSON.stringify(value)
  try {
    localStorage.setItem(key, raw)
    memory.delete(key)
  } catch {
    memory.set(key, raw)
  }
  return true
}

export function listPlans(): PlanMeta[] {
  const idx = read<PlanMeta[]>(INDEX)
  return Array.isArray(idx) ? [...idx].sort((a, b) => b.updated - a.updated) : []
}

export function loadPlan(id: string): Project | null {
  return validate(read(planKey(id)))
}

export function savePlan(id: string, p: Project) {
  const updated = Date.now()
  writeLocalPlan(id, p, updated)
  write(CURRENT, id)
  mirror?.save(id, p, updated)
}

export function writeLocalPlan(id: string, p: Project, updated: number) {
  write(planKey(id), p)
  const idx = listPlans().filter((m) => m.id !== id)
  idx.push({ id, name: p.name, updated })
  write(INDEX, idx)
}

export function setCurrentPlan(id: string) {
  write(CURRENT, id)
}

export function deletePlan(id: string) {
  memory.delete(planKey(id))
  try {
    localStorage.removeItem(planKey(id))
  } catch {
    // Nothing to clean up if storage is unavailable.
  }
  write(
    INDEX,
    listPlans().filter((m) => m.id !== id),
  )
  mirror?.remove(id)
}

/** The plan to open on launch, migrating the single-plan format if needed. */
export function loadInitial(): { id: string; project: Project } | null {
  const legacy = validate(read(LEGACY))
  if (legacy) {
    const id = Math.random().toString(36).slice(2, 10)
    savePlan(id, legacy)
    try {
      localStorage.removeItem(LEGACY)
    } catch {
      // Leave it; migration will simply run again.
    }
  }
  const current = read<string>(CURRENT)
  const plans = listPlans()
  for (const id of [current, ...plans.map((m) => m.id)]) {
    if (!id) continue
    const project = loadPlan(id)
    if (project) return { id, project }
  }
  return null
}

const KINDS = new Set(['living', 'kitchen', 'dining', 'bedroom', 'bath', 'office', 'hall', 'closet', 'laundry', 'garage', 'outdoor', 'other'])
const OPENING_TYPES = new Set(['door', 'window', 'opening', 'slider'])
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v ? v : fallback)
const rid = () => Math.random().toString(36).slice(2, 10)

/**
 * Accepts a saved or imported plan, dropping anything malformed rather than
 * letting one bad room break the whole app. Null when nothing usable is left.
 */
export function validate(data: unknown): Project | null {
  if (!data || typeof data !== 'object') return null
  const p = data as Record<string, unknown>
  if (!Array.isArray(p.floors)) return null
  const floors: Project['floors'] = []
  for (const raw of p.floors as Record<string, unknown>[]) {
    if (!raw || typeof raw !== 'object') continue
    const rooms = (Array.isArray(raw.rooms) ? raw.rooms : [])
      .filter((r: any) => r && Array.isArray(r.points) && r.points.length >= 3 && r.points.every((q: any) => q && num(q.x) && num(q.y)))
      .map((r: any) => ({
        ...r,
        id: str(r.id, rid()),
        name: str(r.name, 'Room'),
        kind: KINDS.has(r.kind) ? r.kind : 'other',
        points: r.points.map((q: any) => ({ x: q.x, y: q.y })),
        ceilingHeight: num(r.ceilingHeight) && r.ceilingHeight > 0.5 ? r.ceilingHeight : undefined,
      }))
    const openings = (Array.isArray(raw.openings) ? raw.openings : [])
      .filter((o: any) => o && OPENING_TYPES.has(o.type) && [o.x, o.y, o.angle, o.width, o.height, o.sill].every(num) && o.width > 0)
      .map((o: any) => ({ ...o, id: str(o.id, rid()) }))
    const furniture = (Array.isArray(raw.furniture) ? raw.furniture : [])
      .filter((f: any) => f && typeof f.type === 'string' && catalogItem(f.type) && [f.x, f.y, f.rotation, f.width, f.depth, f.height].every(num))
      .map((f: any) => ({ ...f, id: str(f.id, rid()), name: str(f.name, catalogItem(f.type)!.name) }))
    floors.push({
      id: str(raw.id, rid()),
      name: str(raw.name, 'Floor'),
      ceilingHeight: num(raw.ceilingHeight) && raw.ceilingHeight > 1 ? raw.ceilingHeight : 2.7,
      rooms,
      openings,
      furniture,
    })
  }
  if (!floors.length) return null
  return {
    version: 1,
    name: str(p.name, 'My Home'),
    units: p.units === 'metric' ? 'metric' : 'imperial',
    floors,
  }
}

export function slug(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home'
}

export function timeAgo(t: number) {
  const s = (Date.now() - t) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 172800) return 'yesterday'
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
