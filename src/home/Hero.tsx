import { useEffect, useMemo, useRef, useState } from 'react'
import { sampleProject } from '../store/sample'
import { PALETTES, useTheme } from '../lib/theme'
import { Model, SPIN } from './Model'
import { Fitted } from './Fitted'

const ZOOM = 46
const TILT = 56
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Maple House's ground floor draws itself (rooms, walls, furniture, labels),
 * then its walls rise into a model you can turn. Plan and 3D switch back and
 * forth like the app's own view switcher.
 */
export function Hero() {
  const theme = useTheme()
  const project = useMemo(sampleProject, [])
  const [still] = useState(reduceMotion)
  const [mode, setMode] = useState<'plan' | '3d'>(still ? '3d' : 'plan')
  const [drawing, setDrawing] = useState(!still)
  const chose = useRef(false)

  // Once the plan has drawn itself it rises into 3D, unless someone already picked a view.
  useEffect(() => {
    if (still) return
    const done = setTimeout(() => setDrawing(false), 3000)
    const rise = setTimeout(() => chose.current || setMode('3d'), 3300)
    return () => {
      clearTimeout(done)
      clearTimeout(rise)
    }
  }, [still])

  const pick = (m: 'plan' | '3d') => {
    chose.current = true
    setDrawing(false)
    setMode(m)
  }

  // Dragging turns the model: sideways spins it, up and down (with a mouse) tilts it.
  const drag = useRef<{ x: number; y: number; spin: number; tilt: number } | null>(null)
  const turn = useRef({ spin: SPIN, tilt: TILT })
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== '3d' || e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, ...turn.current }
    e.currentTarget.classList.add('turning')
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const spin = d.spin + (e.clientX - d.x) * 0.35
    const tilt = e.pointerType === 'mouse' ? Math.min(78, Math.max(24, d.tilt - (e.clientY - d.y) * 0.25)) : d.tilt
    turn.current = { spin, tilt }
    e.currentTarget.style.setProperty('--spin', `${spin}deg`)
    e.currentTarget.style.setProperty('--tilt', `${tilt}deg`)
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = null
    e.currentTarget.classList.remove('turning')
  }

  return (
    <>
      <Fitted className="hero-frame" max={1.15}>
        <div
          className="stage"
          data-mode={mode}
          data-drawing={drawing || undefined}
          style={{ '--spin': `${SPIN}deg`, '--tilt': `${TILT}deg` } as React.CSSProperties}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <Model project={project} floor={project.floors[0]} zoom={ZOOM} pal={PALETTES[theme]} dark={theme === 'dark'} />
        </div>
      </Fitted>
      <div className="stage-controls">
        <div className="segmented" role="group" aria-label="Show Maple House as">
          <button type="button" aria-pressed={mode === 'plan'} onClick={() => pick('plan')}>
            Plan
          </button>
          <button type="button" aria-pressed={mode === '3d'} onClick={() => pick('3d')}>
            3D
          </button>
        </div>
        <span className="stage-hint">{mode === '3d' ? 'Drag to turn it.' : 'Maple House, the sample home.'}</span>
      </div>
    </>
  )
}
