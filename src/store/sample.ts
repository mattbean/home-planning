import type { Floor, Furniture, Opening, OpeningType, Project, Room, RoomKind, Vec2 } from './types'
import { catalogItem } from '../lib/catalog'
import { rectPoints } from '../lib/geometry'
import { kindInfo } from '../lib/rooms'
import { FT, IN } from '../lib/units'
import { uid } from '../lib/factory'

const f = (n: number) => n * FT
/** Half an exterior wall, in feet, so items sit flush against walls. */
const HALF_WALL = 0.075 / FT

function room(name: string, kind: RoomKind, x0: number, y0: number, x1: number, y1: number, extra: Partial<Room> = {}): Room {
  return { id: uid(), name, kind, points: rectPoints(f(x0), f(y0), f(x1), f(y1)), finish: kindInfo(kind).finish, ...extra }
}

function poly(name: string, kind: RoomKind, pts: [number, number][], extra: Partial<Room> = {}): Room {
  return { id: uid(), name, kind, points: pts.map(([x, y]): Vec2 => ({ x: f(x), y: f(y) })), finish: kindInfo(kind).finish, ...extra }
}

const OPENING_DEFAULTS: Record<OpeningType, { width: number; height: number; sill: number }> = {
  door: { width: 32 * IN, height: 80 * IN, sill: 0 },
  window: { width: 48 * IN, height: 54 * IN, sill: 30 * IN },
  opening: { width: 48 * IN, height: 84 * IN, sill: 0 },
  slider: { width: 72 * IN, height: 80 * IN, sill: 0 },
}

function open(type: OpeningType, x: number, y: number, angle: 0 | 90, widthIn?: number, extra: Partial<Opening> = {}): Opening {
  const d = OPENING_DEFAULTS[type]
  return { id: uid(), type, x: f(x), y: f(y), angle, ...d, ...(widthIn ? { width: widthIn * IN } : {}), ...extra }
}

function item(type: string, x: number, y: number, rotation = 0, extra: Partial<Furniture> = {}): Furniture {
  const c = catalogItem(type)!
  return {
    id: uid(),
    type,
    name: c.name,
    x: f(x),
    y: f(y),
    rotation,
    width: c.width,
    depth: c.depth,
    height: c.height,
    color: c.color,
    ...extra,
  }
}

type Side = 'top' | 'bottom' | 'left' | 'right'

/** Places an item with its back flush against a wall line (in feet). */
function against(type: string, side: Side, line: number, along: number, extra: Partial<Furniture> = {}): Furniture {
  const c = catalogItem(type)!
  const depth = (extra.depth ?? c.depth) / FT
  const off = HALF_WALL + depth / 2
  switch (side) {
    case 'top':
      return item(type, along, line + off, 0, extra)
    case 'bottom':
      return item(type, along, line - off, 180, extra)
    case 'left':
      return item(type, line + off, along, -90, extra)
    case 'right':
      return item(type, line - off, along, 90, extra)
  }
}

export function sampleProject(): Project {
  const ground: Floor = {
    id: uid(),
    name: 'Ground floor',
    ceilingHeight: f(9),
    rooms: [
      room('Living Room', 'living', 0, 0, 18, 18, { ceilingHeight: f(16), wallColor: '#F7F5F0' }),
      room('Kitchen', 'kitchen', 18, 0, 32, 14),
      room('Dining Room', 'dining', 32, 0, 44, 14, { wallColor: '#E8E2D6' }),
      room('Entry', 'hall', 18, 14, 26, 30),
      room('Powder Room', 'bath', 26, 14, 32, 20, { wallColor: '#DCE3D5' }),
      room('Laundry', 'laundry', 26, 20, 32, 30),
      room('Office', 'office', 0, 18, 18, 30, { wallColor: '#DCE3D5' }),
      room('Den', 'living', 32, 14, 44, 30, { finish: 'walnut' }),
      room('Deck', 'outdoor', 0, -12, 26, 0),
    ],
    openings: [
      open('door', 23.5, 30, 0, 36),
      open('opening', 18, 16, 90, 36),
      open('opening', 18, 7, 90, 72),
      open('opening', 32, 7, 90, 72),
      open('opening', 22, 14, 0, 36),
      open('opening', 38, 14, 0, 60),
      open('door', 26, 17, 90, 30),
      open('door', 26, 22.5, 90, 32),
      open('door', 13, 18, 0, 32, { flip: true }),
      open('slider', 9, 0, 0, 72),
      open('window', 0, 3.5, 90, 36),
      open('window', 0, 14.5, 90, 36),
      open('window', 24.8, 0, 0, 36, { sill: 42 * IN, height: 42 * IN }),
      open('window', 36, 0, 0, 48),
      open('window', 44, 7, 90, 48),
      open('window', 0, 24, 90, 48),
      open('window', 9, 30, 0, 60),
      open('window', 44, 22, 90, 60),
      open('window', 38, 30, 0, 48),
      open('window', 29, 30, 0, 30, { sill: 44 * IN, height: 36 * IN }),
    ],
    furniture: [
      // Living
      item('rug-large', 7.5, 9, 90, { color: '#D9CFBF' }),
      against('fireplace', 'left', 0, 9),
      item('sofa', 11.6, 9, 90, { color: '#8C9CA8' }),
      item('coffee-table', 7.4, 9, 90),
      item('armchair', 6.5, 3.8, 0, { color: '#C4826A' }),
      item('armchair', 6.5, 14.2, 180, { color: '#C4826A' }),
      item('plant', 1.3, 1.3),
      item('floor-lamp', 16.6, 16.6),
      against('bookshelf', 'bottom', 18, 5),
      // Kitchen
      against('fridge', 'top', 0, 19.85),
      against('dishwasher', 'top', 0, 22.35),
      against('sink', 'top', 0, 24.85),
      against('counter', 'top', 0, 27.85, { width: 36 * IN }),
      against('range', 'top', 0, 30.6),
      item('island', 25, 8.2),
      item('stool', 23.2, 10.7, 180),
      item('stool', 25, 10.7, 180),
      item('stool', 26.8, 10.7, 180),
      // Dining
      item('dining-6', 38, 7, 90),
      item('chair', 35.7, 5, -90),
      item('chair', 35.7, 7, -90),
      item('chair', 35.7, 9, -90),
      item('chair', 40.3, 5, 90),
      item('chair', 40.3, 7, 90),
      item('chair', 40.3, 9, 90),
      item('chair', 38, 2.4, 0),
      item('chair', 38, 11.6, 180),
      item('plant', 42.8, 12.8),
      // Entry
      item('stairs', 18 + HALF_WALL + 1.5, 23.6, 0, { color: '#C9A67E' }),
      item('plant', 25.1, 15.2, 0, { width: 16 * IN, depth: 16 * IN, height: 34 * IN }),
      // Powder
      against('vanity', 'top', 14, 29.8),
      against('toilet', 'bottom', 20, 30.2),
      // Laundry
      against('washer', 'right', 32, 26.4),
      against('dryer', 'right', 32, 28.8),
      // Office
      against('desk', 'left', 0, 24.4),
      item('office-chair', 3.9, 24.4, 90),
      against('bookshelf-tall', 'right', 18, 21.6),
      against('bookshelf-tall', 'right', 18, 24.4),
      against('loveseat', 'bottom', 30, 11, { color: '#5F7C70' }),
      item('rug', 11, 25.2, 0, { color: '#E4DACB' }),
      item('plant', 16.8, 28.8),
      // Den
      item('rug-large', 38, 22, 90, { color: '#C9C2B6' }),
      against('tv', 'left', 32, 22),
      against('sectional', 'right', 44, 22.6, { color: '#D8D0C3' }),
      item('coffee-table', 38.6, 21.4, 90, { color: '#6E5442' }),
      item('floor-lamp', 42.8, 15.2),
      // Deck
      item('patio-table', 20, -6),
      item('chair', 20, -8.3, 0, { color: '#3B3632' }),
      item('chair', 20, -3.7, 180, { color: '#3B3632' }),
      item('chair', 17.7, -6, -90, { color: '#3B3632' }),
      item('chair', 22.3, -6, 90, { color: '#3B3632' }),
      item('lounger', 4, -6.5, 180),
      item('lounger', 7, -6.5, 180),
      item('plant', 12, -1.5),
    ],
  }

  const upper: Floor = {
    id: uid(),
    name: 'Upstairs',
    ceilingHeight: f(9),
    rooms: [
      room('Bedroom', 'bedroom', 18, 0, 30, 16, { wallColor: '#EBD9CE' }),
      room('Primary Bedroom', 'bedroom', 30, 0, 44, 16, { ceilingHeight: f(10), wallColor: '#E8E2D6', finish: 'walnut' }),
      poly('Hall', 'hall', [
        [18, 16],
        [38, 16],
        [38, 20],
        [24, 20],
        [24, 30],
        [18, 30],
      ]),
      room('Bathroom', 'bath', 24, 20, 30, 30),
      room('Nursery', 'bedroom', 30, 20, 38, 30, { wallColor: '#D7E1EA', finish: 'carpet' }),
      room('Primary Bath', 'bath', 38, 16, 44, 30, { finish: 'stone' }),
    ],
    openings: [
      open('door', 27, 16, 0, 32),
      open('door', 33, 16, 0, 32),
      open('door', 41, 16, 0, 30, { flip: true }),
      open('door', 27, 20, 0, 30, { flip: true }),
      open('door', 34, 20, 0, 32, { flip: true }),
      open('window', 24, 0, 0, 48),
      open('window', 32, 0, 0, 36),
      open('window', 42, 0, 0, 36),
      open('window', 44, 8, 90, 60),
      open('window', 44, 27, 90, 30, { sill: 48 * IN, height: 30 * IN }),
      open('window', 32, 30, 0, 36),
      open('window', 27, 30, 0, 30, { sill: 48 * IN, height: 30 * IN }),
      open('window', 21, 30, 0, 36),
    ],
    furniture: [
      // Bedroom
      against('bed-queen', 'right', 30, 8, { color: '#D8CDBE' }),
      against('nightstand', 'right', 30, 3.6),
      against('nightstand', 'right', 30, 12.4),
      against('dresser', 'left', 18, 12, { color: '#F4F1EA' }),
      item('rug', 24.6, 8, 90, { color: '#E8DCCD' }),
      item('plant', 19.3, 1.4),
      // Primary
      item('rug-large', 37, 5.6, 0, { color: '#CDC5B8' }),
      against('bed-king', 'top', 0, 37, { color: '#B8C4CE' }),
      against('nightstand', 'top', 0, 32.4),
      against('nightstand', 'top', 0, 41.6),
      item('bench', 37, 8.9, 0, { color: '#8C9CA8' }),
      against('dresser', 'left', 30, 10, { color: '#A67D58' }),
      item('armchair', 41.6, 13, 135, { color: '#D8D0C3' }),
      item('floor-lamp', 43, 14.8),
      // Primary bath
      against('bathtub', 'bottom', 30, 41),
      against('vanity-double', 'left', 38, 22),
      against('toilet', 'right', 44, 20.2),
      against('shower', 'right', 44, 24.8, { width: 42 * IN, depth: 42 * IN }),
      // Bathroom
      against('bathtub', 'bottom', 30, 27),
      against('toilet', 'right', 30, 24.6),
      against('vanity', 'left', 24, 24),
      // Nursery
      item('rug', 33, 25, 0, { color: '#DCE3D5', width: 48 * IN, depth: 36 * IN }),
      against('bed-twin', 'bottom', 30, 35.9, { color: '#E4C9B5' }),
      against('dresser', 'left', 30, 25, { width: 40 * IN, color: '#F4F1EA' }),
      against('bookshelf', 'left', 30, 21.7),
      // Hall
      item('plant', 36.8, 18.1, 0, { width: 16 * IN, depth: 16 * IN, height: 30 * IN }),
    ],
  }

  return { version: 1, name: 'Maple House', units: 'imperial', floors: [ground, upper] }
}
