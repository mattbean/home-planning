import type { Project } from '../store/types'

// Plans live in localStorage: a small index plus one entry per plan.
const INDEX = 'homeplanner.index.v1'
const CURRENT = 'homeplanner.current.v1'
const LEGACY = 'homeplanner.project.v1'
const planKey = (id: string) => `homeplanner.plan.${id}`

export interface PlanMeta {
  id: string
  name: string
  updated: number
}

// If the browser refuses storage (private mode, blocked site data), keep
// plans in memory for this visit so nothing breaks.
const memory = new Map<string, string>()

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key) ?? memory.get(key) ?? null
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

export function validate(data: unknown): Project | null {
  if (!data || typeof data !== 'object') return null
  const p = data as Project
  if (!Array.isArray(p.floors) || !p.floors.length) return null
  for (const f of p.floors) {
    if (!f || !Array.isArray(f.rooms) || typeof f.ceilingHeight !== 'number') return null
    f.openings ??= []
    f.furniture ??= []
    f.name ??= 'Floor'
  }
  return {
    version: 1,
    name: typeof p.name === 'string' ? p.name : 'My Home',
    units: p.units === 'metric' ? 'metric' : 'imperial',
    floors: p.floors,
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
