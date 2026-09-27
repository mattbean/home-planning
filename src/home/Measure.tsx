import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Floor, Furniture, Opening } from '../store/types'
import { rectPoints } from '../lib/geometry'
import { computeWalls, EXTERIOR_WALL, isOnWall, solidSpans } from '../lib/walls'
import { kindInfo } from '../lib/rooms'
import { catalogItem } from '../lib/catalog'
import { FT, IN, formatLength, parseLength } from '../lib/units'
import { PALETTES, useTheme } from '../lib/theme'
import { FurnitureSymbol } from '../components/plan/symbols'
import { OpeningShape, RoomLabel } from '../components/plan/shapes'

const MIN = 8 * FT
const MAX = 20 * FT
const DEPTH = 11 * FT
const ZOOM = 76
const PAD = 26
const TOP = 58
const VW = Math.ceil(MAX * ZOOM + PAD * 2)
const VH = Math.ceil(DEPTH * ZOOM + TOP + PAD)
const EXAMPLES = [`9' 10"`, '14.5', '200"', '5.2 m']

/** A bedroom whose width is whatever you type, read the way Roomy reads it. */
export function Measure() {
  const theme = useTheme()
  const pal = PALETTES[theme]
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(`12' 6"`)
  const parsed = parseLength(text, 'imperial')
  const fits = parsed != null && parsed >= MIN - 1e-6 && parsed <= MAX + 1e-6
  const [target, setTarget] = useState(12.5 * FT)
  useEffect(() => {
    if (fits) setTarget(parsed)
  }, [fits, parsed])
  const w = useTween(target)

  const floor = useMemo(() => bedroom(w), [w])
  const walls = useMemo(() => computeWalls(floor), [floor])
  const room = floor.rooms[0]
  const x0 = -w / 2
  const x1 = w / 2
  const S = (p: { x: number; y: number }) => ({ x: (p.x + MAX / 2) * ZOOM + PAD, y: p.y * ZOOM + TOP })
  const dimY = -0.5
  const tick = 0.09

  let note: string
  if (parsed == null) note = `Roomy can’t read “${text.trim() || ' '}” as a length. Try feet and inches like 12' 6", or meters like 3.8 m.`
  else if (!fits) note = `That’s ${formatLength(parsed, 'imperial')}. Pick something from 8' to 20' for this bedroom.`
  else note = `${formatLength(parsed, 'imperial')}, which is ${formatLength(parsed, 'metric')}.`

  return (
    <div className="measure-inner">
      <svg className="measure-plan" viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={`A bedroom ${formatLength(w, 'imperial')} wide and 11 feet deep, with a queen bed.`}>
        <g transform={`translate(${MAX / 2 * ZOOM + PAD} ${TOP}) scale(${ZOOM})`}>
          <polygon points={room.points.map((p) => `${p.x},${p.y}`).join(' ')} fill={theme === 'dark' ? kindInfo('bedroom').fillDark : kindInfo('bedroom').fill} />
          {floor.furniture.map((f) => (
            <g key={f.id} transform={`translate(${f.x} ${f.y}) rotate(${f.rotation})`}>
              <FurnitureSymbol type={f.type} w={f.width} d={f.depth} color={f.color ?? '#999'} />
            </g>
          ))}
          {walls.flatMap((wall) => solidSpans(wall, floor.openings).map(([a, b], k) => <line key={`${wall.key}-${k}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={pal.wall} strokeWidth={wall.thickness} />))}
          {floor.openings.map((o) => (
            <OpeningShape key={o.id} o={o} thickness={walls.find((wall) => isOnWall(o, wall))?.thickness ?? EXTERIOR_WALL} pal={pal} selected={false} hovered={false} interactive={false} zoom={ZOOM} />
          ))}
          <g stroke={pal.accent} strokeWidth={1.25} vectorEffect="non-scaling-stroke">
            <line x1={x0} y1={dimY} x2={x1} y2={dimY} vectorEffect="non-scaling-stroke" />
            {[x0, x1].map((x) => (
              <g key={x}>
                <line x1={x} y1={dimY - tick * 1.4} x2={x} y2={-EXTERIOR_WALL / 2} strokeOpacity={0.45} vectorEffect="non-scaling-stroke" />
                <line x1={x - tick} y1={dimY + tick} x2={x + tick} y2={dimY - tick} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </g>
        </g>
        <RoomLabel room={room} S={S} zoom={ZOOM} units="imperial" pal={pal} halo={theme === 'dark' ? kindInfo('bedroom').fillDark : kindInfo('bedroom').fill} />
        <g className="dim-pill" onClick={() => input.current?.select()}>
          <rect x={VW / 2 - 44} y={TOP + dimY * ZOOM - 14} width={88} height={28} rx={14} fill={pal.accent} />
          <text x={VW / 2} y={TOP + dimY * ZOOM + 5} textAnchor="middle" fontSize={14} fontWeight={650} fill="#fff" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {formatLength(w, 'imperial')}
          </text>
        </g>
      </svg>
      <div className="measure-form">
        <label htmlFor={id}>Bedroom width</label>
        <input
          ref={input}
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.target.select()}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-describedby={`${id}-note`}
          aria-invalid={!fits}
        />
        <p id={`${id}-note`} className={fits ? 'measure-note' : 'measure-note off'} aria-live="polite">
          {note}
        </p>
        <div className="tries">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" aria-pressed={text === ex} onClick={() => setText(ex)}>
              {ex}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Eases a number toward its target, or jumps there when motion is reduced. */
function useTween(target: number) {
  const [value, setValue] = useState(target)
  const current = useRef(target)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = target
      setValue(target)
      return
    }
    let raf = 0
    const step = () => {
      const next = current.current + (target - current.current) * 0.22
      current.current = Math.abs(target - next) < 0.002 ? target : next
      setValue(current.current)
      if (current.current !== target) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target])
  return value
}

function bedroom(w: number): Floor {
  const half = EXTERIOR_WALL / 2
  const bed = catalogItem('bed-queen')!
  const stand = catalogItem('nightstand')!
  const item = (type: string, x: number, y: number): Furniture => {
    const c = catalogItem(type)!
    return { id: type + x, type, name: c.name, x, y, rotation: 0, width: c.width, depth: c.depth, height: c.height, color: c.color }
  }
  const furniture = [item('bed-queen', 0, half + bed.depth / 2)]
  // Nightstands only where there's room for them beside the bed.
  const gap = 3 * IN
  if (w > bed.width + 2 * (stand.width + gap) + 0.3) {
    const off = bed.width / 2 + gap + stand.width / 2
    furniture.push(item('nightstand', -off, half + stand.depth / 2), item('nightstand', off, half + stand.depth / 2))
  }
  const openings: Opening[] = [
    { id: 'window', type: 'window', x: 0, y: DEPTH, angle: 0, width: 48 * IN, height: 54 * IN, sill: 30 * IN },
    { id: 'door', type: 'door', x: w / 2, y: DEPTH - 0.75, angle: 90, width: 32 * IN, height: 80 * IN, sill: 0, flip: true },
  ]
  return {
    id: 'measure',
    name: 'Bedroom',
    ceilingHeight: 9 * FT,
    rooms: [{ id: 'bedroom', name: 'Bedroom', kind: 'bedroom', points: rectPoints(-w / 2, 0, w / 2, DEPTH) }],
    openings,
    furniture,
  }
}
