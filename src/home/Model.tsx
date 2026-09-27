// A floor as Roomy draws it, whose walls can rise into a card model. The
// floor is an SVG made of the editor's own pieces (room fills, furniture
// symbols, doors and labels). Each wall is a box of CSS 3D faces whose top is
// the plan's wall line, so seen from straight above the model is the plan.
import { useMemo, type CSSProperties } from 'react'
import type { Floor, Project, Vec2 } from '../store/types'
import { add, bounds, norm, openLabelPoint, pointInPolygon, rectCorners, scale, sub } from '../lib/geometry'
import { computeWalls, EXTERIOR_WALL, isOnWall, openingsOnWall, wallLength, wallPieces } from '../lib/walls'
import { kindInfo } from '../lib/rooms'
import { mix } from '../lib/color'
import { furnitureHeight } from '../lib/factory'
import { FT } from '../lib/units'
import type { Palette } from '../lib/theme'
import { FurnitureSymbol } from '../components/plan/symbols'
import { OpeningShape, RoomLabel } from '../components/plan/shapes'

/** Walls are cut just above the doors, so every opening shows from above, as in a plan. */
const CUT = 2

/** How far the model turns in 3D, in degrees; wall shading assumes this view. */
export const SPIN = -34

interface Box {
  x: number
  y: number
  angle: number
  len: number
  t: number
  z0: number
  z1: number
  sill: boolean
  /** Outward normals of the faces at local y = 0, y = t, x = 0 and x = len. */
  normals: [Vec2, Vec2, Vec2, Vec2]
}

type Vars = CSSProperties & Record<`--${string}`, string | number>

export function Model({ project, floor, zoom, pad = 24, pal, dark, labels = true, ground = true }: { project: Project; floor: Floor; zoom: number; pad?: number; pal: Palette; dark: boolean; labels?: boolean; ground?: boolean }) {
  const m = useMemo(() => {
    const pts = [...floor.rooms.flatMap((r) => r.points), ...floor.furniture.map((f) => ({ x: f.x, y: f.y }))]
    const b = bounds(pts)
    const W = Math.ceil((b.maxX - b.minX) * zoom + pad * 2)
    const H = Math.ceil((b.maxY - b.minY) * zoom + pad * 2)
    const S = (p: Vec2) => ({ x: (p.x - b.minX) * zoom + pad, y: (p.y - b.minY) * zoom + pad })
    const center = S({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 })
    const walls = computeWalls(floor)

    const boxes: Box[] = []
    for (const w of walls) {
      const L = wallLength(w)
      const d = norm(sub(w.b, w.a))
      const ny = { x: -d.y, y: d.x }
      const angle = (Math.atan2(d.y, d.x) * 180) / Math.PI
      const cut = { ...w, height: Math.min(w.height, CUT) }
      for (const p of wallPieces(cut, openingsOnWall(w, floor.openings))) {
        // Pieces at the wall's ends reach half a wall further, to close the corners.
        const s0 = p.s0 < 1e-4 ? -w.thickness / 2 : p.s0
        const s1 = p.s1 > L - 1e-4 ? L + w.thickness / 2 : p.s1
        const o = S(add(add(w.a, scale(d, s0)), scale(ny, -w.thickness / 2)))
        boxes.push({
          x: o.x,
          y: o.y,
          angle,
          len: (s1 - s0) * zoom,
          t: w.thickness * zoom,
          z0: p.z0 * zoom,
          z1: p.z1 * zoom,
          sill: p.z1 < cut.height - 1e-4,
          normals: [scale(ny, -1), ny, scale(d, -1), d],
        })
      }
    }

    const rooms = floor.rooms.map((r) => {
      const ps = r.points.map(S)
      const c = ps.reduce((a, p) => ({ x: a.x + p.x / ps.length, y: a.y + p.y / ps.length }), { x: 0, y: 0 })
      const away = norm(sub(c, center))
      return { room: r, points: ps.map((p) => `${p.x},${p.y}`).join(' '), from: scale(away.x || away.y ? away : { x: 0, y: -1 }, 28) }
    })
    const furniture = [...floor.furniture].sort((a, c) => furnitureHeight(a, floor) - furnitureHeight(c, floor))
    const obstacles = floor.furniture.filter((f) => !f.type.startsWith('rug')).map((f) => rectCorners(f, f.width, f.depth, f.rotation))
    const labelAt = new Map(floor.rooms.map((r) => [r.id, openLabelPoint(r.points, obstacles.filter((o) => o.some((p) => pointInPolygon(p, r.points))))]))
    return { W, H, S, walls, boxes, rooms, furniture, labelAt, origin: S({ x: 0, y: 0 }) }
  }, [floor, zoom, pad])

  const { W, H, S } = m
  // Light falls from the viewer's left once the model has turned.
  const shade = (n: Vec2) => {
    const a = (SPIN * Math.PI) / 180
    const sx = n.x * Math.cos(a) - n.y * Math.sin(a)
    const k = Math.min(1, Math.max(0, 0.5 - sx * 0.5))
    return dark ? mix('#2A2B2F', '#4A4B51', k) : mix('#CFC8BD', '#FFFFFF', k)
  }
  const glass = mix(pal.glass, dark ? '#1A1B1E' : '#FFFFFF', 0.45)
  // Grid paper as in the editor: a line every foot, a darker one every five,
  // meeting at the plan's origin. It spreads past the drawing and fades out.
  const cell = FT * zoom
  const spread = Math.round(Math.max(W, H) * 0.45)
  const at = `${m.origin.x + spread}px ${m.origin.y + spread}px`

  return (
    <div className="model" style={{ width: W, height: H }}>
      {ground && (
        <div
          className="model-ground"
          style={{ inset: -spread, backgroundPosition: `${at}, ${at}, ${at}, ${at}`, backgroundSize: `${cell * 5}px ${cell * 5}px, ${cell * 5}px ${cell * 5}px, ${cell}px ${cell}px, ${cell}px ${cell}px` }}
        />
      )}
      <svg className="model-floor" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        {m.rooms.map(({ room, points, from }, i) => (
          <g key={room.id} className="room" style={{ '--i': i, '--dx': `${from.x}px`, '--dy': `${from.y}px` } as Vars}>
            <polygon points={points} fill={dark ? kindInfo(room.kind).fillDark : kindInfo(room.kind).fill} />
            <polygon className="room-pen" points={points} fill={pal.accentSoft} stroke={pal.accent} strokeWidth={2} />
          </g>
        ))}
        <g transform={`translate(${m.origin.x} ${m.origin.y}) scale(${zoom})`}>
          {m.furniture.map((f, i) => (
            <g key={f.id} className="item" style={{ '--i': i } as Vars}>
              <g transform={`translate(${f.x} ${f.y}) rotate(${f.rotation})`}>
                <FurnitureSymbol type={f.type} w={f.width} d={f.depth} color={f.color ?? '#999'} h={furnitureHeight(f, floor)} />
              </g>
            </g>
          ))}
          <g className="openings">
            {floor.openings.map((o) => (
              <OpeningShape key={o.id} o={o} thickness={m.walls.find((w) => isOnWall(o, w))?.thickness ?? EXTERIOR_WALL} pal={pal} selected={false} hovered={false} interactive={false} zoom={zoom} />
            ))}
          </g>
        </g>
        {labels && (
          <g className="labels">
            {floor.rooms.map((r) => (
              <RoomLabel key={r.id} room={r} at={m.labelAt.get(r.id)} S={S} zoom={zoom} units={project.units} pal={pal} halo={dark ? kindInfo(r.kind).fillDark : kindInfo(r.kind).fill} floorCeiling={floor.ceilingHeight} />
            ))}
          </g>
        )}
      </svg>
      <div className="model-walls">
        {m.boxes.map((b, i) => {
          const h = b.z1 - b.z0
          return (
            <div key={i} className={b.sill ? 'wall sill' : 'wall'} style={{ '--i': i, width: b.len, height: b.t, transform: `translate(${b.x}px, ${b.y}px) rotate(${b.angle}deg)` } as Vars}>
              <i style={{ width: b.len, height: h, transform: `translateZ(${b.z0}px) rotateX(90deg)`, background: shade(b.normals[0]) }} />
              <i style={{ top: b.t, width: b.len, height: h, transform: `translateZ(${b.z0}px) rotateX(90deg)`, background: shade(b.normals[1]) }} />
              <i style={{ width: h, height: b.t, transform: `translateZ(${b.z0}px) rotateY(-90deg)`, background: shade(b.normals[2]) }} />
              <i style={{ left: b.len, width: h, height: b.t, transform: `translateZ(${b.z0}px) rotateY(-90deg)`, background: shade(b.normals[3]) }} />
              <i className="top" style={{ width: b.len, height: b.t, transform: `translateZ(${b.z1}px)`, background: b.sill ? glass : pal.wall }} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
