import { describe, expect, it } from 'vitest'
import { formatArea, formatLength, parseLength, FT, IN } from './units'
import { area, isAxisRect, labelPoint, pointInPolygon, rectPoints } from './geometry'
import { computeWalls, openingsOnWall, wallPieces } from './walls'
import { beginEdgeDrag, applyEdgeDrag, deleteRoom, linkedEdges, reconcileOpenings, setEdgeLength, setRectSize } from './ops'
import { validate } from './storage'
import { dist } from './geometry'
import { snapDelta, snapPoint } from './snap'
import { CATALOG, partsFor, stairSteps } from './catalog'
import type { Floor, Room } from '../store/types'
import { sampleProject } from '../store/sample'

const room = (id: string, x0: number, y0: number, x1: number, y1: number, kind: Room['kind'] = 'bedroom'): Room => ({
  id,
  name: id,
  kind,
  points: rectPoints(x0, y0, x1, y1),
})

const floor = (rooms: Room[]): Floor => ({ id: 'f', name: 'F', ceilingHeight: 2.7, rooms, openings: [], furniture: [] })

describe('units', () => {
  it('formats imperial and metric lengths', () => {
    expect(formatLength(12 * FT + 6 * IN, 'imperial')).toBe(`12' 6"`)
    expect(formatLength(12 * FT, 'imperial')).toBe(`12'`)
    expect(formatLength(8 * IN, 'imperial')).toBe(`8"`)
    expect(formatLength(3.8, 'metric')).toBe('3.8 m')
    expect(formatLength(0.85, 'metric')).toBe('85 cm')
  })

  it('parses what people type', () => {
    const near = (a: number | null, b: number) => {
      expect(a).not.toBeNull()
      expect(Math.abs((a as number) - b)).toBeLessThan(1e-9)
    }
    near(parseLength(`12' 6"`, 'imperial'), 12 * FT + 6 * IN)
    near(parseLength(`12'6`, 'imperial'), 12 * FT + 6 * IN)
    near(parseLength('12ft 6in', 'imperial'), 12 * FT + 6 * IN)
    near(parseLength('12 6', 'imperial'), 12 * FT + 6 * IN)
    near(parseLength('12.5', 'imperial'), 12.5 * FT)
    near(parseLength('30"', 'imperial'), 30 * IN)
    near(parseLength('3.8m', 'imperial'), 3.8)
    near(parseLength('380 cm', 'metric'), 3.8)
    near(parseLength('3.8', 'metric'), 3.8)
    near(parseLength('3,8', 'metric'), 3.8)
    expect(parseLength('abc', 'metric')).toBeNull()
    expect(parseLength('', 'metric')).toBeNull()
  })

  it('formats areas', () => {
    expect(formatArea(12 * FT * 12 * FT, 'imperial')).toBe('144 sq ft')
    expect(formatArea(14.04, 'metric')).toBe('14 m²')
  })
})

describe('geometry', () => {
  it('computes area and containment', () => {
    const r = rectPoints(0, 0, 4, 3)
    expect(area(r)).toBeCloseTo(12)
    expect(pointInPolygon({ x: 1, y: 1 }, r)).toBe(true)
    expect(pointInPolygon({ x: 5, y: 1 }, r)).toBe(false)
    expect(isAxisRect(r)).toBe(true)
  })

  it('puts labels inside L-shaped rooms', () => {
    const L = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 6 },
      { x: 0, y: 6 },
    ]
    expect(pointInPolygon(labelPoint(L), L)).toBe(true)
  })
})

describe('walls', () => {
  it('shares one wall between neighbours and splits partial overlaps', () => {
    const f = floor([room('a', 0, 0, 4, 4), room('b', 4, 1, 7, 3)])
    const walls = computeWalls(f)
    const shared = walls.filter((w) => w.left && w.right)
    expect(shared).toHaveLength(1)
    expect(shared[0].exterior).toBe(false)
    // a: 4 sides, with its right side split into 3; b: 3 exterior sides + shared.
    // Collinear pieces with the same neighbours merge back together.
    const exterior = walls.filter((w) => w.exterior)
    expect(exterior.length).toBe(3 + 2 + 3)
  })

  it('cuts holes for doors and windows', () => {
    const f = floor([room('a', 0, 0, 4, 4)])
    f.openings.push({ id: 'w', type: 'window', x: 2, y: 0, angle: 0, width: 1, height: 1.2, sill: 0.9 })
    const top = computeWalls(f).find((w) => Math.abs(w.a.y) < 1e-6 && Math.abs(w.b.y) < 1e-6)!
    const ops = openingsOnWall(top, f.openings)
    expect(ops).toHaveLength(1)
    const pieces = wallPieces(top, ops)
    // Left solid, below sill, above head, right solid.
    expect(pieces).toHaveLength(4)
  })

  it('gives decks no walls', () => {
    const f = floor([room('deck', 0, 0, 4, 4, 'outdoor')])
    expect(computeWalls(f)).toHaveLength(0)
  })
})

describe('ops', () => {
  it('drags a shared wall for both rooms', () => {
    const f = floor([room('a', 0, 0, 4, 4), room('b', 4, 0, 8, 4)])
    const rightOfA = f.rooms[0].points.findIndex((p, i) => p.x === 4 && f.rooms[0].points[(i + 1) % 4].x === 4)
    expect(linkedEdges(f, 'a', rightOfA)).toHaveLength(2)
    const st = beginEdgeDrag(f, 'a', rightOfA)
    applyEdgeDrag(f, st, { x: 1, y: 0 })
    expect(area(f.rooms[0].points)).toBeCloseTo(20)
    expect(area(f.rooms[1].points)).toBeCloseTo(12)
  })

  it('resizes rectangles and edges by typing', () => {
    const f = floor([room('a', 0, 0, 4, 4)])
    setRectSize(f, 'a', 'x', 5)
    expect(area(f.rooms[0].points)).toBeCloseTo(20)
    setEdgeLength(f, 'a', 0, 6)
    expect(area(f.rooms[0].points)).toBeCloseTo(24)
  })

  it('removes contents and dangling doors with a room', () => {
    const f = floor([room('a', 0, 0, 4, 4), room('b', 4, 0, 8, 4)])
    f.openings.push({ id: 'd', type: 'door', x: 4, y: 2, angle: 90, width: 0.8, height: 2, sill: 0 })
    f.openings.push({ id: 'w', type: 'window', x: 8, y: 2, angle: 90, width: 1, height: 1, sill: 1 })
    f.furniture.push({ id: 'bed', type: 'bed-queen', name: 'Bed', x: 6, y: 2, rotation: 0, width: 1.6, depth: 2.1, height: 1 })
    deleteRoom(f, 'b')
    expect(f.rooms).toHaveLength(1)
    expect(f.furniture).toHaveLength(0)
    // The door stays: it is now on a's exterior wall. The window is gone.
    expect(f.openings.map((o) => o.id)).toEqual(['d'])
  })
})

describe('snap', () => {
  const opts = { targets: [{ x: 4, y: 4 }], threshold: 0.2, grid: 0.5 }
  it('prefers corners over the grid', () => {
    const r = snapPoint({ x: 3.9, y: 1.1 }, opts)
    expect(r.p).toEqual({ x: 4, y: 1 })
    expect(r.guides).toHaveLength(1)
  })
  it('aligns moving shapes', () => {
    const r = snapDelta([{ x: 0, y: 0 }, { x: 2, y: 2 }], { x: 1.9, y: 0.3 }, { x: 0, y: 0 }, opts)
    expect(r.delta.x).toBeCloseTo(2)
    expect(r.delta.y).toBeCloseTo(0.5)
  })
})

describe('catalog', () => {
  it('builds a model for every item', () => {
    for (const c of CATALOG) {
      const parts = partsFor(c.type, c.width, c.depth, c.height, c.color)
      expect(parts.length, c.type).toBeGreaterThan(0)
      for (const p of parts) for (const n of [...p.p, ...p.s]) expect(Number.isFinite(n), c.type).toBe(true)
    }
  })
  it('sizes stairs to comfortable steps', () => {
    const { n, rise } = stairSteps(3.05)
    expect(n).toBeGreaterThan(14)
    expect(rise).toBeLessThan(0.2)
  })
})

describe('sample house', () => {
  it('has every door and window on a wall', () => {
    const p = sampleProject()
    for (const f of p.floors) {
      const walls = computeWalls(f)
      for (const o of f.openings) {
        const on = walls.some((w) => openingsOnWall(w, [o]).length)
        expect(on, `${f.name} ${o.type} at ${(o.x / FT).toFixed(1)},${(o.y / FT).toFixed(1)}`).toBe(true)
      }
    }
  })
})

describe('review regressions', () => {
  it('merges collinear wall pieces regardless of digit count', () => {
    // A deck along part of a long wall used to split it into pieces that
    // pointed different ways and refused to merge.
    const f = floor([room('living', 5, 0, 15, 3), room('deck', 8, -2, 12, 0, 'outdoor')])
    const top = computeWalls(f).filter((w) => Math.abs(w.a.y) < 1e-6 && Math.abs(w.b.y) < 1e-6)
    expect(top).toHaveLength(1)
  })

  it('types an edge length exactly even next to a slanted wall', () => {
    const f = floor([{ id: 'a', name: 'a', kind: 'other', points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 3 }, { x: 0, y: 3 }] }])
    setEdgeLength(f, 'a', 0, 5)
    const [a, b] = [f.rooms[0].points[0], f.rooms[0].points[1]]
    expect(dist(a, b)).toBeCloseTo(5)
    expect(b.y).toBeCloseTo(0)
  })

  it('slides doors back onto a wall that got shorter', () => {
    const f = floor([room('a', 0, 0, 4, 4)])
    f.openings.push({ id: 'd', type: 'door', x: 3.5, y: 4, angle: 0, width: 0.8, height: 2, sill: 0 })
    setRectSize(f, 'a', 'x', 3)
    const d = f.openings[0]
    expect(d.x + d.width / 2).toBeLessThanOrEqual(3 + 1e-6)
    expect(d.y).toBeCloseTo(4)
  })

  it('removes doors whose wall disappeared', () => {
    const f = floor([room('a', 0, 0, 4, 4)])
    f.openings.push({ id: 'd', type: 'door', x: 9, y: 4, angle: 0, width: 0.8, height: 2, sill: 0 })
    reconcileOpenings(f)
    expect(f.openings).toHaveLength(0)
  })

  it('keeps a whole-wall doorway full width', () => {
    const f = floor([room('a', 0, 0, 4, 4), room('b', 4, 0, 8, 4)])
    f.openings.push({ id: 'o', type: 'opening', x: 4, y: 2, angle: 90, width: 4, height: 2.7, sill: 0 })
    reconcileOpenings(f)
    expect(f.openings[0].width).toBeCloseTo(4)
  })

  it('opens damaged files without crashing', () => {
    const p = validate({ floors: [{ ceilingHeight: 2.7, rooms: [{ id: 'a' }, { id: 'b', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }], furniture: [{ type: 'nope' }] }] })
    expect(p).not.toBeNull()
    expect(p!.floors[0].rooms).toHaveLength(1)
    expect(p!.floors[0].furniture).toHaveLength(0)
    expect(() => computeWalls(p!.floors[0])).not.toThrow()
    expect(validate({ floors: [] })).toBeNull()
  })
})
