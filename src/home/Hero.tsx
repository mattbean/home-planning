import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { sampleProject } from '../store/sample'
import { PALETTES, useTheme } from '../lib/theme'
import { Model, SPIN } from './Model'
import { Fitted } from './Fitted'
import type { HouseProps } from './House'

const ZOOM = 46
const TILT = 56
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const canWebGL = () => {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'))
  } catch {
    return false
  }
}

/**
 * Maple House's ground floor draws itself (rooms, walls, furniture, labels),
 * then fades into the app's own 3D view seen from straight above, and the
 * camera swings down while the walls grow up around the furniture. Plan and
 * 3D switch back and forth like the app's own view switcher. Without WebGL,
 * the drawing's walls rise into a card model instead.
 */
export function Hero() {
  const theme = useTheme()
  const project = useMemo(sampleProject, [])
  const [still] = useState(reduceMotion)
  const [mode, setMode] = useState<'plan' | '3d'>(still ? '3d' : 'plan')
  const [drawing, setDrawing] = useState(!still)
  const [House, setHouse] = useState<ComponentType<HouseProps> | null>(null)
  const [gl, setGl] = useState<'loading' | 'ready' | 'failed'>('loading')
  // Which picture is on top: the drawing, or the 3D view.
  const [shown, setShown] = useState<'plan' | '3d'>('plan')
  const chose = useRef(false)

  // The 3D view loads while the plan draws itself.
  useEffect(() => {
    if (!canWebGL()) return setGl('failed')
    import('./House').then(
      (m) => {
        setHouse(() => m.default)
        setGl('ready')
      },
      () => setGl('failed'),
    )
  }, [])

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

  // 3D comes up as soon as it's asked for and loaded. The drawing comes back
  // once the camera is overhead again (see onSettle).
  useEffect(() => {
    if (mode === '3d' && gl === 'ready') setShown('3d')
  }, [mode, gl])

  const pick = (m: 'plan' | '3d') => {
    chose.current = true
    setDrawing(false)
    setMode(m)
  }

  // Without WebGL the drawing's own walls rise, and dragging turns that model.
  const card = gl === 'failed'
  const drag = useRef<{ x: number; y: number; spin: number; tilt: number } | null>(null)
  const turn = useRef({ spin: SPIN, tilt: TILT })
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!card || mode !== '3d' || e.button !== 0) return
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

  const hint = mode === 'plan' ? 'Maple House, the sample home.' : gl === 'loading' ? 'Loading the 3D view…' : 'Drag to turn it.'

  return (
    <>
      <Fitted
        className="hero-frame"
        max={1.15}
        overlay={(fit) =>
          House && (
            <div className="house-gl" data-on={shown === '3d' || undefined}>
              <House floor={project.floors[0]} scale={ZOOM * fit} mode={mode} dark={theme === 'dark'} still={still} onSettle={(m) => m === 'plan' && setShown('plan')} />
            </div>
          )
        }
      >
        <div
          className="stage"
          data-mode={card ? mode : 'plan'}
          data-drawing={drawing || undefined}
          data-gl={shown === '3d' || undefined}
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
        <span className="stage-hint" aria-live="polite">
          {hint}
        </span>
      </div>
    </>
  )
}
