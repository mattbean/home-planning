/**
 * Finds what's wrong with a plan, in terms specific enough to fix: rooms that
 * overlap or can't be reached, bedrooms without a window, furniture in the
 * way of a door. Claude runs this after each edit and fixes what it finds.
 */
import type { Floor, Opening, Project, Room } from '../src/store/types'
import { computeWalls, isOnWall, type Wall } from '../src/lib/walls'
import { area, bounds, pointInPolygon, rectsIntersect, type Box } from '../src/lib/geometry'
import { formatArea, formatLength, IN } from '../src/lib/units'
import { box, footprint, wallSide, wallsOf } from './model'

export interface Issue {
  severity: 'error' | 'warning'
  floor: string
  message: string
}

const FLAT = new Set(['rug', 'rug-large'])
const INDOOR = (r: Room) => r.kind !== 'outdoor'

/** Area two room outlines share, sampled on a 10 cm grid (0 when they only touch). */
function overlapArea(a: Room, b: Room) {
  const A = bounds(a.points)
  const B = bounds(b.points)
  const x0 = Math.max(A.minX, B.minX)
  const x1 = Math.min(A.maxX, B.maxX)
  const y0 = Math.max(A.minY, B.minY)
  const y1 = Math.min(A.maxY, B.maxY)
  if (x1 - x0 < 0.05 || y1 - y0 < 0.05) return 0
  // At most about 300 × 300 samples, however big the rooms.
  const step = Math.max(0.1, Math.max(x1 - x0, y1 - y0) / 300)
  let n = 0
  for (let i = 0; x0 + (i + 0.5) * step < x1; i++)
    for (let j = 0; y0 + (j + 0.5) * step < y1; j++) {
      const q = { x: x0 + (i + 0.5) * step, y: y0 + (j + 0.5) * step }
      if (pointInPolygon(q, a.points) && pointInPolygon(q, b.points)) n++
    }
  return n * step * step
}

const roomAt = (floor: Floor, x: number, y: number) => floor.rooms.find((r) => pointInPolygon({ x, y }, r.points))

/** Which rooms and the outside each door, slider or opening joins. */
function links(floor: Floor, walls: Wall[]) {
  const out: [Room | 'outside', Room | 'outside'][] = []
  for (const o of floor.openings) {
    if (o.type === 'window') continue
    const w = walls.find((x) => isOnWall(o, x))
    if (!w) continue
    out.push([w.left ?? 'outside', w.right ?? 'outside'])
  }
  return out
}

export function checkPlan(p: Project): { issues: Issue[]; summary: string } {
  const issues: Issue[] = []
  const add = (floor: Floor, severity: Issue['severity'], message: string) => issues.push({ severity, floor: floor.name, message })
  const u = p.units
  const L = (m: number) => formatLength(m, u)

  // ── Reaching every room, from outside and up the stairs ─────────────────
  const reached = new Set<Room | 'outside'>(['outside'])
  const edges: [Room | 'outside', Room | 'outside'][] = []
  p.floors.forEach((floor, level) => {
    const walls = computeWalls(floor)
    for (const [a, b] of links(floor, walls)) {
      // Only the ground floor opens straight onto the outside.
      if (level > 0 && (a === 'outside' || b === 'outside')) continue
      edges.push([a, b])
    }
    if (level === 0) for (const r of floor.rooms) if (r.kind === 'outdoor') edges.push([r, 'outside'])
    const above = p.floors[level + 1]
    for (const s of floor.furniture.filter((f) => f.type === 'stairs')) {
      const below = roomAt(floor, s.x, s.y)
      const fp = footprint(s)
      const upper = above && [roomAt(above, s.x, s.y), roomAt(above, fp.minX + 0.1, fp.minY + 0.1), roomAt(above, fp.maxX - 0.1, fp.maxY - 0.1)].find(Boolean)
      if (below && upper) edges.push([below, upper])
      if (above && !upper) add(floor, 'warning', `The stairs in ${below?.name ?? 'this floor'} lead to no room on ${above.name}. Put a room (a hall or landing) above them.`)
      if (!above) add(floor, 'warning', `The stairs in ${below?.name ?? 'this floor'} lead nowhere: there's no floor above. Add one with add_floor, or remove the stairs.`)
    }
  })
  for (let grew = true; grew; ) {
    grew = false
    for (const [a, b] of edges) {
      if (reached.has(a) !== reached.has(b)) {
        reached.add(a).add(b)
        grew = true
      }
    }
  }
  // The way in: a door from outside, or from a ground-floor deck, into an indoor room.
  const ground = p.floors[0]
  const outside = (x: Room | 'outside') => x === 'outside' || (x.kind === 'outdoor' && ground.rooms.includes(x))
  const indoor = (x: Room | 'outside') => x !== 'outside' && INDOOR(x)
  const hasEntry = edges.some(([a, b]) => (outside(a) && indoor(b)) || (outside(b) && indoor(a)))
  if (ground && ground.rooms.some(INDOOR) && !hasEntry) add(ground, 'error', 'There is no way into the house. Add a front door: add_door with room + side on an outside wall.')

  p.floors.forEach((floor, level) => {
    const walls = computeWalls(floor)
    for (const r of floor.rooms) if (INDOOR(r) && !reached.has(r)) add(floor, 'error', `${r.name} can't be reached: it has no door or opening to a room you can get to${level > 0 ? ' (upper floors are reached by stairs)' : ''}.`)

    // ── Rooms ──────────────────────────────────────────────────────────────
    for (let i = 0; i < floor.rooms.length; i++)
      for (let j = i + 1; j < floor.rooms.length; j++) {
        const o = overlapArea(floor.rooms[i], floor.rooms[j])
        if (o > 0.1) add(floor, 'error', `${floor.rooms[i].name} and ${floor.rooms[j].name} overlap by ${formatArea(o, u)}. Rooms should meet at a shared wall.`)
      }
    for (const r of floor.rooms) {
      const b = box(r)
      const min = Math.min(b.maxX - b.minX, b.maxY - b.minY)
      const rw = wallsOf(walls, r)
      if (r.kind === 'bedroom') {
        const windowed = rw.some((w) => w.exterior && floor.openings.some((o) => o.type === 'window' && isOnWall(o, w)))
        if (!windowed) add(floor, 'warning', `${r.name} has no window. Bedrooms need one to escape through in a fire; add_window on an outside wall.`)
        if (area(r.points) < 6.5 || min < 7 * 12 * IN) add(floor, 'warning', `${r.name} is small for a bedroom (${formatArea(area(r.points), u)}, ${L(min)} across). Aim for at least 70 sq ft (6.5 m²) and 7' (2.1 m) across.`)
      }
      if (r.kind === 'bath' && !rw.some((w) => floor.openings.some((o) => o.type === 'door' && isOnWall(o, w))))
        add(floor, 'warning', `${r.name} has no door, only open walls or none. Bathrooms need a door for privacy.`)
      if (r.kind === 'hall' && min < 36 * IN) add(floor, 'warning', `${r.name} is ${L(min)} wide; halls need at least 3' (0.9 m).`)
      if (!['closet', 'bath', 'hall', 'laundry', 'outdoor'].includes(r.kind) && min < 6 * 12 * IN) add(floor, 'warning', `${r.name} is only ${L(min)} across; that's narrow for a ${r.kind === 'other' ? 'room' : r.kind}.`)
    }

    // ── Upper floors need something under them ─────────────────────────────
    const below = p.floors[level - 1]
    if (below)
      for (const r of floor.rooms) {
        const b = box(r)
        const corners = [
          [b.minX + 0.2, b.minY + 0.2],
          [b.maxX - 0.2, b.minY + 0.2],
          [b.minX + 0.2, b.maxY - 0.2],
          [b.maxX - 0.2, b.maxY - 0.2],
        ]
        if (corners.some(([x, y]) => pointInPolygon({ x, y }, r.points) && !roomAt(below, x, y))) add(floor, 'warning', `Part of ${r.name} hangs over nothing on ${below.name}. Keep upper rooms over the floor below, or add a room under them.`)
      }

    // ── Furniture ──────────────────────────────────────────────────────────
    const solid = floor.furniture.filter((f) => !FLAT.has(f.type))
    for (const f of floor.furniture) {
      const r = roomAt(floor, f.x, f.y)
      if (!r) {
        add(floor, 'warning', `${f.name} (${f.id}) isn't inside any room.`)
        continue
      }
      const fp = footprint(f)
      const b = box(r)
      if (fp.minX < b.minX - 0.02 || fp.maxX > b.maxX + 0.02 || fp.minY < b.minY - 0.02 || fp.maxY > b.maxY + 0.02) add(floor, 'warning', `${f.name} (${f.id}) pokes through the wall of ${r.name}.`)
    }
    for (let i = 0; i < solid.length; i++)
      for (let j = i + 1; j < solid.length; j++) {
        const a = footprint(solid[i])
        const b = footprint(solid[j])
        if (rectsIntersect(shrink(a), shrink(b))) add(floor, 'warning', `${solid[i].name} (${solid[i].id}) and ${solid[j].name} (${solid[j].id}) overlap.`)
      }
    for (const w of walls) {
      for (const o of floor.openings.filter((x) => x.type === 'door' && isOnWall(x, w))) {
        for (const room of [w.left, w.right]) {
          if (!room) continue
          const zone = swing(o, w, room)
          const hit = zone && solid.find((f) => rectsIntersect(shrink(footprint(f)), zone))
          if (hit) add(floor, 'warning', `${hit.name} (${hit.id}) is in the way of a door into ${room.name}.`)
        }
      }
    }
  })

  // ── Summary ──────────────────────────────────────────────────────────────
  const inside = p.floors.flatMap((f) => f.rooms.filter(INDOOR))
  const count = (k: Room['kind']) => inside.filter((r) => r.kind === k).length
  const total = inside.reduce((s, r) => s + area(r.points), 0)
  const summary = `${formatArea(total, u)} indoors on ${p.floors.length} floor${p.floors.length > 1 ? 's' : ''} · ${count('bedroom')} bedroom${count('bedroom') === 1 ? '' : 's'} · ${count('bath')} bath${count('bath') === 1 ? '' : 's'} · ${issues.filter((i) => i.severity === 'error').length} errors, ${issues.filter((i) => i.severity === 'warning').length} warnings`
  return { issues, summary }
}

const shrink = (b: Box, m = 0.01): Box => ({ minX: b.minX + m, minY: b.minY + m, maxX: b.maxX - m, maxY: b.maxY - m })

/** The square a door sweeps on one side of its wall, if it swings that way. */
function swing(o: Opening, w: Wall, room: Room): Box | null {
  const side = wallSide(w, room)
  // Unflipped, a door swings toward the wall's left room; flipped, its right.
  const into = o.flip ? w.right : w.left
  if (!side || into !== room) return null
  const r = o.width
  const h = o.width / 2
  switch (side) {
    case 'north':
      return { minX: o.x - h, maxX: o.x + h, minY: o.y, maxY: o.y + r }
    case 'south':
      return { minX: o.x - h, maxX: o.x + h, minY: o.y - r, maxY: o.y }
    case 'west':
      return { minX: o.x, maxX: o.x + r, minY: o.y - h, maxY: o.y + h }
    case 'east':
      return { minX: o.x - r, maxX: o.x, minY: o.y - h, maxY: o.y + h }
  }
}
