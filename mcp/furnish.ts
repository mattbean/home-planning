/**
 * Furnishes a room from its kind and size, the way a person would: beds and
 * sofas on the longest wall without a door, doors kept clear to swing, and a
 * walkway around everything. It never overlaps what's already in the room.
 */
import type { Floor, Furniture, Project, Room } from '../src/store/types'
import { computeWalls, isOnWall, type Wall } from '../src/lib/walls'
import { rectsIntersect, type Box } from '../src/lib/geometry'
import { newFurniture } from '../src/lib/factory'
import { catalogItem } from '../src/lib/catalog'
import { againstWall, box, findFloor, findRoom, footprint, ROTATION, SIDES, wallSide, wallsOf, type Side } from './model'

const FLAT = new Set(['rug', 'rug-large'])
const OPPOSITE: Record<Side, Side> = { north: 'south', south: 'north', east: 'west', west: 'east' }

interface Ctx {
  floor: Floor
  room: Room
  b: Box
  walls: Wall[]
  /** Door swings, walkways and furniture already placed. */
  blocked: Box[]
  placed: Furniture[]
}

const sideLength = (b: Box, s: Side) => (s === 'north' || s === 'south' ? b.maxX - b.minX : b.maxY - b.minY)
const grow = (bx: Box, m: number): Box => ({ minX: bx.minX - m, minY: bx.minY - m, maxX: bx.maxX + m, maxY: bx.maxY + m })

function context(floor: Floor, room: Room): Ctx {
  const b = box(room)
  const walls = computeWalls(floor)
  const blocked: Box[] = []
  for (const w of wallsOf(walls, room)) {
    const side = wallSide(w, room)
    if (!side) continue
    // A door needs its own width to swing; a doorway or slider needs a
    // walkway. A wall opened up end to end has no single path to keep clear.
    for (const o of floor.openings.filter((x) => isOnWall(x, w) && x.type !== 'window' && !(x.type === 'opening' && x.width > 2.4))) {
      const reach = o.type === 'door' ? o.width + 0.1 : 0.75
      const half = o.width / 2 + 0.05
      const zone =
        side === 'north'
          ? { minX: o.x - half, maxX: o.x + half, minY: o.y, maxY: o.y + reach }
          : side === 'south'
            ? { minX: o.x - half, maxX: o.x + half, minY: o.y - reach, maxY: o.y }
            : side === 'west'
              ? { minX: o.x, maxX: o.x + reach, minY: o.y - half, maxY: o.y + half }
              : { minX: o.x - reach, maxX: o.x, minY: o.y - half, maxY: o.y + half }
      blocked.push(zone)
    }
  }
  const existing = floor.furniture.filter((f) => f.x >= b.minX && f.x <= b.maxX && f.y >= b.minY && f.y <= b.maxY && !FLAT.has(f.type))
  blocked.push(...existing.map((f) => footprint(f)))
  return { floor, room, b, walls, blocked, placed: [] }
}

/** Door-free wall length on each side, longest first. */
function sidesByFreeLength(c: Ctx): Side[] {
  const doorLen = (s: Side) =>
    wallsOf(c.walls, c.room)
      .filter((w) => wallSide(w, c.room) === s)
      .flatMap((w) => c.floor.openings.filter((o) => isOnWall(o, w) && o.type !== 'window'))
      .reduce((n, o) => n + o.width + 0.9, 0)
  return [...SIDES].sort((a, b) => sideLength(c.b, b) - doorLen(b) - (sideLength(c.b, a) - doorLen(a)))
}

const hasDoor = (c: Ctx, s: Side) =>
  wallsOf(c.walls, c.room).some((w) => wallSide(w, c.room) === s && c.floor.openings.some((o) => o.type !== 'window' && isOnWall(o, w)))

function fits(c: Ctx, fp: Box, flat = false) {
  const inside = fp.minX >= c.b.minX - 0.01 && fp.maxX <= c.b.maxX + 0.01 && fp.minY >= c.b.minY - 0.01 && fp.maxY <= c.b.maxY + 0.01
  return inside && (flat || c.blocked.every((x) => !rectsIntersect(grow(fp, -0.005), x)))
}

function commit(c: Ctx, f: Furniture, keepClear = 0) {
  c.placed.push(f)
  if (!FLAT.has(f.type)) c.blocked.push(grow(footprint(f), keepClear))
  return f
}

/** Tries each spot along a wall until the item fits. */
function onSide(c: Ctx, type: string, side: Side, alongs = [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, 0.95], keepClear = 0, width?: number) {
  for (const along of alongs) {
    const f = newFurniture(type, 0, 0, ROTATION[side], c.floor)
    if (width) f.width = width
    Object.assign(f, againstWall(c.floor, c.room, f, side, undefined, along))
    if (fits(c, footprint(f))) return commit(c, f, keepClear)
  }
  return null
}

/** An item at an exact center and rotation, if it fits. */
function at(c: Ctx, type: string, x: number, y: number, rotation: number, flat = false) {
  const f = newFurniture(type, x, y, rotation, c.floor)
  return fits(c, footprint(f), flat) ? commit(c, f) : null
}

/** A point `d` meters out from an item's front (the side it faces). */
function inFront(f: Furniture, d: number) {
  const r = (f.rotation * Math.PI) / 180
  // Rotation 0 faces south (+y).
  return { x: f.x - Math.sin(r) * d, y: f.y + Math.cos(r) * d }
}

/** Up to `max` items beside an item along its wall, left then right. */
function beside(c: Ctx, host: Furniture, type: string, gap = 0.03, max = 2) {
  const item = catalogItem(type)!
  const r = (host.rotation * Math.PI) / 180
  const along = { x: Math.cos(r), y: Math.sin(r) }
  const back = { x: Math.sin(r), y: -Math.cos(r) }
  const off = host.width / 2 + item.width / 2 + gap
  // Keep the backs flush on the same wall.
  const push = (host.depth - item.depth) / 2
  const out: Furniture[] = []
  for (const k of [-1, 1]) {
    if (out.length >= max) break
    const f = at(c, type, host.x + along.x * off * k + back.x * push, host.y + along.y * off * k + back.y * push, host.rotation)
    if (f) out.push(f)
  }
  return out
}

const minDim = (b: Box) => Math.min(b.maxX - b.minX, b.maxY - b.minY)
/** The first result that isn't null, trying each side in turn and stopping there. */
function first<T>(sides: Side[], fn: (s: Side) => T | null | false): T | null {
  for (const s of sides) {
    const r = fn(s)
    if (r) return r
  }
  return null
}
const maxDim = (b: Box) => Math.max(b.maxX - b.minX, b.maxY - b.minY)

// ── Recipes ────────────────────────────────────────────────────────────────

function bedroom(c: Ctx) {
  const m = minDim(c.b)
  const bed = m >= 3.8 ? 'bed-king' : m >= 3.2 ? 'bed-queen' : m >= 2.75 ? 'bed-full' : 'bed-twin'
  const sides = sidesByFreeLength(c)
  // The bed faces the door: its headboard goes on a wall without one, opposite the door if possible.
  const doorSide = SIDES.find((s) => hasDoor(c, s))
  const order = [doorSide ? OPPOSITE[doorSide] : sides[0], ...sides].filter((s, i, a) => a.indexOf(s) === i && !hasDoor(c, s))
  let b: Furniture | null = null
  for (const s of order.length ? order : sides) if ((b = onSide(c, bed, s, [0.5, 0.4, 0.6, 0.3, 0.7]))) break
  if (!b) return
  beside(c, b, 'nightstand')
  // Then 2' of walkway round the bed, so the dresser doesn't crowd it.
  c.blocked.push(grow(footprint(b), 0.6))
  // The dresser faces the bed if that wall has room, else any other free wall.
  const headboard = SIDES.find((s) => ROTATION[s] === b!.rotation) ?? 'north'
  for (const s of [OPPOSITE[headboard], ...sides.filter((x) => x !== headboard)]) if (onSide(c, 'dresser', s)) break
}

function living(c: Ctx) {
  const sides = sidesByFreeLength(c)
  const big = minDim(c.b) >= 4.6
  let sofa: Furniture | null = null
  let sofaSide: Side = sides[0]
  for (const s of sides) if ((sofa = onSide(c, big ? 'sectional' : 'sofa', s, [0.5, 0.4, 0.6])) || (sofa = onSide(c, 'sofa', s, [0.5, 0.4, 0.6]))) { sofaSide = s; break }
  if (!sofa) return
  const table = catalogItem('coffee-table')!
  const t = inFront(sofa, sofa.depth / 2 + 0.45 + table.depth / 2)
  const ct = at(c, 'coffee-table', t.x, t.y, sofa.rotation)
  if (ct) {
    const rugType = big ? 'rug-large' : 'rug'
    const r = inFront(sofa, sofa.depth / 2 + catalogItem(rugType)!.depth / 2 - 0.3)
    at(c, rugType, r.x, r.y, sofa.rotation, true)
  }
  // The TV faces the sofa from across the room, lined up with it.
  const across = OPPOSITE[sofaSide]
  const span = sideLength(c.b, across)
  const k = across === 'north' || across === 'south' ? (sofa.x - c.b.minX) / span : (sofa.y - c.b.minY) / span
  onSide(c, 'tv', across, [k, 0.5, 0.35, 0.65])
  if (ct) {
    const r = (sofa.rotation * Math.PI) / 180
    const side = { x: Math.cos(r), y: Math.sin(r) }
    const chair = catalogItem('armchair')!
    for (const k2 of [1, -1]) {
      const d = table.width / 2 + chair.depth / 2 + 0.4
      if (at(c, 'armchair', ct.x + side.x * d * k2, ct.y + side.y * d * k2, sofa.rotation + 90 * k2)) break
    }
  }
  beside(c, sofa, 'floor-lamp', 0.1, 1)
}

function dining(c: Ctx) {
  const w = c.b.maxX - c.b.minX
  const d = c.b.maxY - c.b.minY
  const cx = (c.b.minX + c.b.maxX) / 2
  const cy = (c.b.minY + c.b.maxY) / 2
  const type = minDim(c.b) >= 3.3 && maxDim(c.b) >= 3.9 ? 'dining-6' : minDim(c.b) >= 2.7 ? 'dining-4' : minDim(c.b) >= 2.4 ? 'dining-round' : null
  if (!type) return
  // The table's length runs along the room's.
  const table = at(c, type, cx, cy, w >= d ? 0 : 90)
  if (!table) return
  const long = table.rotation === 0
  const tw = table.width / 2
  const td = table.depth / 2
  const chair = catalogItem('chair')!
  const out = chair.depth / 2 + 0.05
  const seats: [number, number, number][] = []
  if (type === 'dining-round') seats.push([0, -(td + out), 0], [0, td + out, 180], [-(tw + out), 0, -90], [tw + out, 0, 90])
  else {
    const perSide = type === 'dining-6' ? [-0.45, 0.45] : [0]
    for (const k of perSide) seats.push([k * tw * 1.2, -(td + out), 0], [k * tw * 1.2, td + out, 180])
    seats.push([-(tw + out), 0, -90], [tw + out, 0, 90])
  }
  for (const [dx, dy, rot] of seats) {
    // Seats were laid out for a table running east–west; turn them with it.
    const [x, y, r] = long ? [dx, dy, rot] : [-dy, dx, rot + 90]
    at(c, 'chair', cx + x, cy + y, r)
  }
  const free = sidesByFreeLength(c).filter((s) => !hasDoor(c, s))
  for (const s of free) if (onSide(c, 'sideboard', s)) break
}

function kitchen(c: Ctx) {
  const sides = sidesByFreeLength(c)
  // One run of cabinets and appliances. What doesn't fit on the first wall
  // carries on along the next, which makes an L or U.
  let run = ['fridge', 'counter', 'range', 'counter', 'sink', 'dishwasher', 'counter']
  for (const s of sides) {
    if (!run.length) break
    const len = sideLength(c.b, s) - 0.2
    if (len < 1.2) continue
    const left: string[] = []
    let cursor = 0.1
    for (const type of run) {
      const item = catalogItem(type)!
      let placed = false
      // Slide along the wall past anything in the way, up to 1 m.
      for (let skip = 0; skip <= 1 && !placed; skip += 0.1) {
        const start = cursor + skip
        // Counters shrink to fill what's left of the wall.
        const width = type === 'counter' ? Math.min(item.width, len - start) : item.width
        if (width < 0.45 || start + width > len + 0.1) break
        if (onSide(c, type, s, [(start + width / 2) / sideLength(c.b, s)], 0, width)) {
          cursor = start + width + 0.005
          placed = true
        }
      }
      if (!placed) left.push(type)
    }
    // Filler counters don't need to follow onto another wall.
    run = left.some((t) => t !== 'counter') ? left : []
  }
  // An island needs about 3' of walkway all round.
  if (minDim(c.b) >= 3.7) {
    const cx = (c.b.minX + c.b.maxX) / 2
    const cy = (c.b.minY + c.b.maxY) / 2
    const rot = c.b.maxX - c.b.minX >= c.b.maxY - c.b.minY ? 0 : 90
    const probe = newFurniture('island', cx, cy, rot, c.floor)
    if (fits(c, grow(footprint(probe), 0.9))) {
      const island = commit(c, probe)
      const s1 = inFront(island, island.depth / 2 + 0.25)
      at(c, 'stool', s1.x, s1.y, island.rotation + 180)
    }
  }
}

function bath(c: Ctx) {
  const sides = sidesByFreeLength(c)
  // The tub goes across a short wall; a room too small for one gets a shower in a corner.
  const ends = SIDES.filter((s) => !hasDoor(c, s)).sort((a, b) => sideLength(c.b, a) - sideLength(c.b, b))
  if (!ends.some((s) => onSide(c, 'bathtub', s, [0.5, 0, 1]))) sides.some((s) => onSide(c, 'shower', s, [0, 1]))
  const double = maxDim(c.b) >= 3 && minDim(c.b) >= 2.4
  const vanity = first(sides, (s) => (double && onSide(c, 'vanity-double', s)) || onSide(c, 'vanity', s, [0.5, 0.3, 0.7, 0.15, 0.85]))
  if (!(vanity && beside(c, vanity, 'toilet', 0.15, 1).length)) sides.some((s) => onSide(c, 'toilet', s, [0.15, 0.85, 0.3, 0.7, 0.5]))
}

function office(c: Ctx) {
  const sides = sidesByFreeLength(c).filter((s) => !hasDoor(c, s))
  const desk = first(sides, (s) => onSide(c, 'desk', s))
  if (desk) {
    const p = inFront(desk, desk.depth / 2 + 0.35)
    at(c, 'office-chair', p.x, p.y, desk.rotation + 180)
  }
  for (const s of sidesByFreeLength(c)) if (onSide(c, 'bookshelf-tall', s, [0.1, 0.9, 0.5])) break
}

function laundry(c: Ctx) {
  for (const s of sidesByFreeLength(c)) {
    const washer = onSide(c, 'washer', s, [0.3, 0.2, 0.5])
    if (washer) {
      beside(c, washer, 'dryer', 0.02, 1)
      break
    }
  }
}

function garage(c: Ctx) {
  const car = catalogItem('car')!
  // Cars pull in through the garage door (the widest outside opening) and
  // stop short of the back wall, leaving a walkway to the door into the house.
  const doors = wallsOf(c.walls, c.room)
    .filter((w) => w.exterior)
    .flatMap((w) => c.floor.openings.filter((o) => o.type !== 'window' && isOnWall(o, w)).map((o) => ({ o, side: wallSide(w, c.room) })))
    .sort((a, b) => b.o.width - a.o.width)
  const front: Side = doors[0]?.side ?? (c.b.maxX - c.b.minX >= c.b.maxY - c.b.minY ? 'south' : 'east')
  const across = sideLength(c.b, front)
  const n = Math.max(1, Math.floor(across / (car.width + 1.1)))
  const deep = front === 'north' || front === 'south' ? c.b.maxY - c.b.minY : c.b.maxX - c.b.minX
  // How far each car's center sits from the back wall: best with a walkway
  // behind it, else centered, else close to the back (clear of doors in front).
  const insets = [1.1 + car.depth / 2 + 0.08, deep / 2, car.depth / 2 + 0.1]
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n
    // Each car may also shift up to half a meter toward the middle to clear a door.
    const toMiddle = k < 0.5 ? 1 : k > 0.5 ? -1 : 0
    placing: for (const shift of [0, 0.25, 0.5])
      for (const inset of insets) {
        const along = (front === 'north' || front === 'south' ? c.b.minX : c.b.minY) + across * k + shift * toMiddle
        const x = front === 'east' ? c.b.minX + inset : front === 'west' ? c.b.maxX - inset : along
        const y = front === 'south' ? c.b.minY + inset : front === 'north' ? c.b.maxY - inset : along
        if (at(c, 'car', x, y, front === 'north' || front === 'south' ? 0 : 90)) break placing
      }
  }
}

function outdoor(c: Ctx) {
  at(c, 'patio-table', (c.b.minX + c.b.maxX) / 2, (c.b.minY + c.b.maxY) / 2, 0)
  for (const s of sidesByFreeLength(c)) {
    const l = onSide(c, 'lounger', s, [0.15, 0.85])
    if (l) {
      beside(c, l, 'lounger', 0.3, 1)
      break
    }
  }
}

const RECIPES: Partial<Record<Room['kind'], (c: Ctx) => void>> = { bedroom, living, dining, kitchen, bath, office, laundry, garage, outdoor }

/** Furnishes one room; returns what was placed. Rooms with no recipe (halls, closets) are left empty. */
export function furnishRoom(p: Project, op: { room: string; floor?: string | number }): Furniture[] {
  const floor = findFloor(p, op.floor)
  const room = findRoom(floor, op.room)
  const recipe = RECIPES[room.kind]
  if (!recipe) return []
  const c = context(floor, room)
  recipe(c)
  floor.furniture.push(...c.placed)
  return c.placed
}

/** Furnishes every room on a floor that has no furniture yet. */
export function furnishAll(p: Project, op: { floor?: string | number }) {
  const floor = findFloor(p, op.floor)
  const out: { room: string; items: Furniture[] }[] = []
  for (const room of floor.rooms) {
    const b = box(room)
    const empty = !floor.furniture.some((f) => f.x > b.minX && f.x < b.maxX && f.y > b.minY && f.y < b.maxY)
    if (empty) out.push({ room: room.name, items: furnishRoom(p, { room: room.id, floor: floor.id }) })
  }
  return out
}

