import type { Floor, Opening, Room, Vec2 } from '../store/types'
import { add, dist, distToLine, dot, norm, pointInPolygon, projectT, samePoint, segmentsOverlap, sub } from './geometry'
import { computeWalls } from './walls'

export interface EdgeRef {
  roomId: string
  index: number
}

export function edgePoints(room: Room, index: number): [Vec2, Vec2] {
  return [room.points[index], room.points[(index + 1) % room.points.length]]
}

/**
 * All room edges that lie along the same wall as the given edge, following
 * overlaps transitively. Dragging one of them should drag them all, so rooms
 * stay connected the way real walls do.
 */
export function linkedEdges(floor: Floor, roomId: string, index: number): EdgeRef[] {
  const result: EdgeRef[] = [{ roomId, index }]
  const seen = new Set([`${roomId}:${index}`])
  const queue = [...result]
  while (queue.length) {
    const cur = queue.shift()!
    const room = floor.rooms.find((r) => r.id === cur.roomId)
    if (!room) continue
    const [a, b] = edgePoints(room, cur.index)
    for (const other of floor.rooms) {
      for (let i = 0; i < other.points.length; i++) {
        const key = `${other.id}:${i}`
        if (seen.has(key)) continue
        const [c, d] = edgePoints(other, i)
        if (segmentsOverlap(a, b, c, d)) {
          seen.add(key)
          const ref = { roomId: other.id, index: i }
          result.push(ref)
          queue.push(ref)
        }
      }
    }
  }
  return result
}

/** Openings whose center sits on one of the given edges. */
export function openingsOnEdges(floor: Floor, edges: EdgeRef[]): Opening[] {
  const out = new Set<Opening>()
  for (const e of edges) {
    const room = floor.rooms.find((r) => r.id === e.roomId)
    if (!room) continue
    const [a, b] = edgePoints(room, e.index)
    for (const o of floor.openings) {
      const t = projectT(o, a, b)
      if (t >= -1e-3 && t <= 1 + 1e-3 && distToLine(o, a, b) < 0.02) out.add(o)
    }
  }
  return [...out]
}

export interface EdgeDragState {
  edges: EdgeRef[]
  /** Original vertex positions keyed by room id. */
  original: Record<string, Vec2[]>
  openings: { id: string; x: number; y: number }[]
}

export function beginEdgeDrag(floor: Floor, roomId: string, index: number): EdgeDragState {
  const edges = linkedEdges(floor, roomId, index)
  const original: Record<string, Vec2[]> = {}
  for (const e of edges) {
    const room = floor.rooms.find((r) => r.id === e.roomId)!
    original[e.roomId] = room.points.map((p) => ({ ...p }))
  }
  const openings = openingsOnEdges(floor, edges).map((o) => ({ id: o.id, x: o.x, y: o.y }))
  return { edges, original, openings }
}

/** Applies an edge drag: every linked edge moves by the same offset. */
export function applyEdgeDrag(floor: Floor, st: EdgeDragState, offset: Vec2) {
  const moved = new Map<string, Set<number>>()
  for (const e of st.edges) {
    const room = floor.rooms.find((r) => r.id === e.roomId)
    if (!room) continue
    const set = moved.get(e.roomId) ?? new Set<number>()
    set.add(e.index)
    set.add((e.index + 1) % room.points.length)
    moved.set(e.roomId, set)
  }
  for (const [roomId, idxs] of moved) {
    const room = floor.rooms.find((r) => r.id === roomId)!
    const orig = st.original[roomId]
    room.points = orig.map((p, i) => (idxs.has(i) ? add(p, offset) : { ...p }))
  }
  for (const o of st.openings) {
    const op = floor.openings.find((x) => x.id === o.id)
    if (op) {
      op.x = o.x + offset.x
      op.y = o.y + offset.y
    }
  }
}

export interface VertexDragState {
  refs: { roomId: string; index: number }[]
  start: Vec2
}

/** Corners shared by several rooms move together. */
export function beginVertexDrag(floor: Floor, roomId: string, index: number): VertexDragState {
  const room = floor.rooms.find((r) => r.id === roomId)!
  const p = room.points[index]
  const refs: { roomId: string; index: number }[] = []
  for (const r of floor.rooms) r.points.forEach((q, i) => samePoint(p, q) && refs.push({ roomId: r.id, index: i }))
  return { refs, start: { ...p } }
}

export function applyVertexDrag(floor: Floor, st: VertexDragState, to: Vec2) {
  for (const ref of st.refs) {
    const room = floor.rooms.find((r) => r.id === ref.roomId)
    if (room) room.points[ref.index] = { ...to }
  }
}

export interface RoomDragState {
  roomId: string
  points: Vec2[]
  furniture: { id: string; x: number; y: number }[]
  openings: { id: string; x: number; y: number }[]
}

/** A room carries its furniture and its doors and windows along when moved. */
export function beginRoomDrag(floor: Floor, roomId: string): RoomDragState {
  const room = floor.rooms.find((r) => r.id === roomId)!
  const furniture = floor.furniture.filter((f) => topRoomAt(floor, f) === room).map((f) => ({ id: f.id, x: f.x, y: f.y }))
  const edges = room.points.map((_, i) => ({ roomId, index: i }))
  const openings = openingsOnEdges(floor, edges).map((o) => ({ id: o.id, x: o.x, y: o.y }))
  return { roomId, points: room.points.map((p) => ({ ...p })), furniture, openings }
}

export function applyRoomDrag(floor: Floor, st: RoomDragState, delta: Vec2) {
  const room = floor.rooms.find((r) => r.id === st.roomId)
  if (room) room.points = st.points.map((p) => add(p, delta))
  for (const f of st.furniture) {
    const it = floor.furniture.find((x) => x.id === f.id)
    if (it) {
      it.x = f.x + delta.x
      it.y = f.y + delta.y
    }
  }
  for (const o of st.openings) {
    const it = floor.openings.find((x) => x.id === o.id)
    if (it) {
      it.x = o.x + delta.x
      it.y = o.y + delta.y
    }
  }
}

export function topRoomAt(floor: Floor, p: Vec2): Room | undefined {
  let found: Room | undefined
  for (const r of floor.rooms) if (pointInPolygon(p, r.points)) found = r
  return found
}

/** Removes a room with its contents and any doors left hanging in mid-air. */
export function deleteRoom(floor: Floor, roomId: string) {
  const room = floor.rooms.find((r) => r.id === roomId)
  if (!room) return
  const inside = new Set(floor.furniture.filter((f) => topRoomAt(floor, f) === room).map((f) => f.id))
  floor.rooms = floor.rooms.filter((r) => r.id !== roomId)
  floor.furniture = floor.furniture.filter((f) => !inside.has(f.id) || topRoomAt(floor, f))
  reconcileOpenings(floor)
}


/**
 * Changes the length of one edge by pushing the following edge along it,
 * which keeps right angles intact. Neighbouring rooms follow the moved wall.
 */
export function setEdgeLength(floor: Floor, roomId: string, index: number, length: number) {
  const room = floor.rooms.find((r) => r.id === roomId)
  if (!room || length <= 0.05) return
  const n = room.points.length
  const [a, b] = edgePoints(room, index)
  const d = norm(sub(b, a))
  const delta = length - dist(a, b)
  const next = (index + 1) % n
  // Translate the next edge along this one: this edge grows by exactly
  // `delta` and keeps its direction, whatever the angle of its neighbours.
  const st = beginEdgeDrag(floor, roomId, next)
  applyEdgeDrag(floor, st, { x: d.x * delta, y: d.y * delta })
  reconcileOpenings(floor)
}

/** Width/depth editing for axis-aligned rectangles: grows right and down. */
export function setRectSize(floor: Floor, roomId: string, axis: 'x' | 'y', size: number) {
  const room = floor.rooms.find((r) => r.id === roomId)
  if (!room || size <= 0.05) return
  const xs = room.points.map((p) => p.x)
  const ys = room.points.map((p) => p.y)
  const min = axis === 'x' ? Math.min(...xs) : Math.min(...ys)
  const max = axis === 'x' ? Math.max(...xs) : Math.max(...ys)
  const idx = room.points.findIndex((p, i) => {
    const q = room.points[(i + 1) % room.points.length]
    return axis === 'x' ? Math.abs(p.x - max) < 1e-6 && Math.abs(q.x - max) < 1e-6 : Math.abs(p.y - max) < 1e-6 && Math.abs(q.y - max) < 1e-6
  })
  if (idx < 0) return
  const st = beginEdgeDrag(floor, roomId, idx)
  const delta = size - (max - min)
  applyEdgeDrag(floor, st, axis === 'x' ? { x: delta, y: 0 } : { x: 0, y: delta })
  reconcileOpenings(floor)
}

/**
 * After walls change, keep doors and windows sensible: an opening that now
 * overhangs its wall slides back along it (shrinking if the wall got too
 * short), one whose wall moved slightly follows it, and one whose wall is
 * gone is removed.
 */
export function reconcileOpenings(floor: Floor) {
  const walls = computeWalls(floor)
  const kept: Opening[] = []
  for (const o of floor.openings) {
    const od = { x: Math.cos((o.angle * Math.PI) / 180), y: Math.sin((o.angle * Math.PI) / 180) }
    let best: { a: Vec2; b: Vec2; t: number; gap: number } | null = null
    for (const w of walls) {
      const wd = norm(sub(w.b, w.a))
      if (Math.abs(dot(wd, od)) < 0.995) continue
      const L = dist(w.a, w.b)
      if (L < 0.3) continue
      const lateral = distToLine(o, w.a, w.b)
      if (lateral > 0.6) continue
      const t = Math.max(0, Math.min(1, projectT(o, w.a, w.b)))
      const along = Math.abs(projectT(o, w.a, w.b) - t) * L
      const gap = lateral + along
      if (gap < 1 && (!best || gap < best.gap)) best = { a: w.a, b: w.b, t, gap }
    }
    if (!best) continue
    const L = dist(best.a, best.b)
    // A doorway may span a whole wall ("open it up"); doors and windows need a little wall each side.
    const width = Math.min(o.width, o.type === 'opening' ? L : Math.max(0.3, L - 0.1))
    const s = Math.max(width / 2, Math.min(L - width / 2, best.t * L))
    const p = add(best.a, { x: ((best.b.x - best.a.x) * s) / L, y: ((best.b.y - best.a.y) * s) / L })
    if (width !== o.width || dist(p, o) > 1e-6) {
      o.width = width
      o.x = p.x
      o.y = p.y
    }
    kept.push(o)
  }
  floor.openings = kept
}
