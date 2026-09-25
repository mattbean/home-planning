import type { Vec2 } from '../store/types'
import { add, cross, dist, dot, norm, projectT, scale, sub, toDeg } from './geometry'
import type { Wall } from './walls'

export interface FurnitureSnap {
  x: number
  y: number
  rotation: number
  /** The wall the item's back is resting against. */
  wall?: Wall
}

/**
 * Wall magnet: brings a wall-hugging item's back flush against the nearest
 * wall, turns it to face into the room, and tucks it into corners.
 */
export function snapToWalls(p: Vec2, w: number, d: number, rotation: number, walls: Wall[], reach: number, orient: boolean): FurnitureSnap {
  let best: { wall: Wall; err: number; n: Vec2; foot: Vec2; dir: Vec2; target: number } | null = null
  for (const wall of walls) {
    const L = dist(wall.a, wall.b)
    const dir = norm(sub(wall.b, wall.a))
    const s = projectT(p, wall.a, wall.b) * L
    if (s < -0.05 || s > L + 0.05) continue
    const rel = sub(p, wall.a)
    const side = Math.sign(cross(dir, rel)) || 1
    // Unit normal from the wall toward the item.
    const n = scale({ x: -dir.y, y: dir.x }, side)
    const distance = Math.abs(cross(dir, rel))
    // The item's depth faces the wall when it's oriented; otherwise use its
    // current extent perpendicular to the wall.
    const extent = orient ? d / 2 : halfExtent(w, d, rotation, n)
    const target = wall.thickness / 2 + extent
    // Catch items whose back edge is near the wall — or already poking
    // through it, which is how people naturally drop big things.
    if (distance > target + reach) continue
    const err = Math.abs(distance - target)
    if (!best || err < best.err) best = { wall, err, n, foot: add(wall.a, scale(dir, s)), dir, target }
  }
  if (!best) return { x: p.x, y: p.y, rotation }

  const rot = orient ? toDeg(Math.atan2(-best.n.x, best.n.y)) : rotation
  let c = add(best.foot, scale(best.n, best.target))

  // Tuck into a corner if a perpendicular wall is close to the item's side.
  const along = orient ? w / 2 : halfExtent(w, d, rot, best.dir)
  let tuck: { shift: number; err: number } | null = null
  for (const wall of walls) {
    if (wall === best.wall) continue
    const wd = norm(sub(wall.b, wall.a))
    if (Math.abs(dot(wd, best.dir)) > 0.05) continue
    const s = projectT(c, wall.a, wall.b)
    if (s < -0.02 || s > 1.02) continue
    const rel = sub(c, wall.a)
    const off = cross(wd, rel)
    const need = wall.thickness / 2 + along
    const err = Math.abs(Math.abs(off) - need)
    if (err <= reach && (!tuck || err < tuck.err)) {
      const nn = scale({ x: -wd.y, y: wd.x }, Math.sign(off) || 1)
      // Shift along the host wall direction by the signed error.
      const shift = (need - Math.abs(off)) * dot(nn, best.dir)
      tuck = { shift, err }
    }
  }
  if (tuck) c = add(c, scale(best.dir, tuck.shift))
  return { x: c.x, y: c.y, rotation: normalizeRotation(rot), wall: best.wall }
}

function halfExtent(w: number, d: number, rotation: number, axis: Vec2) {
  const r = (rotation * Math.PI) / 180
  const ux = { x: Math.cos(r), y: Math.sin(r) }
  const uy = { x: -Math.sin(r), y: Math.cos(r) }
  return (Math.abs(dot(ux, axis)) * w) / 2 + (Math.abs(dot(uy, axis)) * d) / 2
}

export function normalizeRotation(r: number) {
  let x = r % 360
  if (x > 180) x -= 360
  if (x <= -180) x += 360
  return Math.round(x * 1000) / 1000
}
