import { create } from 'zustand'
import { produce } from 'immer'
import type { Update } from '@tauri-apps/plugin-updater'
import type { Floor, OpeningType, Project, Selection, Tool, Units, ViewMode } from './types'
import { defaultCeiling } from '../lib/units'
import { sampleProject } from './sample'
import { deletePlan as removeStoredPlan, listPlans, loadInitial, loadPlan, savePlan, setCurrentPlan } from '../lib/storage'
import { keepVersion, onDiskStatus } from '../lib/disk'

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
  /** Identifies one press on a library tile. */
  session?: number
}

export interface PlanCamera {
  /** World point at the center of the plan viewport, in meters. */
  cx: number
  cy: number
  /** Pixels per meter. */
  zoom: number
}

interface AppState {
  /** Which saved plan is open; each plan autosaves under its own id. */
  planId: string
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
  /** `undoAt` is the history length when shown: Undo is offered only while nothing else changed. */
  toast: { id: number; text: string; undo?: boolean; undoAt?: number } | null
  shortcutsOpen: boolean
  hoverId: string | null
  /** The open plan is the untouched sample home (shows a "start your own" banner). */
  demo: boolean
  /** Why the latest save to disk failed (Mac app only); null while saves work. */
  saveError: string | null
  /** A newer version of the Mac app, ready to install. */
  update: Update | null
  /** The "Connect to Claude" window is open. */
  connectOpen: boolean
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
  /** Opens a project as a brand-new plan (the current one stays saved). */
  replaceProject: (p: Project, message?: string) => void
  openPlan: (id: string) => void
  openSample: () => void
  duplicatePlan: () => void
  deletePlan: (id: string) => void
  /**
   * Shows a change Claude made to a plan's file; undoable when it's the open
   * plan. `fromConflict`: found while saving the person's own change.
   */
  applyExternalPlan: (id: string, project: Project, fromConflict?: boolean) => void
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

const loaded = loadInitial()
// First visit: open the furnished sample so people see what's possible.
const initial = loaded?.project ?? sampleProject()
const initialId = loaded?.id ?? uid()

let gestureBase: Project | null = null
/** True while a drag is in progress; history shortcuts wait until it ends. */
export const gestureActive = () => gestureBase !== null
const HISTORY = 200

export const useStore = create<AppState & Actions>((set, get) => ({
  planId: initialId,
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
  demo: !loaded,
  saveError: null,
  update: null,
  connectOpen: false,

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
    applyDeferred()
    flushSave()
  },
  cancelGesture: () => {
    if (gestureBase) set({ project: gestureBase })
    gestureBase = null
    applyDeferred()
    flushSave()
  },
  undo: () => {
    if (gestureBase) return
    const { past, project, future } = get()
    if (!past.length) return
    const prev = past[past.length - 1]
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], selection: keepSelection(prev, get().selection) })
    fixFloor()
  },
  redo: () => {
    if (gestureBase) return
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
    flushSave()
    // An untouched, empty plan gets replaced rather than left behind as clutter.
    const empty = get().project.floors.every((f) => !f.rooms.length && !f.furniture.length)
    if (empty) removeStoredPlan(get().planId)
    set({ ...freshPlanState(project), planId: uid(), fitNonce: get().fitNonce + 1 })
    savePlan(get().planId, project)
    if (message) get().toastMsg(message)
  },
  openSample: () => {
    get().replaceProject(sampleProject())
    set({ demo: true })
  },
  openPlan: (id) => {
    const project = loadPlan(id)
    if (!project) return get().toastMsg("Couldn't open that plan")
    flushSave()
    set({ ...freshPlanState(project), planId: id, fitNonce: get().fitNonce + 1 })
    setCurrentPlan(id)
  },
  duplicatePlan: () => {
    const cur = get().project
    // Keep the original so the two can be compared.
    flushSave()
    savePlan(get().planId, cur)
    const copy: Project = { ...structuredClone(cur), name: nextOptionName(cur.name) }
    flushSave()
    set({ ...freshPlanState(copy), planId: uid(), floorId: copy.floors[cur.floors.findIndex((f) => f.id === get().floorId)]?.id ?? copy.floors[0].id })
    savePlan(get().planId, copy)
    get().toastMsg(`Made “${copy.name}” — try a different layout here`)
  },
  deletePlan: (id) => {
    if (id === get().planId) {
      // Drop any unsaved edits so the deleted plan can't be written back.
      clearTimeout(saveTimer)
      pending = null
    }
    removeStoredPlan(id)
    if (id !== get().planId) return
    const next = listPlans()[0]
    if (next) get().openPlan(next.id)
    else {
      const p = newProject(get().project.units)
      set({ ...freshPlanState(p), planId: uid(), fitNonce: get().fitNonce + 1 })
    }
  },
  applyExternalPlan: (id, project, fromConflict = false) => {
    // Never in the middle of a drag: it's shown when the drag ends (the newest
    // version wins), and until then no save may write over it.
    if (gestureActive()) return void deferred.set(id, { project, fromConflict: fromConflict || !!deferred.get(id)?.fromConflict })
    const st = get()
    external = true
    try {
      if (id === st.planId) {
        // What's on screen now becomes the Undo step. Claude's version is
        // already on disk, so an unsaved change waiting to save is kept in
        // History instead of written over it.
        clearTimeout(saveTimer)
        if (pending) keepVersion(pending.id, pending.project)
        pending = null
        const prev = st.project
        set({ project, past: [...st.past.slice(-HISTORY), prev], future: [], selection: keepSelection(project, st.selection) })
        fixFloor()
        // Re-frame when rooms come or go, so a plan being built stays in view.
        if (roomCount(prev) !== roomCount(project)) get().fit()
        get().toastMsg(fromConflict ? `Claude changed “${project.name}” at the same moment. Undo brings back yours.` : `Claude updated “${project.name}”`, true)
      } else if (fromConflict) {
        // The person moved on to another plan; don't pull them back. Their version is in History.
        get().toastMsg(`Claude changed “${project.name}” at the same moment as you. Your version is kept in its history.`)
      } else {
        flushSave()
        set({ ...freshPlanState(project), planId: id, fitNonce: st.fitNonce + 1 })
        setCurrentPlan(id)
        get().toastMsg(`Claude is working on “${project.name}”`)
      }
    } finally {
      external = false
    }
  },
  toastMsg: (text, undo) => set({ toast: { id: Date.now(), text, undo, undoAt: get().past.length } }),
  set: (partial) => set(partial),
}))

const roomCount = (p: Project) => p.floors.reduce((n, f) => n + f.rooms.length, 0)

function freshPlanState(project: Project) {
  gestureBase = null
  return { project, floorId: project.floors[0].id, selection: null, past: [], future: [], walk: false, placing: null, tool: 'select' as const, demo: false }
}

/** "Maple House" → "Maple House (option 2)" → "Maple House (option 3)". */
function nextOptionName(name: string) {
  const m = name.match(/^(.*) \(option (\d+)\)$/)
  const base = m ? m[1] : name
  const taken = new Set(listPlans().map((p) => p.name))
  let n = m ? Number(m[2]) + 1 : 2
  while (taken.has(`${base} (option ${n})`)) n++
  return `${base} (option ${n})`
}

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
let pending: { id: string; project: Project } | null = null
/** Claude's versions that arrived during a drag, shown when it ends. */
const deferred = new Map<string, { project: Project; fromConflict: boolean }>()
function applyDeferred() {
  const cur = useStore.getState().planId
  // The open plan's first, so a switch to another plan comes last.
  const items = [...deferred].sort(([a], [b]) => Number(b === cur) - Number(a === cur))
  deferred.clear()
  for (const [id, { project, fromConflict }] of items) useStore.getState().applyExternalPlan(id, project, fromConflict)
}
/** True while showing a change that's already on disk, so it isn't saved back. */
let external = false
function flushSave() {
  clearTimeout(saveTimer)
  // A plan Claude changed mid-drag isn't saved over Claude's version; this
  // step of the drag is kept in History instead.
  if (pending) {
    if (deferred.has(pending.id)) keepVersion(pending.id, pending.project)
    else savePlan(pending.id, pending.project)
  }
  pending = null
}
useStore.subscribe((s, prev) => {
  if (external || s.project === prev.project || s.planId !== prev.planId) return
  pending = { id: s.planId, project: s.project }
  clearTimeout(saveTimer)
  // Each change is saved right away: quitting the Mac app gives the page no
  // chance to save. A drag changes the plan every frame, so it saves when it
  // ends (or after a pause, in case it never ends cleanly).
  if (gestureActive()) saveTimer = setTimeout(flushSave, 400)
  else flushSave()
})
onDiskStatus((status) => {
  const was = useStore.getState().saveError
  if (status.ok) {
    if (was) useStore.setState({ saveError: null })
    return
  }
  useStore.setState({ saveError: status.message })
  if (!was) useStore.getState().toastMsg("Couldn't save your plan to disk. Your latest changes aren't safe yet.")
})
if (typeof window !== 'undefined') window.addEventListener('beforeunload', flushSave)
// A brand-new visitor's first plan is saved as soon as they change anything.
if (!loaded) pending = null
