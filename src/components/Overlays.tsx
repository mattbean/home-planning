import { useEffect } from 'react'
import { MousePointer2, PenLine, Minus, Plus, Scan, Sparkles, X } from 'lucide-react'
import { newProject, useStore } from '../store/store'
import { FT } from '../lib/units'

export function Toast() {
  const toast = useStore((s) => s.toast)
  // Undo only makes sense while nothing else has happened since.
  const canUndo = useStore((s) => !!s.toast?.undo && s.past.length === s.toast.undoAt)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => {
      if (useStore.getState().toast?.id === toast.id) useStore.getState().set({ toast: null })
    }, toast.undo ? 5000 : 3200)
    return () => clearTimeout(t)
  }, [toast])
  if (!toast) return null
  return (
    <div className="toast" role="status" key={toast.id}>
      <span>{toast.text}</span>
      {canUndo && (
        <button
          onClick={() => {
            useStore.getState().undo()
            useStore.getState().set({ toast: null })
          }}
        >
          Undo
        </button>
      )}
    </div>
  )
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD = isMac ? '⌘' : 'Ctrl'

const SHORTCUTS: [string, string][] = [
  ['Draw a room', 'R'],
  ['Select & move', 'V'],
  ['Rotate furniture', 'Q  /  E'],
  ['Nudge', 'Arrow keys'],
  ['Duplicate', `${MOD} D`],
  ['Copy / paste', `${MOD} C  /  ${MOD} V`],
  ['Delete', 'Delete'],
  ['Undo / redo', `${MOD} Z  /  ⇧ ${MOD} Z`],
  ['Fit plan to screen', 'F'],
  ['Plan / split / 3D', '1  /  2  /  3'],
  ['Turn off snapping', 'Hold Alt'],
  ['Pan', '~Drag empty space, or hold Space'],
  ['Zoom', '~Scroll or pinch'],
  ['Walk in 3D', '~WASD to move, drag to look'],
]

export function Shortcuts() {
  const open = useStore((s) => s.shortcutsOpen)
  if (!open) return null
  const close = () => useStore.getState().set({ shortcutsOpen: false })
  return (
    <div className="modal-scrim" onClick={close}>
      <div className="modal" role="dialog" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Keyboard shortcuts</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <dl className="shortcuts">
          {SHORTCUTS.map(([a, k]) => (
            <div key={a}>
              <dt>{a}</dt>
              <dd>{k.startsWith('~') ? <span className="gesture">{k.slice(1)}</span> : <kbd>{k}</kbd>}</dd>
            </div>
          ))}
        </dl>
        <p className="fine">Type measurements the way you'd say them: 12' 6", 12.5, 150", 3.8 m.</p>
      </div>
    </div>
  )
}

/** Floating tools on the plan: select / draw, and zoom. */
export function PlanTools() {
  const tool = useStore((s) => s.tool)
  const zoom = useStore((s) => s.camera.zoom)
  const st = useStore.getState()
  const zoomBy = (f: number) => {
    const c = useStore.getState().camera
    st.setCamera({ zoom: Math.max(6, Math.min(420, c.zoom * f)) })
  }
  return (
    <>
      <div className="plan-tools" role="toolbar" aria-label="Tools">
        <button className={tool === 'select' ? 'on' : ''} onClick={() => st.setTool('select')} title="Select & move (V)" aria-label="Select">
          <MousePointer2 size={17} />
        </button>
        <button className={tool === 'room' ? 'on' : ''} onClick={() => st.setTool(tool === 'room' ? 'select' : 'room')} title="Draw a room (R)" aria-label="Draw a room">
          <PenLine size={17} />
        </button>
      </div>
      <div className="zoom-tools" role="toolbar" aria-label="Zoom">
        <button onClick={() => zoomBy(1 / 1.25)} title="Zoom out" aria-label="Zoom out">
          <Minus size={16} />
        </button>
        <ScaleBar zoom={zoom} onClick={() => st.fit()} />
        <button onClick={() => zoomBy(1.25)} title="Zoom in" aria-label="Zoom in">
          <Plus size={16} />
        </button>
        <button onClick={() => st.fit()} title="Fit to screen (F)" aria-label="Fit to screen">
          <Scan size={16} />
        </button>
      </div>
    </>
  )
}

/** A real-world scale bar ("10 ft") reads better than a zoom percentage. */
function ScaleBar({ zoom, onClick }: { zoom: number; onClick: () => void }) {
  const units = useStore((s) => s.project.units)
  const unit = units === 'imperial' ? FT : 1
  const steps = units === 'imperial' ? [1, 2, 5, 10, 20, 50, 100] : [0.5, 1, 2, 5, 10, 20, 50]
  const target = 56
  const n = steps.find((k) => k * unit * zoom >= target) ?? steps[steps.length - 1]
  const w = Math.round(n * unit * zoom)
  return (
    <button className="scale-bar" onClick={onClick} title="Fit to screen (F)" aria-label="Fit to screen">
      <span className="scale-line" style={{ width: w }} />
      <span>
        {n} {units === 'imperial' ? 'ft' : 'm'}
      </span>
    </button>
  )
}

/** Shown over the untouched sample home: explore it, then start your own. */
export function DemoBanner() {
  const show = useStore((s) => s.demo && s.past.length === 0)
  if (!show) return null
  const st = useStore.getState()
  return (
    <div className="demo-banner" role="status">
      <Sparkles size={16} />
      <span>You're exploring a sample home. Poke around — then make your own.</span>
      <button className="btn primary small" onClick={() => st.replaceProject(newProject(st.project.units))}>
        Start my own home
      </button>
      <button className="icon-btn tiny" onClick={() => st.set({ demo: false })} aria-label="Dismiss">
        <X size={14} />
      </button>
    </div>
  )
}
