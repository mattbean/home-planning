/**
 * A plan as Claude reads it: rooms with their position and size in the plan's
 * units, what's on each side of them, and every door, window and item by id.
 */
import type { Floor, Project, Room } from '../src/store/types'
import { computeWalls, isOnWall, type Wall } from '../src/lib/walls'
import { area, isAxisRect, pointInPolygon } from '../src/lib/geometry'
import { formatArea, formatLength } from '../src/lib/units'
import { box, SIDES, toUnits, unitName, wallSide, wallsOf } from './model'

function other(w: Wall, r: Room) {
  const o = w.left === r ? w.right : w.left
  return o ? o.name : 'outside'
}

function describeRoom(floor: Floor, walls: Wall[], r: Room, units: Project['units']) {
  const b = box(r)
  const n = (m: number) => toUnits(m, units)
  const rw = wallsOf(walls, r)
  const neighbors: Record<string, string[]> = {}
  const windows: Record<string, number> = {}
  for (const s of SIDES) {
    const onSide = rw.filter((w) => wallSide(w, r) === s)
    if (onSide.length) neighbors[s] = [...new Set(onSide.map((w) => other(w, r)))]
    const count = onSide.reduce((k, w) => k + floor.openings.filter((o) => o.type === 'window' && isOnWall(o, w)).length, 0)
    if (count) windows[s] = count
  }
  const ways = rw.flatMap((w) => floor.openings.filter((o) => o.type !== 'window' && isOnWall(o, w)).map((o) => `${o.type} to ${other(w, r)} (${wallSide(w, r)})`))
  const furniture = floor.furniture.filter((f) => pointInPolygon({ x: f.x, y: f.y }, r.points)).map((f) => f.name)
  const rect = isAxisRect(r.points)
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    ...(rect ? { x: n(b.minX), y: n(b.minY), width: n(b.maxX - b.minX), depth: n(b.maxY - b.minY) } : { corners: r.points.map((p) => [n(p.x), n(p.y)]) }),
    area: formatArea(area(r.points), units),
    ...(r.ceilingHeight != null ? { ceiling: formatLength(r.ceilingHeight, units) } : {}),
    sides: neighbors,
    ...(ways.length ? { doors: ways } : {}),
    ...(Object.keys(windows).length ? { windows } : {}),
    ...(furniture.length ? { furniture } : {}),
  }
}

export function describePlan(p: Project, id: string) {
  const u = p.units
  const n = (m: number) => toUnits(m, u)
  const indoor = p.floors.flatMap((f) => f.rooms).filter((r) => r.kind !== 'outdoor')
  return {
    id,
    name: p.name,
    units: unitName(u),
    coordinates: 'x grows east, y grows south (north is up). Room x/y is its northwest corner.',
    indoor_area: formatArea(
      indoor.reduce((s, r) => s + area(r.points), 0),
      u,
    ),
    floors: p.floors.map((floor, i) => {
      const walls = computeWalls(floor)
      const roomOf = (x: number, y: number) => floor.rooms.find((r) => pointInPolygon({ x, y }, r.points))
      return {
        level: i + 1,
        name: floor.name,
        ceiling: formatLength(floor.ceilingHeight, u),
        area: formatArea(
          floor.rooms.filter((r) => r.kind !== 'outdoor').reduce((s, r) => s + area(r.points), 0),
          u,
        ),
        rooms: floor.rooms.map((r) => describeRoom(floor, walls, r, u)),
        openings: floor.openings.map((o) => {
          const w = walls.find((x) => isOnWall(o, x))
          return { id: o.id, type: o.type, width: formatLength(o.width, u), between: w ? [w.left?.name ?? 'outside', w.right?.name ?? 'outside'] : ['(not on a wall)'] }
        }),
        furniture: floor.furniture.map((f) => {
          const r = roomOf(f.x, f.y)
          const b = r ? box(r) : { minX: 0, minY: 0 }
          return { id: f.id, type: f.type, name: f.name, room: r?.name ?? '(none)', x: n(f.x - b.minX), y: n(f.y - b.minY), rotation: f.rotation }
        }),
      }
    }),
  }
}

/** One line per room, for edit results. */
export function roomLines(p: Project) {
  return p.floors
    .map((floor) => {
      const rooms = floor.rooms.map((r) => {
        const b = box(r)
        const size = isAxisRect(r.points) ? `${formatLength(b.maxX - b.minX, p.units)} × ${formatLength(b.maxY - b.minY, p.units)} at (${toUnits(b.minX, p.units)}, ${toUnits(b.minY, p.units)})` : formatArea(area(r.points), p.units)
        return `  ${r.name} [${r.kind}]: ${size}`
      })
      return `${floor.name}:\n${rooms.join('\n') || '  (no rooms yet)'}`
    })
    .join('\n')
}
