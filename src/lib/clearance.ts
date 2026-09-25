import type { Furniture, Vec2 } from '../store/types'
import { add, cross, dist, norm, rotate, scale, sub } from './geometry'
import type { Wall } from './walls'

export interface Clearance {
  from: Vec2
  to: Vec2
  length: number
}

/**
 * Distances from each side of an item to the wall it faces, measured
 * perpendicular to the item. Answers "is there room to walk around the bed?".
 */
export function clearances(f: Furniture, walls: Wall[], max = 3): Clearance[] {
  const out: Clearance[] = []
  const c = { x: f.x, y: f.y }
  const sides: [Vec2, number][] = [
    [{ x: 1, y: 0 }, f.width / 2],
    [{ x: -1, y: 0 }, f.width / 2],
    [{ x: 0, y: 1 }, f.depth / 2],
    [{ x: 0, y: -1 }, f.depth / 2],
  ]
  for (const [local, half] of sides) {
    const u = rotate(local, f.rotation)
    const from = add(c, scale(u, half))
    let best = Infinity
    for (const w of walls) {
      const t = raySegment(from, u, w.a, w.b)
      if (t === null) continue
      const d = norm(sub(w.b, w.a))
      // Measure to the wall's face, not its centerline.
      const cos = Math.abs(cross(d, u))
      if (cos < 0.2) continue
      const face = t - w.thickness / 2 / cos
      if (face > -0.01 && face < best) best = face
    }
    if (best < max && best > 0.02) out.push({ from, to: add(from, scale(u, best)), length: best })
  }
  return out
}

function raySegment(p: Vec2, u: Vec2, a: Vec2, b: Vec2): number | null {
  const s = sub(b, a)
  const den = cross(u, s)
  if (Math.abs(den) < 1e-9) return null
  const ap = sub(a, p)
  const t = cross(ap, s) / den
  const k = cross(ap, u) / den
  if (t < 0 || k < -1e-6 || k > 1 + 1e-6) return null
  return t
}

export { dist }
