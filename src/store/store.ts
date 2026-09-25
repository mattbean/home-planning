import { create } from 'zustand'
import { produce } from 'immer'
import type { Floor, OpeningType, Project, Selection, Tool, Units, ViewMode } from './types'
import { defaultCeiling } from '../lib/units'
import { loadProject, saveProject } from '../lib/storage'

export type Placement =
  | { kind: 'furniture'; type: string }
  | { kind: 'room'; preset: number }
  | { kind: 'opening'; type: OpeningType }

export interface PlacingState {
  payload: Placement
  /** 'drag' follows the held pointer; 'sticky' follows the cursor until the next click. */
  mode: 'drag' | 'sticky'
  x: number
  y: number
}

export interface PlanCamera {
  /** World point at the center of the plan viewport, in meters. */
  cx: number
  cy: number
  /** Pixels per meter. */
  zoom: number
}

interface AppState {
  project: Project
  floorId: string
  selection: Selection
  tool: Tool
  view: ViewMode
  past: Project[]
  future: Project[]
  placing: PlacingState | null
  camera: PlanCamera
  /** Increments when the plan should re-frame its content. */
  fitNonce: number
  showAllFloors: boolean
  cutaway: boolean
  walk: boolean
  toast: { id: number; text: string; undo?: boolean } | null
  shortcutsOpen: boolean
  hoverId: string | null
}

interface Actions {
  commit: (recipe: (p: Project) => void) => void
  begin: () => void
  live: (recipe: (p: Project) => void) => void
  end: () => void
  cancelGesture: () => void
  undo: () => void
  redo: () => void
  select: (s: Selection) => void
  setTool: (t: Tool) => void
  setView: (v: ViewMode) => void
  setFloor: (id: string) => void
  setUnits: (u: Units) => void
  setPlacing: (p: PlacingState | null) => void
  setCamera: (c: Partial<PlanCamera>) => void
  fit: () => void
  replaceProject: (p: Project, message?: string) => void
  toastMsg: (text: string, undo?: boolean) => void
  set: (partial: Partial<AppState>) => void
}

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)

export function newFloor(name: string, units: Units): Floor {
  return { id: uid(), name, ceilingHeight: defaultCeiling(units), rooms: [], openings: [], furniture: [] }
}

export function newProject(units: Units = 'imperial'): Project {
  return { version: 1, name: 'My Home', units, floors: [newFloor('Ground floor', units)] }
}

const initial = loadProject() ?? newProject()

let gestureBase: Project | null = null
const HISTORY = 200

export const useStore = create<AppState & Actions>((set, get) => ({
  project: initial,
  floorId: initial.floors[0].id,
  selection: null,
  tool: 'select',
  view: 'split',
  past: [],
  future: [],
  placing: null,
  camera: { cx: 6, cy: 5, zoom: 40 },
  fitNonce: 0,
  showAllFloors: false,
  cutaway: false,
  walk: false,
  toast: null,
  shortcutsOpen: false,
  hoverId: null,

  commit: (recipe) => {
    const prev = get().project
    const next = produce(prev, recipe)
    if (next === prev) return
    set({ project: next, past: [...get().past.slice(-HISTORY), prev], future: [] })
  },
  begin: () => {
    gestureBase = get().project
  },
  live: (recipe) => {
    set({ project: produce(get().project, recipe) })
  },
  end: () => {
    const base = gestureBase
    gestureBase = null
    if (base && base !== get().project) set({ past: [...get().past.slice(-HISTORY), base], future: [] })
  },
  cancelGesture: () => {
    if (gestureBase) set({ project: gestureBase })
    gestureBase = null
  },
  undo: () => {
    const { past, project, future } = get()
    if (!past.length) return
    const prev = past[past.length - 1]
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], selection: keepSelection(prev, get().selection) })
    fixFloor()
  },
  redo: () => {
    const { past, project, future } = get()
    if (!future.length) return
    const next = future[0]
    set({ project: next, past: [...past, project], future: future.slice(1), selection: keepSelection(next, get().selection) })
    fixFloor()
  },
  select: (selection) => set({ selection }),
  setTool: (tool) => set({ tool, placing: null }),
  setView: (view) => set({ view, walk: view === 'plan' ? false : get().walk }),
  setFloor: (floorId) => set({ floorId, selection: null }),
  setUnits: (units) => get().commit((p) => void (p.units = units)),
  setPlacing: (placing) => set({ placing }),
  setCamera: (c) => set({ camera: { ...get().camera, ...c } }),
  fit: () => set({ fitNonce: get().fitNonce + 1 }),
  replaceProject: (project, message) => {
    set({
      project,
      floorId: project.floors[0].id,
      selection: null,
      past: [...get().past.slice(-HISTORY), get().project],
      future: [],
      fitNonce: get().fitNonce + 1,
      walk: false,
    })
    if (message) get().toastMsg(message, true)
  },
  toastMsg: (text, undo) => set({ toast: { id: Date.now(), text, undo } }),
  set: (partial) => set(partial),
}))

function keepSelection(p: Project, s: Selection): Selection {
  if (!s) return null
  if (s.kind === 'wall') return s
  for (const f of p.floors) {
    const list = s.kind === 'room' ? f.rooms : s.kind === 'opening' ? f.openings : f.furniture
    if (list.some((x) => x.id === s.id)) return s
  }
  return null
}

function fixFloor() {
  const { project, floorId } = useStore.getState()
  if (!project.floors.some((f) => f.id === floorId)) useStore.setState({ floorId: project.floors[0].id })
}

// ── Selectors ──────────────────────────────────────────────────────────────
export const useFloor = () => useStore((s) => s.project.floors.find((f) => f.id === s.floorId) ?? s.project.floors[0])
export const getFloor = () => {
  const s = useStore.getState()
  return s.project.floors.find((f) => f.id === s.floorId) ?? s.project.floors[0]
}

/** Runs an update on the active floor, recorded in history. */
export function commitFloor(recipe: (f: Floor) => void) {
  const id = useStore.getState().floorId
  useStore.getState().commit((p) => {
    const f = p.floors.find((x) => x.id === id)
    if (f) recipe(f)
  })
}

/** Runs an update on the active floor during a gesture (no history entry). */
export function liveFloor(recipe: (f: Floor) => void) {
  const id = useStore.getState().floorId
  useStore.getState().live((p) => {
    const f = p.floors.find((x) => x.id === id)
    if (f) recipe(f)
  })
}

// ── Autosave ───────────────────────────────────────────────────────────────
let saveTimer: ReturnType<typeof setTimeout> | undefined
useStore.subscribe((s, prev) => {
  if (s.project === prev.project) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => saveProject(useStore.getState().project), 400)
})
