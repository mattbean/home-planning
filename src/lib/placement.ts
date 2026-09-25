import type { Floor, Furniture, Opening, Room, Units, Vec2 } from '../store/types'
import type { Placement } from '../store/store'
import { commitFloor, useStore } from '../store/store'
import { catalogItem } from './catalog'
import { add, dist, lerp, rectPoints, snapTo } from './geometry'
import { newFurniture, newOpening, newRoom } from './factory'
import { snapToWalls } from './furnitureSnap'
import { presetSize, ROOM_PRESETS } from './rooms'
import { snapDelta } from './snap'
import { gridStep, IN } from './units'
import { nearestWall, wallAngle, type Wall } from './walls'

export type Preview =
  | { kind: 'furniture'; item: Furniture }
  | { kind: 'room'; points: Vec2[]; name: string; roomKind: Room['kind'] }
  | { kind: 'opening'; opening: Opening; valid: boolean }
  | null

export interface PlacementContext {
  floor: Floor
  below: Floor | null
  walls: Wall[]
  units: Units
  /** Pixels per meter, so snapping feels the same at any zoom. */
  zoom: number
  alt: boolean
}

export const fineStep = (units: Units) => (units === 'imperial' ? IN : 0.01)

export function placeOnWall(o: Opening, w: Wall, t: number, units: Units) {
  const L = dist(w.a, w.b)
  const width = Math.min(o.width, Math.max(0.3, L - 0.1))
  o.width = width
  const s = Math.max(width / 2, Math.min(L - width / 2, snapTo(t * L, fineStep(units))))
  const pt = lerp(w.a, w.b, s / L)
  o.x = pt.x
  o.y = pt.y
  o.angle = wallAngle(w)
}

export function computePlacement(payload: Placement, p: Vec2, ctx: PlacementContext): Preview {
  const { floor, walls, units, zoom, alt } = ctx
  if (payload.kind === 'furniture') {
    const item = newFurniture(payload.type, p.x, p.y, 0, floor)
    if (!alt && catalogItem(payload.type)?.wall) {
      const s = snapToWalls(p, item.width, item.depth, 0, walls, Math.max(0.35, 18 / zoom), true)
      Object.assign(item, { x: s.x, y: s.y, rotation: s.rotation })
    } else {
      item.x = snapTo(p.x, fineStep(units))
      item.y = snapTo(p.y, fineStep(units))
    }
    return { kind: 'furniture', item }
  }
  if (payload.kind === 'room') {
    const preset = ROOM_PRESETS[payload.preset]
    const [w, d] = presetSize(preset, units)
    const pts = rectPoints(p.x - w / 2, p.y - d / 2, p.x + w / 2, p.y + d / 2)
    const targets: Vec2[] = alt ? [] : [...floor.rooms.flatMap((r) => r.points), ...(ctx.below?.rooms.flatMap((r) => r.points) ?? [])]
    const sn = snapDelta(pts, { x: 0, y: 0 }, pts[0], { targets, threshold: Math.max(9 / zoom, 0.35), grid: alt ? 0 : gridStep(units) })
    return { kind: 'room', points: pts.map((q) => add(q, sn.delta)), name: preset.name, roomKind: preset.kind }
  }
  const o = newOpening(payload.type, units, p.x, p.y, 0)
  const hit = nearestWall(p, walls, Math.max(0.6, 30 / zoom))
  if (!hit) return { kind: 'opening', opening: o, valid: false }
  placeOnWall(o, hit.wall, hit.t, units)
  return { kind: 'opening', opening: o, valid: true }
}

/** Adds the previewed item to the active floor and selects it. */
export function commitPlacement(pv: Preview): boolean {
  const st = useStore.getState()
  if (!pv) return false
  if (pv.kind === 'furniture') {
    commitFloor((f) => void f.furniture.push(pv.item))
    st.select({ kind: 'furniture', id: pv.item.id })
  } else if (pv.kind === 'room') {
    const room = newRoom(pv.points, pv.roomKind, pv.name)
    commitFloor((f) => void f.rooms.push(room))
    st.select({ kind: 'room', id: room.id })
  } else {
    if (!pv.valid) {
      st.toastMsg(pv.opening.type === 'window' ? 'Windows go on walls — drop it onto one' : 'Doors go on walls — drop it onto one')
      return false
    }
    commitFloor((f) => void f.openings.push(pv.opening))
    st.select({ kind: 'opening', id: pv.opening.id })
  }
  return true
}
