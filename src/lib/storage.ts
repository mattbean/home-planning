import type { Project } from '../store/types'

const KEY = 'homeplanner.project.v1'

export function loadProject(): Project | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    return validate(JSON.parse(raw))
  } catch {
    return null
  }
}

export function saveProject(p: Project) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    // Storage can be unavailable (private mode, blocked site data). The app
    // keeps working; the plan just won't survive a reload.
  }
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

export function downloadFile(name: string, content: Blob) {
  const url = URL.createObjectURL(content)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function slug(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home'
}
