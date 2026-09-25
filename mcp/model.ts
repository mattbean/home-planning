/**
 * Plan edits in terms Claude can use reliably: rooms by name, sides by compass
 * direction (north is up, so y grows southward), and lengths in the plan's own
 * units (feet or meters). Roomy stores everything in meters.
 */
import type { Floor, Furniture, Opening, OpeningType, Project, Room, RoomKind, Units, Vec2 } from '../src/store/types'
import { computeWalls, isOnWall, type Wall } from '../src/lib/walls'
import { area, bounds, dist, isAxisRect, lerp, norm, pointInPolygon, rectCorners, rectPoints, snapTo, sub, type Box } from '../src/lib/geometry'
import { newFurniture, newOpening, newRoom, openingDefaults, uid } from '../src/lib/factory'
import { deleteRoom, reconcileOpenings } from '../src/lib/ops'
import { catalogItem } from '../src/lib/catalog'
import { snapToWalls } from '../src/lib/furnitureSnap'
import { FT, defaultCeiling, parseLength } from '../src/lib/units'
import { kindInfo } from '../src/lib/rooms'

export class EditError extends Error {}

export type Side = 'north' | 'south' | 'east' | 'west'
export type Corner = 'northeast' | 'northwest' | 'southeast' | 'southwest'
export const SIDES: Side[] = ['north', 'east', 'south', 'west']

/** Meters per plan unit: a foot, or a meter. */
export const unitSize = (units: Units) => (units === 'imperial' ? FT : 1)
export const unitName = (units: Units) => (units === 'imperial' ? 'feet' : 'meters')

/** A length from Claude: a number in the plan's units, or text like `12' 6"` or `3.5 m`. */
export function toMeters(value: number | string, units: Units, what = 'length'): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new EditError(`${what} must be a number`)
    return value * unitSize(units)
  }
  const m = parseLength(value, units)
  if (m == null) throw new EditError(`Couldn't read ${what} "${value}". Use a number of ${unitName(units)}, or text like 12' 6" or 3.5 m.`)
  return m
}

/** Meters back to the plan's units, rounded for reading. */
export const toUnits = (m: number, units: Units) => Math.round((m / unitSize(units)) * 100) / 100

// Rooms share walls only when their corners match exactly; this keeps
// sums of converted feet from drifting apart by a hair.
const tidy = (m: number) => Math.round(m * 10000) / 10000

/** Catches unit mix-ups (4000 instead of 40) before they make a room the size of a town. */
function checkSize(name: string, units: Units, w: number, d: number, at: Vec2) {
  if (w > 150 || d > 150) throw new EditError(`"${name}" would be ${Math.round(Math.max(w, d))} m across, far bigger than a house. This plan is in ${unitName(units)}; check the numbers.`)
  if (Math.abs(at.x) > 1000 || Math.abs(at.y) > 1000) throw new EditError(`"${name}" would be more than 1 km from the rest of the plan. This plan is in ${unitName(units)}; check the numbers.`)
}

// ── Finding things ─────────────────────────────────────────────────────────

export function findFloor(p: Project, ref?: string | number): Floor {
  if (ref == null) return p.floors[0]
  if (typeof ref === 'number') {
    const f = p.floors[ref - 1]
    if (!f) throw new EditError(`There's no floor ${ref}; this plan has ${p.floors.length} (1 is the ground floor).`)
    return f
  }
  const f = p.floors.find((x) => x.id === ref || x.name.toLowerCase() === ref.toLowerCase())
  if (!f) throw new EditError(`No floor called "${ref}". Floors: ${p.floors.map((x) => x.name).join(', ')}.`)
  return f
}

export function findRoom(floor: Floor, ref: string): Room {
  const r = floor.rooms.find((x) => x.id === ref) ?? floor.rooms.find((x) => x.name.toLowerCase() === ref.trim().toLowerCase())
  if (!r) throw new EditError(`No room called "${ref}" on ${floor.name}. Rooms: ${floor.rooms.map((x) => x.name).join(', ') || 'none yet'}.`)
  return r
}

export const box = (room: Room): Box => bounds(room.points)

/** The direction pointing out of `room` through wall `w`. */
function outward(w: Wall, room: Room): Vec2 {
  // computeWalls puts the wall's left room on the side of perp(d) = (d.y, -d.x).
  const d = norm(sub(w.b, w.a))
  const left = { x: d.y, y: -d.x }
  return w.left === room ? { x: -left.x, y: -left.y } : left
}

/** Which compass side of `room` a wall is on, judged by the wall's outward direction. */
export function wallSide(w: Wall, room: Room): Side | null {
  const out = outward(w, room)
  if (out.y < -0.7) return 'north'
  if (out.y > 0.7) return 'south'
  if (out.x > 0.7) return 'east'
  if (out.x < -0.7) return 'west'
  return null
}

export const wallsOf = (walls: Wall[], room: Room) => walls.filter((w) => w.left === room || w.right === room)

// ── Rooms ──────────────────────────────────────────────────────────────────

export interface AddRoom {
  name: string
  kind?: RoomKind
  floor?: string | number
  width: number | string
  depth: number | string
  x?: number | string
  y?: number | string
  next_to?: string
  side?: Side
  align?: 'start' | 'center' | 'end'
  offset?: number | string
  ceiling?: number | string
}

/** The northwest corner for a new room, from x/y or from a room it sits beside. */
function placeRect(p: Project, floor: Floor, op: AddRoom, w: number, d: number): Vec2 {
  const u = p.units
  if (op.next_to) {
    if (!op.side) throw new EditError('Give `side` (north, south, east or west) with `next_to`.')
    const b = box(findRoom(floor, op.next_to))
    const off = op.offset != null ? toMeters(op.offset, u, 'offset') : 0
    const align = op.align ?? 'start'
    // Along the shared side: start = the west or north edges line up.
    const alongX = (len: number) => (align === 'start' ? b.minX : align === 'end' ? b.maxX - len : (b.minX + b.maxX) / 2 - len / 2) + off
    const alongY = (len: number) => (align === 'start' ? b.minY : align === 'end' ? b.maxY - len : (b.minY + b.maxY) / 2 - len / 2) + off
    switch (op.side) {
      case 'east':
        return { x: b.maxX, y: alongY(d) }
      case 'west':
        return { x: b.minX - w, y: alongY(d) }
      case 'north':
        return { x: alongX(w), y: b.minY - d }
      case 'south':
        return { x: alongX(w), y: b.maxY }
    }
  }
  const first = p.floors.every((f) => f.rooms.length === 0)
  if (op.x == null || op.y == null) {
    if (first) return { x: 0, y: 0 }
    throw new EditError(`Give x and y (the northwest corner) or next_to + side for "${op.name}".`)
  }
  return { x: toMeters(op.x, u, 'x'), y: toMeters(op.y, u, 'y') }
}

function uniqueName(floor: Floor, name: string, except?: Room) {
  const clash = floor.rooms.find((r) => r !== except && r.name.toLowerCase() === name.trim().toLowerCase())
  if (clash) throw new EditError(`There's already a room called "${clash.name}" on ${floor.name}. Room names must be unique on a floor.`)
  return name.trim()
}

export function addRoom(p: Project, op: AddRoom): Room {
  const floor = findFloor(p, op.floor)
  const w = toMeters(op.width, p.units, 'width')
  const d = toMeters(op.depth, p.units, 'depth')
  if (w < 0.5 || d < 0.5) throw new EditError(`"${op.name}" is too small; rooms need at least 0.5 m (1'8") each way.`)
  const at = placeRect(p, floor, op, w, d)
  checkSize(op.name, p.units, w, d, at)
  const room = newRoom(rectPoints(tidy(at.x), tidy(at.y), tidy(at.x + w), tidy(at.y + d)), op.kind ?? 'other', uniqueName(floor, op.name))
  if (op.ceiling != null) room.ceilingHeight = toMeters(op.ceiling, p.units, 'ceiling')
  floor.rooms.push(room)
  return room
}

export function addRoomShape(p: Project, op: { name: string; kind?: RoomKind; floor?: string | number; points: [number | string, number | string][] }): Room {
  const floor = findFloor(p, op.floor)
  if (op.points.length < 3) throw new EditError('A room shape needs at least 3 corners.')
  const pts = op.points.map(([x, y]) => ({ x: tidy(toMeters(x, p.units, 'x')), y: tidy(toMeters(y, p.units, 'y')) }))
  if (area(pts) < 0.25) throw new EditError(`"${op.name}" has almost no area. Check its corners.`)
  const pb = bounds(pts)
  checkSize(op.name, p.units, pb.maxX - pb.minX, pb.maxY - pb.minY, { x: pb.minX, y: pb.minY })
  const room = newRoom(pts, op.kind ?? 'other', uniqueName(floor, op.name))
  floor.rooms.push(room)
  return room
}

export function updateRoom(
  p: Project,
  op: { room: string; floor?: string | number; name?: string; kind?: RoomKind; width?: number | string; depth?: number | string; x?: number | string; y?: number | string; ceiling?: number | string | null },
): { room: Room; removed: string[] } {
  const floor = findFloor(p, op.floor)
  const room = findRoom(floor, op.room)
  const removed: string[] = []
  if (op.name) room.name = uniqueName(floor, op.name, room)
  if (op.kind) {
    room.kind = op.kind
    room.finish = kindInfo(op.kind).finish
  }
  if (op.ceiling !== undefined) room.ceilingHeight = op.ceiling === null ? undefined : toMeters(op.ceiling, p.units, 'ceiling')
  if (op.width != null || op.depth != null || op.x != null || op.y != null) {
    if (!isAxisRect(room.points)) throw new EditError(`"${room.name}" isn't a rectangle; replace it with add_room_shape instead.`)
    const b = box(room)
    const x = op.x != null ? toMeters(op.x, p.units, 'x') : b.minX
    const y = op.y != null ? toMeters(op.y, p.units, 'y') : b.minY
    const w = op.width != null ? toMeters(op.width, p.units, 'width') : b.maxX - b.minX
    const d = op.depth != null ? toMeters(op.depth, p.units, 'depth') : b.maxY - b.minY
    checkSize(room.name, p.units, w, d, { x, y })
    // The room's doors and windows, and who is on the other side of each.
    const attached = wallsOf(computeWalls(floor), room).flatMap((wall) =>
      floor.openings.filter((o) => isOnWall(o, wall)).map((o) => ({ o, side: wallSide(wall, room), other: wall.left === room ? wall.right : wall.left })),
    )
    const inside = floor.furniture.filter((f) => pointInPolygon(f, room.points))
    room.points = rectPoints(tidy(x), tidy(y), tidy(x + w), tidy(y + d))
    const nb = box(room)
    const dx = nb.minX - b.minX
    const dy = nb.minY - b.minY
    // Furniture moves with its room.
    for (const f of inside) Object.assign(f, { x: f.x + dx, y: f.y + dy })
    // Outside doors and windows follow their wall, and slide along with the room.
    for (const { o, side, other } of attached) {
      if (other || !side) continue
      const shift =
        side === 'north' ? { x: dx, y: nb.minY - b.minY } : side === 'south' ? { x: dx, y: nb.maxY - b.maxY } : side === 'west' ? { x: nb.minX - b.minX, y: dy } : { x: nb.maxX - b.maxX, y: dy }
      o.x += shift.x
      o.y += shift.y
    }
    // A door to another room survives only if the two still share a wall.
    const walls = computeWalls(floor)
    for (const { o, other } of attached) {
      if (!other || walls.some((wall) => (wall.left === room && wall.right === other) || (wall.right === room && wall.left === other))) continue
      floor.openings = floor.openings.filter((x) => x !== o)
      removed.push(`the ${o.type === 'opening' ? 'opening' : o.type} to ${other.name}`)
    }
  }
  return { room, removed }
}

export function removeRoom(p: Project, op: { room: string; floor?: string | number }) {
  const floor = findFloor(p, op.floor)
  // Roomy's own delete, which also removes the furniture inside it.
  deleteRoom(floor, findRoom(floor, op.room).id)
}

// ── Floors ─────────────────────────────────────────────────────────────────

export function addFloor(p: Project, op: { name: string; ceiling?: number | string }): Floor {
  if (p.floors.some((f) => f.name.toLowerCase() === op.name.toLowerCase())) throw new EditError(`There's already a floor called "${op.name}".`)
  const floor: Floor = {
    id: uid(),
    name: op.name,
    ceilingHeight: op.ceiling != null ? toMeters(op.ceiling, p.units, 'ceiling') : defaultCeiling(p.units),
    rooms: [],
    openings: [],
    furniture: [],
  }
  p.floors.push(floor)
  return floor
}

export function updateFloor(p: Project, op: { floor: string | number; name?: string; ceiling?: number | string }) {
  const floor = findFloor(p, op.floor)
  if (op.name) floor.name = op.name
  if (op.ceiling != null) {
    floor.ceilingHeight = toMeters(op.ceiling, p.units, 'ceiling')
    // Stairs always climb exactly one floor.
    for (const f of floor.furniture) if (f.type === 'stairs') f.height = newFurniture('stairs', 0, 0, 0, floor).height
  }
}

// ── Doors, windows and openings ────────────────────────────────────────────

/** Puts an opening on a wall at fraction t, keeping it on the wall (Roomy's placeOnWall). */
function onWall(o: Opening, w: Wall, t: number) {
  const L = dist(w.a, w.b)
  o.width = o.type === 'opening' ? Math.min(o.width, L) : Math.min(o.width, Math.max(0.3, L - 0.1))
  const s = Math.max(o.width / 2, Math.min(L - o.width / 2, t * L))
  const pt = lerp(w.a, w.b, s / L)
  o.x = pt.x
  o.y = pt.y
  o.angle = (Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) * 180) / Math.PI
}

/** Parts of the wall (as fractions) already taken by other openings. */
function taken(w: Wall, floor: Floor): [number, number][] {
  const L = dist(w.a, w.b)
  return floor.openings
    .filter((o) => isOnWall(o, w))
    .map((o) => {
      const s = ((o.x - w.a.x) * (w.b.x - w.a.x) + (o.y - w.a.y) * (w.b.y - w.a.y)) / L
      return [(s - o.width / 2) / L, (s + o.width / 2) / L] as [number, number]
    })
}

/** The nearest spot to t where an opening of this width fits between the others. */
function freeSpot(w: Wall, floor: Floor, width: number, t: number): number | null {
  const L = dist(w.a, w.b)
  const half = width / 2 / L
  const gap = 0.1 / L
  const busy = taken(w, floor)
  const fits = (c: number) => c - half >= 0 && c + half <= 1 && busy.every(([a, b]) => c + half + gap <= a || c - half - gap >= b)
  for (let k = 0; k <= 200; k++) {
    for (const c of [t + k / 400, t - k / 400]) if (fits(c)) return c
  }
  return null
}

/** Whether just outside `house` through wall `w` is inside `deck`. */
function touches(w: Wall, house: Room, deck: Room) {
  const out = outward(w, house)
  const mid = lerp(w.a, w.b, 0.5)
  return pointInPolygon({ x: mid.x + out.x * 0.2, y: mid.y + out.y * 0.2 }, deck.points)
}

function sharedWalls(floor: Floor, a: Room, b: Room) {
  return computeWalls(floor)
    .filter((w) => (w.left === a && w.right === b) || (w.left === b && w.right === a))
    .sort((x, y) => dist(y.a, y.b) - dist(x.a, x.b))
}

export interface AddDoor {
  between?: [string, string]
  room?: string
  side?: Side
  type?: 'door' | 'slider' | 'opening'
  width?: number | string
  at?: number
  floor?: string | number
}

export function addDoor(p: Project, op: AddDoor): Opening {
  const floor = findFloor(p, op.floor)
  const width = op.width != null ? toMeters(op.width, p.units, 'width') : null
  // A swinging door wider than 4' is really a garage or double doorway: a
  // 16' leaf would sweep the whole room.
  const type: OpeningType = (op.type ?? 'door') === 'door' && width != null && width > 48 * 0.0254 ? 'opening' : (op.type ?? 'door')
  const o = newOpening(type, p.units, 0, 0, 0)
  if (width != null) o.width = width
  const t = op.at ?? 0.5
  let wall: Wall | undefined
  let into: Room | undefined
  if (op.between) {
    const [a, b] = op.between.map((r) => findRoom(floor, r))
    if (a.kind === 'outdoor' && b.kind === 'outdoor') throw new EditError(`"${a.name}" and "${b.name}" are both outdoors; they need no door.`)
    if (a.kind === 'outdoor' || b.kind === 'outdoor') {
      // Decks have no walls: the door goes in the house wall the deck touches.
      const [house, deck] = a.kind === 'outdoor' ? [b, a] : [a, b]
      wall = wallsOf(computeWalls(floor), house)
        .filter((w) => w.exterior && touches(w, house, deck))
        .sort((x, y) => dist(y.a, y.b) - dist(x.a, x.b))[0]
      if (!wall) throw new EditError(`"${deck.name}" doesn't touch an outside wall of "${house.name}". Place it with next_to: "${house.name}".`)
      into = house
    } else {
      wall = sharedWalls(floor, a, b)[0]
      if (!wall) throw new EditError(`"${a.name}" and "${b.name}" don't share a wall. Put a hallway between them, or move one next to the other.`)
      into = b
    }
  } else if (op.room && op.side) {
    const room = findRoom(floor, op.room)
    const candidates = wallsOf(computeWalls(floor), room)
      .filter((w) => wallSide(w, room) === op.side && w.exterior)
      .sort((x, y) => dist(y.a, y.b) - dist(x.a, x.b))
    wall = candidates[0]
    if (!wall) throw new EditError(`"${room.name}" has no outside wall on its ${op.side} side. Use between to connect it to the room there.`)
    if (!op.width && type === 'door') o.width = p.units === 'imperial' ? 36 * 0.0254 : 0.9 // front doors are wider
    into = room
  } else throw new EditError('Give between: [room, room] for an inside door, or room + side for an outside door.')
  const spot = freeSpot(wall, floor, Math.min(o.width, dist(wall.a, wall.b) - 0.1), t)
  if (spot == null) throw new EditError('That wall is full of other doors and windows.')
  onWall(o, wall, spot)
  // Doors swing into the room they lead to. Unflipped, a door swings toward
  // the wall's left room (see OpeningShape), since its angle follows the wall.
  o.flip = wall.right === into
  floor.openings.push(o)
  return o
}

export function addWindows(
  p: Project,
  op: { room: string; side: Side; count?: number; width?: number | string; height?: number | string; sill?: number | string; floor?: string | number },
): Opening[] {
  const floor = findFloor(p, op.floor)
  const room = findRoom(floor, op.room)
  // Pieces of wall too short for a window (next to a deck or a jog) are skipped.
  const walls = wallsOf(computeWalls(floor), room).filter((w) => w.exterior && wallSide(w, room) === op.side && dist(w.a, w.b) >= 0.8)
  if (!walls.length) throw new EditError(`"${room.name}" has no outside wall on its ${op.side} side long enough for a window.`)
  const def = openingDefaults('window', p.units)
  const width = op.width != null ? toMeters(op.width, p.units, 'width') : def.width
  const count = Math.max(1, Math.min(8, op.count ?? 1))
  // Spread the windows evenly along the whole side, then find each one's wall.
  const total = walls.reduce((s, w) => s + dist(w.a, w.b), 0)
  const made: Opening[] = []
  for (let i = 0; i < count; i++) {
    let s = ((i + 0.5) / count) * total
    const w = walls.find((x) => (s -= dist(x.a, x.b)) <= 0) ?? walls[walls.length - 1]
    const L = dist(w.a, w.b)
    const t = (s + L) / L
    const spot = freeSpot(w, floor, Math.min(width, L - 0.2), Math.max(0, Math.min(1, t)))
    if (spot == null) continue
    const o = newOpening('window', p.units, 0, 0, 0)
    o.width = Math.min(width, L - 0.2)
    if (op.height != null) o.height = toMeters(op.height, p.units, 'height')
    if (op.sill != null) o.sill = toMeters(op.sill, p.units, 'sill')
    onWall(o, w, spot)
    floor.openings.push(o)
    made.push(o)
  }
  if (!made.length) throw new EditError(`No room for a window on the ${op.side} side of "${room.name}".`)
  return made
}

/** Takes out the wall between two rooms; they stay separate spaces (like Roomy's "Open it up"). */
export function openWall(p: Project, op: { between: [string, string]; floor?: string | number }): Opening[] {
  const floor = findFloor(p, op.floor)
  const [a, b] = op.between.map((r) => findRoom(floor, r))
  const walls = sharedWalls(floor, a, b)
  if (!walls.length) throw new EditError(`"${a.name}" and "${b.name}" don't share a wall.`)
  return walls.map((w) => {
    floor.openings = floor.openings.filter((o) => !isOnWall(o, w))
    const o = newOpening('opening', p.units, 0, 0, 0)
    o.width = dist(w.a, w.b)
    o.height = w.height
    onWall(o, w, 0.5)
    floor.openings.push(o)
    return o
  })
}

// ── Furniture ──────────────────────────────────────────────────────────────

/** Rotation that puts an item's back against a wall on that side (0 = back to the north wall, facing south). */
export const ROTATION: Record<Side, number> = { north: 0, east: 90, south: 180, west: -90 }

/** Footprint box of an item. */
export const footprint = (f: Pick<Furniture, 'x' | 'y' | 'width' | 'depth' | 'rotation'>) => bounds(rectCorners({ x: f.x, y: f.y }, f.width, f.depth, f.rotation))

export interface Place {
  type: string
  room: string
  floor?: string | number
  at?: Side | Corner | 'center'
  along?: number
  x?: number | string
  y?: number | string
  rotation?: number
  name?: string
  color?: string
  width?: number | string
  depth?: number | string
}

export function place(p: Project, op: Place): Furniture {
  const floor = findFloor(p, op.floor)
  const room = findRoom(floor, op.room)
  const item = catalogItem(op.type)
  if (!item) throw new EditError(`No furniture type "${op.type}". Use get_catalog to see the types.`)
  const f = newFurniture(op.type, 0, 0, 0, floor)
  if (op.name) f.name = op.name
  if (op.color) f.color = op.color
  if (op.width != null) f.width = toMeters(op.width, p.units, 'width')
  if (op.depth != null) f.depth = toMeters(op.depth, p.units, 'depth')
  const b = box(room)
  const at = op.x != null && op.y != null ? 'xy' : (op.at ?? (item.wall ? 'north' : 'center'))
  if (at === 'xy') {
    // Offsets from the room's northwest corner.
    f.x = b.minX + toMeters(op.x!, p.units, 'x')
    f.y = b.minY + toMeters(op.y!, p.units, 'y')
    f.rotation = op.rotation ?? 0
  } else if (at === 'center') {
    f.x = (b.minX + b.maxX) / 2
    f.y = (b.minY + b.maxY) / 2
    f.rotation = op.rotation ?? 0
  } else {
    const sides = (at.length > 5 ? [at.startsWith('north') ? 'north' : 'south', at.endsWith('east') ? 'east' : 'west'] : [at]) as Side[]
    const wallSideOf = sides[0]
    f.rotation = op.rotation ?? ROTATION[wallSideOf]
    Object.assign(f, againstWall(floor, room, f, wallSideOf, sides[1], op.along))
  }
  floor.furniture.push(f)
  return f
}

/** Puts an item's back against a side of the room, `along` 0..1 from its west/north end, or tucked into a corner. */
export function againstWall(floor: Floor, room: Room, f: Pick<Furniture, 'width' | 'depth' | 'rotation'>, side: Side, corner?: Side, along = 0.5) {
  const b = box(room)
  const walls = computeWalls(floor)
  const t = (s: Side) => wallsOf(walls, room).find((w) => wallSide(w, room) === s)?.thickness ?? 0.1
  const rot = f.rotation
  const ext = footprint({ x: 0, y: 0, width: f.width, depth: f.depth, rotation: rot })
  const halfX = (ext.maxX - ext.minX) / 2
  const halfY = (ext.maxY - ext.minY) / 2
  const inner = { minX: b.minX + t('west') / 2 + halfX, maxX: b.maxX - t('east') / 2 - halfX, minY: b.minY + t('north') / 2 + halfY, maxY: b.maxY - t('south') / 2 - halfY }
  const frac = (lo: number, hi: number, k: number) => (hi < lo ? (lo + hi) / 2 : lo + (hi - lo) * k)
  let x: number
  let y: number
  const k = corner ? (corner === 'east' || corner === 'south' ? 1 : 0) : along
  if (side === 'north' || side === 'south') {
    y = side === 'north' ? inner.minY : inner.maxY
    x = frac(inner.minX, inner.maxX, k)
  } else {
    x = side === 'west' ? inner.minX : inner.maxX
    y = frac(inner.minY, inner.maxY, k)
  }
  // Let Roomy's own snapping settle it flush against the wall.
  const snapped = snapToWalls({ x, y }, f.width, f.depth, rot, walls, 0.05, false)
  return { x: snapTo(snapped.x, 0.001), y: snapTo(snapped.y, 0.001), rotation: rot }
}

export function updateItem(p: Project, op: { id: string; x?: number | string; y?: number | string; rotation?: number; name?: string; color?: string }) {
  for (const floor of p.floors) {
    const f = floor.furniture.find((x) => x.id === op.id)
    if (!f) continue
    const room = floor.rooms.find((r) => pointInPolygon(f, r.points))
    const origin = room ? box(room) : { minX: 0, minY: 0 }
    if (op.x != null) f.x = origin.minX + toMeters(op.x, p.units, 'x')
    if (op.y != null) f.y = origin.minY + toMeters(op.y, p.units, 'y')
    if (op.rotation != null) f.rotation = op.rotation
    if (op.name) f.name = op.name
    if (op.color) f.color = op.color
    return f
  }
  throw new EditError(`No furniture with id "${op.id}". get_plan lists each item's id.`)
}

/** Removes a door, window, opening or furniture item by id. */
export function removeItem(p: Project, op: { id: string }) {
  for (const floor of p.floors) {
    const before = floor.openings.length + floor.furniture.length
    floor.openings = floor.openings.filter((o) => o.id !== op.id)
    floor.furniture = floor.furniture.filter((f) => f.id !== op.id)
    if (floor.openings.length + floor.furniture.length < before) return
  }
  throw new EditError(`Nothing with id "${op.id}". To remove a room, use delete_room.`)
}

/** Keeps doors and windows on their walls after rooms move or resize. */
export function settle(p: Project) {
  for (const floor of p.floors) reconcileOpenings(floor)
}
