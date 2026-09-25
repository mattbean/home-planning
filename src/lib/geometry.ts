import type { Vec2 } from '../store/types'

export const EPS = 1e-4

export const v = (x: number, y: number): Vec2 => ({ x, y })
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y })
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s })
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y
export const cross = (a: Vec2, b: Vec2) => a.x * b.y - a.y * b.x
export const len = (a: Vec2) => Math.hypot(a.x, a.y)
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y)
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
export const norm = (a: Vec2): Vec2 => {
  const l = len(a)
  return l < EPS ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l }
}
/** Perpendicular, rotated 90° counter-clockwise in a y-down screen. */
export const perp = (a: Vec2): Vec2 => ({ x: a.y, y: -a.x })
export const samePoint = (a: Vec2, b: Vec2, eps = 1e-3) => Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps

export const toRad = (deg: number) => (deg * Math.PI) / 180
export const toDeg = (rad: number) => (rad * 180) / Math.PI

/** Rotates a point around the origin; positive angles turn clockwise on screen (y down). */
export function rotate(p: Vec2, deg: number): Vec2 {
  const r = toRad(deg)
  const c = Math.cos(r)
  const s = Math.sin(r)
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }
}

export function signedArea(pts: Vec2[]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

export const area = (pts: Vec2[]) => Math.abs(signedArea(pts))

export function centroid(pts: Vec2[]): Vec2 {
  const a = signedArea(pts)
  if (Math.abs(a) < EPS) {
    const s = pts.reduce((acc, p) => add(acc, p), v(0, 0))
    return scale(s, 1 / Math.max(1, pts.length))
  }
  let cx = 0
  let cy = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const f = p.x * q.y - q.x * p.y
    cx += (p.x + q.x) * f
    cy += (p.y + q.y) * f
  }
  return { x: cx / (6 * a), y: cy / (6 * a) }
}

export function pointInPolygon(p: Vec2, pts: Vec2[]) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function bounds(pts: Vec2[]): Box {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY }
}

/** Parameter t of the projection of p on segment ab (unclamped). */
export function projectT(p: Vec2, a: Vec2, b: Vec2) {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  return l2 < EPS * EPS ? 0 : dot(sub(p, a), ab) / l2
}

export function distToSegment(p: Vec2, a: Vec2, b: Vec2) {
  const t = Math.max(0, Math.min(1, projectT(p, a, b)))
  return dist(p, lerp(a, b, t))
}

export function distToLine(p: Vec2, a: Vec2, b: Vec2) {
  const d = norm(sub(b, a))
  return Math.abs(cross(d, sub(p, a)))
}

/** True when the polygon is an axis-aligned rectangle. */
export function isAxisRect(pts: Vec2[]) {
  if (pts.length !== 4) return false
  for (let i = 0; i < 4; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % 4]
    if (Math.abs(a.x - b.x) > 1e-4 && Math.abs(a.y - b.y) > 1e-4) return false
  }
  return true
}

export function rectPoints(x0: number, y0: number, x1: number, y1: number): Vec2[] {
  const minX = Math.min(x0, x1)
  const maxX = Math.max(x0, x1)
  const minY = Math.min(y0, y1)
  const maxY = Math.max(y0, y1)
  return [v(minX, minY), v(maxX, minY), v(maxX, maxY), v(minX, maxY)]
}

/** Makes a polygon wind clockwise on screen (positive signed area in y-down coords). */
export function clockwise(pts: Vec2[]) {
  return signedArea(pts) < 0 ? [...pts].reverse() : pts
}

/** Removes duplicate and collinear vertices. */
export function cleanPolygon(pts: Vec2[]): Vec2[] {
  let out = pts.filter((p, i) => !samePoint(p, pts[(i + 1) % pts.length]))
  let changed = true
  while (changed && out.length > 3) {
    changed = false
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length]
      const b = out[i]
      const c = out[(i + 1) % out.length]
      if (Math.abs(cross(sub(b, a), sub(c, b))) < 1e-6 && dot(sub(b, a), sub(c, b)) > 0) {
        out = out.filter((_, j) => j !== i)
        changed = true
        break
      }
    }
  }
  return out
}

/** Corners of a rotated rectangle centered at c. */
export function rectCorners(c: Vec2, w: number, d: number, rotation: number): Vec2[] {
  return [v(-w / 2, -d / 2), v(w / 2, -d / 2), v(w / 2, d / 2), v(-w / 2, d / 2)].map((p) => add(c, rotate(p, rotation)))
}

/**
 * A good spot for a label: the interior point farthest from the edges.
 * Cheap grid search, which is plenty for room-sized polygons.
 */
export function labelPoint(pts: Vec2[]): Vec2 {
  const c = centroid(pts)
  if (pointInPolygon(c, pts) && isConvex(pts)) return c
  const b = bounds(pts)
  const n = 24
  let best = c
  let bestD = -Infinity
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const p = v(b.minX + ((b.maxX - b.minX) * i) / n, b.minY + ((b.maxY - b.minY) * j) / n)
      if (!pointInPolygon(p, pts)) continue
      let d = Infinity
      for (let k = 0; k < pts.length; k++) d = Math.min(d, distToSegment(p, pts[k], pts[(k + 1) % pts.length]))
      // Prefer points near the centroid when clearances are similar.
      d -= dist(p, c) * 0.05
      if (d > bestD) {
        bestD = d
        best = p
      }
    }
  }
  return best
}

/**
 * Where a room's name reads best: the open floor farthest from walls and
 * furniture, nudged toward the middle of the room.
 */
export function openLabelPoint(pts: Vec2[], obstacles: Vec2[][]): Vec2 {
  if (!obstacles.length) return labelPoint(pts)
  const b = bounds(pts)
  const c = centroid(pts)
  const n = 20
  let best = labelPoint(pts)
  let bestScore = -Infinity
  for (let i = 1; i < n; i++) {
    for (let j = 1; j < n; j++) {
      const p = v(b.minX + ((b.maxX - b.minX) * i) / n, b.minY + ((b.maxY - b.minY) * j) / n)
      if (!pointInPolygon(p, pts)) continue
      let d = clearance(p, pts)
      for (const o of obstacles) {
        if (pointInPolygon(p, o)) {
          d = -1
          break
        }
        d = Math.min(d, clearance(p, o) * 1.4)
      }
      const score = Math.min(d, 1.2) - dist(p, c) * 0.06
      if (score > bestScore) {
        bestScore = score
        best = p
      }
    }
  }
  return best
}

/** Largest clearance from a point to the polygon's edges. */
export function clearance(p: Vec2, pts: Vec2[]) {
  let d = Infinity
  for (let k = 0; k < pts.length; k++) d = Math.min(d, distToSegment(p, pts[k], pts[(k + 1) % pts.length]))
  return d
}

export function isConvex(pts: Vec2[]) {
  let sign = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const c = pts[(i + 2) % pts.length]
    const z = cross(sub(b, a), sub(c, b))
    if (Math.abs(z) < 1e-9) continue
    if (sign === 0) sign = Math.sign(z)
    else if (Math.sign(z) !== sign) return false
  }
  return true
}

export const snapTo = (value: number, step: number) => Math.round(value / step) * step

export function segmentsOverlap(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2, eps = 1e-3) {
  // Collinear and sharing a stretch of positive length.
  if (distToLine(b1, a1, a2) > eps || distToLine(b2, a1, a2) > eps) return false
  const t1 = projectT(b1, a1, a2)
  const t2 = projectT(b2, a1, a2)
  const lo = Math.max(0, Math.min(t1, t2))
  const hi = Math.min(1, Math.max(t1, t2))
  return (hi - lo) * dist(a1, a2) > eps
}

export function rectsIntersect(a: Box, b: Box) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY
}
