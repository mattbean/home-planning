import type { Floor, Opening, Room, Vec2 } from '../store/types'
import { add, dist, distToLine, dot, lerp, norm, perp, pointInPolygon, projectT, scale, sub } from './geometry'

export const EXTERIOR_WALL = 0.15
export const INTERIOR_WALL = 0.1
export const SLAB = 0.3

export interface Wall {
  key: string
  a: Vec2
  b: Vec2
  /** Room on the left (+normal side) and right (-normal side), if any. */
  left?: Room
  right?: Room
  exterior: boolean
  thickness: number
  height: number
}

const r = (n: number) => Math.round(n * 1000)
const pkey = (p: Vec2) => `${r(p.x)},${r(p.y)}`

export function roomCeiling(room: Room, floor: Floor) {
  return room.ceilingHeight ?? floor.ceilingHeight
}

/**
 * Walls are derived from room outlines. Edges shared by neighbouring rooms
 * collapse into one wall, so rooms never get doubled-up walls.
 */
export function computeWalls(floor: Floor): Wall[] {
  const rooms = floor.rooms
  const verts: Vec2[] = []
  for (const room of rooms) verts.push(...room.points)

  const segs = new Map<string, { a: Vec2; b: Vec2 }>()
  for (const room of rooms) {
    const pts = room.points
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      const L = dist(a, b)
      if (L < 1e-3) continue
      const ts = [0, 1]
      for (const p of verts) {
        const t = projectT(p, a, b)
        if (t <= 1e-6 || t >= 1 - 1e-6) continue
        if (distToLine(p, a, b) < 1e-3) ts.push(t)
      }
      ts.sort((x, y) => x - y)
      for (let k = 0; k < ts.length - 1; k++) {
        if ((ts[k + 1] - ts[k]) * L < 1e-3) continue
        const p = lerp(a, b, ts[k])
        const q = lerp(a, b, ts[k + 1])
        // Order endpoints numerically so every piece of one wall line points the same way.
        const pFirst = r(p.x) < r(q.x) || (r(p.x) === r(q.x) && r(p.y) < r(q.y))
        const [s, e] = pFirst ? [p, q] : [q, p]
        const key = `${pkey(s)}|${pkey(e)}`
        if (!segs.has(key)) segs.set(key, { a: s, b: e })
      }
    }
  }

  const walls: Wall[] = []
  for (const [key, { a, b }] of segs) {
    const d = norm(sub(b, a))
    const n = perp(d)
    const mid = lerp(a, b, 0.5)
    const probe = 0.02
    const pl = add(mid, scale(n, probe))
    const pr = add(mid, scale(n, -probe))
    // Topmost room wins when rooms overlap.
    let left: Room | undefined
    let right: Room | undefined
    for (const room of rooms) {
      if (pointInPolygon(pl, room.points)) left = room
      if (pointInPolygon(pr, room.points)) right = room
    }
    // Decks and patios get a floor but no walls of their own.
    if (left?.kind === 'outdoor') left = undefined
    if (right?.kind === 'outdoor') right = undefined
    if (!left && !right) continue
    // A segment with the same room on both sides lies inside a room: skip it.
    if (left && right && left.id === right.id) continue
    const exterior = !left || !right
    const height = Math.max(left ? roomCeiling(left, floor) : 0, right ? roomCeiling(right, floor) : 0, 0.5)
    walls.push({ key, a, b, left, right, exterior, thickness: exterior ? EXTERIOR_WALL : INTERIOR_WALL, height })
  }
  return mergeCollinear(walls)
}

/** Joins wall pieces that continue in a straight line with the same neighbours. */
function mergeCollinear(walls: Wall[]): Wall[] {
  const out = [...walls]
  let merged = true
  while (merged) {
    merged = false
    outer: for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const w1 = out[i]
        const w2 = out[j]
        if (w1.left?.id !== w2.left?.id || w1.right?.id !== w2.right?.id) continue
        if (Math.abs(w1.height - w2.height) > 1e-6) continue
        const d1 = norm(sub(w1.b, w1.a))
        const d2 = norm(sub(w2.b, w2.a))
        if (dot(d1, d2) < 0.99999) continue
        let joined: Wall | null = null
        if (dist(w1.b, w2.a) < 1e-3 && distToLine(w2.b, w1.a, w1.b) < 1e-4) joined = { ...w1, b: w2.b }
        else if (dist(w2.b, w1.a) < 1e-3 && distToLine(w1.b, w2.a, w2.b) < 1e-4) joined = { ...w1, a: w2.a }
        if (joined) {
          joined.key = `${pkey(joined.a)}|${pkey(joined.b)}`
          out.splice(j, 1)
          out[i] = joined
          merged = true
          break outer
        }
      }
    }
  }
  return out
}

export interface WallOpening {
  opening: Opening
  /** Distance along the wall from a to the opening's start and end. */
  s0: number
  s1: number
}

const WALL_TOLERANCE = 0.06

export function isOnWall(o: Opening, w: Wall) {
  const d = norm(sub(w.b, w.a))
  const od = { x: Math.cos((o.angle * Math.PI) / 180), y: Math.sin((o.angle * Math.PI) / 180) }
  if (Math.abs(dot(d, od)) < 0.995) return false
  if (distToLine(o, w.a, w.b) > Math.max(WALL_TOLERANCE, w.thickness / 2)) return false
  const L = dist(w.a, w.b)
  const s = projectT(o, w.a, w.b) * L
  return s > -1e-3 && s < L + 1e-3
}

export function openingsOnWall(w: Wall, openings: Opening[]): WallOpening[] {
  const L = dist(w.a, w.b)
  const out: WallOpening[] = []
  for (const o of openings) {
    if (!isOnWall(o, w)) continue
    const s = projectT(o, w.a, w.b) * L
    out.push({ opening: o, s0: Math.max(0, s - o.width / 2), s1: Math.min(L, s + o.width / 2) })
  }
  return out.sort((x, y) => x.s0 - y.s0)
}

/** The nearest wall to a point, with the projected position along it. */
export function nearestWall(p: Vec2, walls: Wall[], maxDist: number) {
  let best: { wall: Wall; t: number; d: number } | null = null
  for (const w of walls) {
    const t = projectT(p, w.a, w.b)
    if (t < 0 || t > 1) continue
    const d = distToLine(p, w.a, w.b)
    if (d <= maxDist && (!best || d < best.d)) best = { wall: w, t, d }
  }
  return best
}

export function wallAngle(w: Wall) {
  return (Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) * 180) / Math.PI
}

export function wallLength(w: Wall) {
  return dist(w.a, w.b)
}

export interface WallPiece {
  /** Start and end distance along the wall. */
  s0: number
  s1: number
  /** Bottom and top height. */
  z0: number
  z1: number
}

/** Splits a wall into solid boxes around its door and window holes. */
export function wallPieces(w: Wall, openings: WallOpening[]): WallPiece[] {
  const L = wallLength(w)
  const pieces: WallPiece[] = []
  let cursor = 0
  for (const { opening: o, s0, s1 } of openings) {
    if (s0 > cursor + 1e-4) pieces.push({ s0: cursor, s1: s0, z0: 0, z1: w.height })
    const a = Math.max(s0, cursor)
    if (s1 > a + 1e-4) {
      if (o.sill > 1e-4) pieces.push({ s0: a, s1, z0: 0, z1: Math.min(o.sill, w.height) })
      const top = o.sill + o.height
      if (top < w.height - 1e-4) pieces.push({ s0: a, s1, z0: top, z1: w.height })
    }
    cursor = Math.max(cursor, s1)
  }
  if (cursor < L - 1e-4) pieces.push({ s0: cursor, s1: L, z0: 0, z1: w.height })
  return pieces
}

export function floorElevations(floors: Floor[]) {
  const out: number[] = []
  let z = 0
  for (const f of floors) {
    out.push(z)
    z += f.ceilingHeight + SLAB
  }
  return out
}

/**
 * The solid stretches of a wall in plan, as [start, end] distances with the
 * corner overlap already added at the wall's ends. Doors and windows are gaps.
 */
export function solidSpans(w: Wall, openings: Opening[]): [Vec2, Vec2][] {
  const L = wallLength(w)
  const d = norm(sub(w.b, w.a))
  const ext = w.thickness / 2
  const out: [Vec2, Vec2][] = []
  let cursor = 0
  const push = (s0: number, s1: number) => {
    if (s1 - s0 < 1e-3) return
    const a = s0 < 1e-4 ? s0 - ext : s0
    const b = s1 > L - 1e-4 ? s1 + ext : s1
    out.push([add(w.a, scale(d, a)), add(w.a, scale(d, b))])
  }
  for (const { s0, s1 } of openingsOnWall(w, openings)) {
    push(cursor, s0)
    cursor = Math.max(cursor, s1)
  }
  push(cursor, L)
  return out
}
