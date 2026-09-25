import type { Floor, Furniture, Opening, OpeningType, Room, RoomKind, Units, Vec2 } from '../store/types'
import { catalogItem } from './catalog'
import { clockwise } from './geometry'
import { KIND_DEFAULT_NAME, kindInfo } from './rooms'
import { IN } from './units'
import { SLAB } from './walls'

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)

export const OPENING_LABELS: Record<OpeningType, string> = {
  door: 'Door',
  window: 'Window',
  opening: 'Opening',
  slider: 'Sliding door',
}

export function openingDefaults(type: OpeningType, units: Units) {
  if (units === 'metric') {
    return {
      door: { width: 0.8, height: 2.1, sill: 0 },
      window: { width: 1.2, height: 1.2, sill: 0.9 },
      opening: { width: 1.2, height: 2.1, sill: 0 },
      slider: { width: 1.8, height: 2.1, sill: 0 },
    }[type]
  }
  return {
    door: { width: 32 * IN, height: 80 * IN, sill: 0 },
    window: { width: 48 * IN, height: 48 * IN, sill: 32 * IN },
    opening: { width: 48 * IN, height: 84 * IN, sill: 0 },
    slider: { width: 72 * IN, height: 80 * IN, sill: 0 },
  }[type]
}

export function newOpening(type: OpeningType, units: Units, x: number, y: number, angle: number): Opening {
  return { id: uid(), type, x, y, angle, ...openingDefaults(type, units) }
}

export function newFurniture(type: string, x: number, y: number, rotation = 0, floor?: Floor): Furniture {
  const c = catalogItem(type)
  if (!c) throw new Error(`Unknown furniture type ${type}`)
  return {
    id: uid(),
    type,
    name: c.name,
    x,
    y,
    rotation,
    width: c.width,
    depth: c.depth,
    height: type === 'stairs' && floor ? floor.ceilingHeight + SLAB : c.height,
    color: c.color,
  }
}

export function newRoom(points: Vec2[], kind: RoomKind = 'other', name?: string): Room {
  return { id: uid(), name: name ?? KIND_DEFAULT_NAME[kind], kind, points: clockwise(points), finish: kindInfo(kind).finish }
}

/** Stairs always climb exactly one floor. */
export function furnitureHeight(f: Furniture, floor: Floor) {
  return f.type === 'stairs' ? floor.ceilingHeight + SLAB : f.height
}

export { uid }
