import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import { useStore } from './store/store'
import type { Furniture, Room } from './store/types'
import { TopBar } from './components/TopBar'
import { Sidebar } from './components/Sidebar'
import { Inspector, duplicateSelection, removeSelection } from './components/Inspector'
import { PlanView } from './components/plan/PlanView'
import { DemoBanner, PlanTools, Shortcuts, Toast } from './components/Overlays'
import { ConnectClaude } from './components/ConnectClaude'
import { planApi, overElement } from './components/plan/planApi'
import { view3dApi } from './components/three/view3dApi'
import { commitFloor, gestureActive, getFloor, uid } from './store/store'
import { normalizeRotation } from './lib/furnitureSnap'
import { applyRoomDrag, beginRoomDrag, reconcileOpenings } from './lib/ops'
import { FurnitureSymbol } from './components/plan/symbols'
import { catalogItem } from './lib/catalog'
import { presetSize, ROOM_PRESETS, kindInfo } from './lib/rooms'
import { OPENING_LABELS } from './lib/factory'
import { useTheme } from './lib/theme'
import { IN } from './lib/units'
import { NARROW, useMedia } from './lib/useMedia'

const Scene3D = lazy(() => import('./components/three/Scene3D').then((m) => ({ default: m.Scene3D })))

export default function App() {
  const narrow = useMedia(NARROW)
  const chosen = useStore((s) => s.view)
  // Phones get one pane at a time.
  const view = narrow && chosen === 'split' ? 'plan' : chosen
  const selection = useStore((s) => s.selection)
  const [split, setSplit] = useState(0.5)
  const mainRef = useRef<HTMLDivElement>(null)
  useKeyboard()
  usePlacementTracker()

  return (
    <div className={`app ${selection ? 'has-inspector' : ''}`}>
      <TopBar />
      <Sidebar />
      <main className={`main view-${view}`} ref={mainRef}>
        {view !== '3d' && (
          <div className="pane plan-pane" style={view === 'split' ? { flexBasis: `${split * 100}%` } : undefined}>
            <PlanView />
            <PlanTools />
          </div>
        )}
        {view === 'split' && <Divider onDrag={(r) => setSplit(Math.max(0.25, Math.min(0.75, r)))} container={mainRef} />}
        {view !== 'plan' && (
          <div className="pane scene-pane">
            <Suspense fallback={<div className="scene-loading">Building your home in 3D…</div>}>
              <Scene3D />
            </Suspense>
          </div>
        )}
        <DemoBanner />
      </main>
      <Inspector />
      <PlacementGhost />
      <Toast />
      <Shortcuts />
      <ConnectClaude />
    </div>
  )
}

function Divider({ onDrag, container }: { onDrag: (ratio: number) => void; container: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div
      className="divider"
      role="separator"
      aria-orientation="vertical"
      onPointerDown={(e) => {
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        const move = (ev: PointerEvent) => {
          const r = container.current!.getBoundingClientRect()
          onDrag((ev.clientX - r.left) / r.width)
        }
        const up = () => {
          el.removeEventListener('pointermove', move)
          el.removeEventListener('pointerup', up)
        }
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerup', up)
      }}
    >
      <span />
    </div>
  )
}

/** Follows the pointer while something is being dragged out of the library. */
function usePlacementTracker() {
  // A new session starts each time a tile is pressed (sticky moves keep it).
  const session = useStore((s) => s.placing?.session)
  const active = session != null
  useEffect(() => {
    if (!active) return
    const start = useStore.getState().placing!
    const sx = start.x
    const sy = start.y
    let moved = false
    const move = (e: PointerEvent) => {
      const p = useStore.getState().placing
      if (!p) return
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 6) moved = true
      useStore.getState().setPlacing({ ...p, x: e.clientX, y: e.clientY })
    }
    const up = (e: PointerEvent) => {
      const p = useStore.getState().placing
      if (!p || p.mode !== 'drag') return
      if (!moved) {
        // A click on a tile: the item now follows the cursor until the next click.
        useStore.getState().setPlacing({ ...p, mode: 'sticky' })
        return
      }
      if (overElement(planApi.el, e.clientX, e.clientY) && planApi.drop) planApi.drop(e.clientX, e.clientY)
      else if (overElement(view3dApi.el, e.clientX, e.clientY) && view3dApi.drop) view3dApi.drop(e.clientX, e.clientY)
      else useStore.getState().setPlacing(null)
    }
    const down = (e: PointerEvent) => {
      const p = useStore.getState().placing
      if (!p || p.mode !== 'sticky') return
      if (overElement(planApi.el, e.clientX, e.clientY)) return // the plan handles its own clicks
      if (overElement(view3dApi.el, e.clientX, e.clientY) && view3dApi.drop) {
        e.stopPropagation()
        view3dApi.drop(e.clientX, e.clientY)
        return
      }
      if (!(e.target as HTMLElement).closest('.tile')) useStore.getState().setPlacing(null)
    }
    // On touch screens a swipe over the library scrolls it instead.
    const cancel = () => {
      const p = useStore.getState().placing
      if (p?.mode === 'drag') useStore.getState().setPlacing(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [active, session])
}

/** A small card that follows the cursor while it's outside the plan. */
function PlacementGhost() {
  const placing = useStore((s) => s.placing)
  const units = useStore((s) => s.project.units)
  const theme = useTheme()
  if (!placing) return null
  if (overElement(planApi.el, placing.x, placing.y) || overElement(view3dApi.el, placing.x, placing.y)) return null
  const p = placing.payload
  let art: React.ReactNode = null
  let label = ''
  if (p.kind === 'furniture') {
    const c = catalogItem(p.type)!
    const s = 40 / Math.max(c.width, c.depth)
    label = c.name
    art = (
      <svg width={48} height={48} viewBox="-24 -24 48 48">
        <g transform={`scale(${s})`}>
          <FurnitureSymbol type={c.type} w={c.width} d={c.depth} color={c.color} />
        </g>
      </svg>
    )
  } else if (p.kind === 'room') {
    const preset = ROOM_PRESETS[p.preset]
    const [w, d] = presetSize(preset, units)
    const k = 40 / Math.max(w, d)
    label = preset.name
    art = (
      <svg width={48} height={48} viewBox="-24 -24 48 48">
        <rect x={(-w * k) / 2} y={(-d * k) / 2} width={w * k} height={d * k} fill={theme === 'dark' ? kindInfo(preset.kind).fillDark : kindInfo(preset.kind).fill} stroke="currentColor" strokeWidth={2} />
      </svg>
    )
  } else label = OPENING_LABELS[p.type]
  return (
    <div className="ghost-card" style={{ left: placing.x + 14, top: placing.y + 14 }}>
      {art}
      <span>{label}</span>
    </div>
  )
}

let clipboard: { kind: 'furniture'; item: Furniture } | { kind: 'room'; room: Room } | null = null

function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return
      const st = useStore.getState()
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      // Mid-drag, editing shortcuts would interleave with the gesture's history.
      if (gestureActive()) return

      if (mod && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) st.redo()
        else st.undo()
        return
      }
      if (mod && k === 'y') {
        e.preventDefault()
        st.redo()
        return
      }
      if (st.walk) return // WASD and arrows belong to walking.

      if (mod && k === 'd') {
        e.preventDefault()
        duplicateSelection()
        return
      }
      if (mod && k === 'c') {
        const sel = st.selection
        const f = getFloor()
        if (sel?.kind === 'furniture') {
          const it = f.furniture.find((x) => x.id === sel.id)
          if (it) clipboard = { kind: 'furniture', item: structuredClone(it) }
        } else if (sel?.kind === 'room') {
          const r = f.rooms.find((x) => x.id === sel.id)
          if (r) clipboard = { kind: 'room', room: structuredClone(r) }
        }
        return
      }
      if (mod && k === 'v') {
        if (!clipboard) return
        e.preventDefault()
        // Paste into the active floor — handy for stacking identical rooms.
        const off = 0.3
        if (clipboard.kind === 'furniture') {
          const it = { ...clipboard.item, id: uid(), x: clipboard.item.x + off, y: clipboard.item.y + off }
          commitFloor((f) => void f.furniture.push(it))
          st.select({ kind: 'furniture', id: it.id })
          clipboard = { kind: 'furniture', item: it }
        } else {
          const onFloor = getFloor().rooms.some((r) => r.points.every((p, i) => clipboard!.kind === 'room' && Math.abs(p.x - clipboard!.room.points[i]?.x) < 1e-6 && Math.abs(p.y - clipboard!.room.points[i]?.y) < 1e-6))
          const r = { ...clipboard.room, id: uid(), points: clipboard.room.points.map((p) => ({ x: p.x + (onFloor ? off : 0), y: p.y + (onFloor ? off : 0) })) }
          commitFloor((f) => void f.rooms.push(r))
          st.select({ kind: 'room', id: r.id })
          clipboard = { kind: 'room', room: r }
        }
        return
      }
      if (mod) return

      if (k === 'escape') {
        if (st.placing) st.setPlacing(null)
        else if (st.tool !== 'select') st.setTool('select')
        else if (st.selection) st.select(null)
        st.set({ shortcutsOpen: false })
        return
      }
      if (k === 'delete' || k === 'backspace') {
        if (st.selection) {
          e.preventDefault()
          removeSelection()
        }
        return
      }
      if (k === 'v') return st.setTool('select')
      if (k === 'r') return st.setTool(st.tool === 'room' ? 'select' : 'room')
      if (k === 'f') return st.fit()
      if (k === '1') return st.setView('plan')
      if (k === '2') return st.setView('split')
      if (k === '3') return st.setView('3d')
      if (k === '?' || (e.shiftKey && k === '/')) return st.set({ shortcutsOpen: !st.shortcutsOpen })

      const sel = st.selection
      if ((k === 'q' || k === 'e') && sel?.kind === 'furniture') {
        const step = e.shiftKey ? 15 : 90
        commitFloor((f) => {
          const it = f.furniture.find((x) => x.id === sel.id)
          if (it) it.rotation = normalizeRotation(it.rotation + (k === 'q' ? -step : step))
        })
        return
      }
      if (k === 'f' && sel?.kind === 'opening') return
      if (k.startsWith('arrow') && sel) {
        e.preventDefault()
        const units = st.project.units
        const step = e.shiftKey ? (units === 'imperial' ? 12 * IN : 0.1) : units === 'imperial' ? IN : 0.01
        const d = { x: k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0, y: k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0 }
        commitFloor((f) => {
          if (sel.kind === 'furniture') {
            const it = f.furniture.find((x) => x.id === sel.id)
            if (it) {
              it.x += d.x
              it.y += d.y
            }
          } else if (sel.kind === 'room') {
            // Rooms carry their furniture, doors and windows along.
            applyRoomDrag(f, beginRoomDrag(f, sel.id), d)
            reconcileOpenings(f)
          }
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
