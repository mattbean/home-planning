// Plan drawing pieces with no editor state, shared by the editor
// (PlanView), the printable plan (StaticPlan) and the MCP server's renders.
import { memo, useMemo, type ReactNode } from 'react'
import type { Opening, Room, Vec2 } from '../../store/types'
import { add, area as polyArea, bounds, isAxisRect, labelPoint, scale, sub } from '../../lib/geometry'
import { formatArea, formatLength } from '../../lib/units'
import type { Palette } from '../../lib/theme'

export const NS = { vectorEffect: 'non-scaling-stroke' as const }

export const OpeningShape = memo(function OpeningShape({ o, thickness, pal, selected, hovered, interactive, zoom, cover }: { o: Opening; thickness: number; pal: Palette; selected: boolean; hovered: boolean; interactive: boolean; zoom: number; cover?: boolean }) {
  const rad = (o.angle * Math.PI) / 180
  const dir = { x: Math.cos(rad), y: Math.sin(rad) }
  const n = { x: -dir.y, y: dir.x }
  const c = { x: o.x, y: o.y }
  const a = add(c, scale(dir, -o.width / 2))
  const b = add(c, scale(dir, o.width / 2))
  const t = thickness
  const swing = o.flip ? { x: -Math.sin(rad), y: Math.cos(rad) } : { x: Math.sin(rad), y: -Math.cos(rad) }
  const hinge = o.hinge ? b : a
  const other = o.hinge ? a : b
  const color = selected || hovered ? pal.accent : pal.wall
  const jamb = (p: Vec2) => {
    const p1 = add(p, scale(n, -t / 2))
    const p2 = add(p, scale(n, t / 2))
    return <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={color} strokeWidth={1.5} {...NS} />
  }
  let detail: ReactNode = null
  if (o.type === 'door') {
    const leafEnd = add(hinge, scale(swing, o.width))
    const toOther = sub(other, hinge)
    const sweep = swing.x * toOther.y - swing.y * toOther.x > 0 ? 1 : 0
    detail = (
      <>
        <line x1={hinge.x} y1={hinge.y} x2={leafEnd.x} y2={leafEnd.y} stroke={color} strokeWidth={2} {...NS} />
        <path d={`M${leafEnd.x},${leafEnd.y} A${o.width},${o.width} 0 0 ${sweep} ${other.x},${other.y}`} fill="none" stroke={color} strokeWidth={1} strokeOpacity={0.55} strokeDasharray="3 2" {...NS} />
      </>
    )
  } else if (o.type === 'window') {
    detail = [-t / 2 + px2(zoom), 0, t / 2 - px2(zoom)].map((k, i) => {
      const p1 = add(a, scale(n, k))
      const p2 = add(b, scale(n, k))
      return <line key={i} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={selected || hovered ? pal.accent : pal.glass} strokeWidth={i === 1 ? 1.5 : 1} {...NS} />
    })
  } else if (o.type === 'slider') {
    const half = o.width / 2 + 0.03
    const panels = [
      [a, add(a, scale(dir, half)), -t / 6],
      [add(b, scale(dir, -half)), b, t / 6],
    ] as const
    detail = panels.map(([p, q, k], i) => {
      const p1 = add(p, scale(n, k))
      const q1 = add(q, scale(n, k))
      return <line key={i} x1={p1.x} y1={p1.y} x2={q1.x} y2={q1.y} stroke={selected || hovered ? pal.accent : pal.glass} strokeWidth={3} {...NS} />
    })
  }
  return (
    <g data-kind={interactive ? 'opening' : undefined} data-id={o.id} style={{ cursor: interactive ? 'grab' : undefined }}>
      {/* A lone preview needs its own gap; placed openings already cut the wall. */}
      {cover && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={pal.paper} strokeWidth={t + 0.01} />}
      {/* Generous transparent hit area. */}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={Math.max(t, 14 / zoom)} />
      {(o.type === 'window' || o.type === 'slider') && jamb(a)}
      {(o.type === 'window' || o.type === 'slider') && jamb(b)}
      {detail}
      {selected && (
        <polygon
          points={[add(a, scale(n, -t / 2 - 3 / zoom)), add(b, scale(n, -t / 2 - 3 / zoom)), add(b, scale(n, t / 2 + 3 / zoom)), add(a, scale(n, t / 2 + 3 / zoom))]
            .map((p) => `${p.x},${p.y}`)
            .join(' ')}
          fill={pal.accentSoft}
          stroke={pal.accent}
          strokeWidth={1.5}
          {...NS}
          pointerEvents="none"
        />
      )}
    </g>
  )
})

const px2 = (zoom: number) => 1.5 / zoom

export function RoomLabel({ room, at, S, zoom, units, pal, halo, floorCeiling }: { room: Room; at?: Vec2; S: (p: Vec2) => Vec2; zoom: number; units: 'imperial' | 'metric'; pal: Palette; halo?: string; floorCeiling?: number }) {
  const center = useMemo(() => labelPoint(room.points), [room.points])
  const lp = at ?? center
  const b = bounds(room.points)
  const wpx = (b.maxX - b.minX) * zoom
  const hpx = (b.maxY - b.minY) * zoom
  if (Math.min(wpx, hpx) < 34) return null
  const p = S(lp)
  const rect = isAxisRect(room.points)
  const sub = rect ? `${formatLength(b.maxX - b.minX, units)} × ${formatLength(b.maxY - b.minY, units)}` : formatArea(polyArea(room.points), units)
  const showSub = Math.min(wpx, hpx) > 64 && wpx > 80
  const nameSize = wpx < 90 ? 11 : 13
  // Long names wrap onto two lines before they get truncated.
  const fitChars = Math.max(4, Math.floor((wpx + 6) / (nameSize * 0.58)))
  let lines = [room.name]
  if (room.name.length > fitChars && room.name.includes(' ')) {
    const words = room.name.split(' ')
    let best = 1
    for (let k = 1; k < words.length; k++) {
      const a = words.slice(0, k).join(' ').length
      const b = words.slice(k).join(' ').length
      if (Math.max(a, b) < Math.max(words.slice(0, best).join(' ').length, words.slice(best).join(' ').length)) best = k
    }
    lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]
  }
  lines = lines.map((l) => truncate(l, fitChars))
  // A halo in the room's own color keeps labels legible over furniture.
  const haloProps = halo ? { stroke: halo, strokeWidth: 4, strokeLinejoin: 'round' as const, paintOrder: 'stroke' as const, strokeOpacity: 0.92 } : {}
  return (
    <g>
      <text x={p.x} y={(showSub ? p.y - 3 : p.y + 4) - (lines.length - 1) * nameSize * 0.55} textAnchor="middle" fontSize={nameSize} fontWeight={600} fill={pal.text} style={{ letterSpacing: '-0.01em' }} {...haloProps}>
        {lines.map((l, i) => (
          <tspan key={i} x={p.x} dy={i ? nameSize * 1.1 : 0}>
            {l}
          </tspan>
        ))}
      </text>
      {showSub && (
        <text x={p.x} y={p.y + 13 + (lines.length - 1) * nameSize * 0.55} textAnchor="middle" fontSize={11} fill={pal.muted} style={{ fontVariantNumeric: 'tabular-nums' }} {...haloProps}>
          {sub}
        </text>
      )}
      {showSub && room.ceilingHeight != null && floorCeiling != null && Math.abs(room.ceilingHeight - floorCeiling) > 0.01 && (
        <text x={p.x} y={p.y + 27 + (lines.length - 1) * nameSize * 0.55} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={pal.muted} style={{ fontVariantNumeric: 'tabular-nums' }} {...haloProps}>
          ↑ {formatLength(room.ceilingHeight, units)} ceiling
        </text>
      )}
    </g>
  )
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
