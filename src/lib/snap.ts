import type { Vec2 } from '../store/types'
import { snapTo } from './geometry'

export interface Guide {
  axis: 'x' | 'y'
  value: number
  from: number
  to: number
}

export interface SnapOptions {
  /** Points to align with (corners of other rooms). */
  targets: Vec2[]
  /** Max snapping distance in meters. */
  threshold: number
  /** Grid step in meters, or 0 to disable. */
  grid: number
}

/** Snaps one point to nearby corners on each axis, falling back to the grid. */
export function snapPoint(p: Vec2, opts: SnapOptions): { p: Vec2; guides: Guide[] } {
  const guides: Guide[] = []
  let x = p.x
  let y = p.y
  const bx = bestAxis(p.x, opts.targets, 'x', opts.threshold)
  const by = bestAxis(p.y, opts.targets, 'y', opts.threshold)
  if (bx) x = bx.value
  else if (opts.grid) x = snapTo(p.x, opts.grid)
  if (by) y = by.value
  else if (opts.grid) y = snapTo(p.y, opts.grid)
  if (bx) guides.push(guideFor('x', x, y, bx.matches))
  if (by) guides.push(guideFor('y', y, x, by.matches))
  return { p: { x, y }, guides }
}

/**
 * Snaps a translation so any of the moving points lines up with a target.
 * `anchor` is snapped to the grid when nothing else is close.
 */
export function snapDelta(points: Vec2[], delta: Vec2, anchor: Vec2, opts: SnapOptions): { delta: Vec2; guides: Guide[] } {
  const best: { x?: { d: number; value: number; p: Vec2 }; y?: { d: number; value: number; p: Vec2 } } = {}
  for (const p of points) {
    const px = p.x + delta.x
    const py = p.y + delta.y
    for (const t of opts.targets) {
      const dx = Math.abs(t.x - px)
      if (dx <= opts.threshold && (!best.x || dx < best.x.d)) best.x = { d: dx, value: t.x - p.x, p }
      const dy = Math.abs(t.y - py)
      if (dy <= opts.threshold && (!best.y || dy < best.y.d)) best.y = { d: dy, value: t.y - p.y, p }
    }
  }
  const out = { ...delta }
  if (best.x) out.x = best.x.value
  else if (opts.grid) out.x = snapTo(anchor.x + delta.x, opts.grid) - anchor.x
  if (best.y) out.y = best.y.value
  else if (opts.grid) out.y = snapTo(anchor.y + delta.y, opts.grid) - anchor.y

  const guides: Guide[] = []
  if (best.x) {
    const x = best.x.p.x + out.x
    const moved = points.filter((p) => Math.abs(p.x + out.x - x) < 1e-6).map((p) => p.y + out.y)
    const matches = opts.targets.filter((t) => Math.abs(t.x - x) < 1e-6).map((t) => t.y)
    const all = [...moved, ...matches]
    guides.push({ axis: 'x', value: x, from: Math.min(...all), to: Math.max(...all) })
  }
  if (best.y) {
    const y = best.y.p.y + out.y
    const moved = points.filter((p) => Math.abs(p.y + out.y - y) < 1e-6).map((p) => p.x + out.x)
    const matches = opts.targets.filter((t) => Math.abs(t.y - y) < 1e-6).map((t) => t.x)
    const all = [...moved, ...matches]
    guides.push({ axis: 'y', value: y, from: Math.min(...all), to: Math.max(...all) })
  }
  return { delta: out, guides }
}

/** Snaps a single coordinate (used when dragging an edge along its normal). */
export function snapScalar(value: number, axis: 'x' | 'y', opts: SnapOptions): { value: number; snapped: boolean } {
  const b = bestAxis(value, opts.targets, axis, opts.threshold)
  if (b) return { value: b.value, snapped: true }
  return { value: opts.grid ? snapTo(value, opts.grid) : value, snapped: false }
}

function bestAxis(value: number, targets: Vec2[], axis: 'x' | 'y', threshold: number) {
  let best: { value: number; d: number } | null = null
  for (const t of targets) {
    const d = Math.abs(t[axis] - value)
    if (d <= threshold && (!best || d < best.d)) best = { value: t[axis], d }
  }
  if (!best) return null
  const matches = targets.filter((t) => Math.abs(t[axis] - best!.value) < 1e-6)
  return { value: best.value, matches }
}

function guideFor(axis: 'x' | 'y', value: number, other: number, matches: Vec2[]): Guide {
  const o = axis === 'x' ? 'y' : 'x'
  const vals = [other, ...matches.map((m) => m[o])]
  return { axis, value, from: Math.min(...vals), to: Math.max(...vals) }
}
