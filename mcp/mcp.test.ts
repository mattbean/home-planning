import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { Project } from '../src/store/types'
import { computeWalls } from '../src/lib/walls'
import { FT } from '../src/lib/units'
import { createServer } from './tools'
import * as m from './model'
import { furnishRoom } from './furnish'
import { checkPlan } from './check'

// Every test works in a throwaway plans folder, never the real one.
const dir = mkdtempSync(join(tmpdir(), 'roomy-mcp-'))
process.env.ROOMY_PLANS_DIR = dir
process.env.ROOMY_NO_LAUNCH = '1'

const empty = (units: Project['units'] = 'imperial'): Project => ({ version: 1, name: 'Test', units, floors: [{ id: 'g', name: 'Ground floor', ceilingHeight: 2.7, rooms: [], openings: [], furniture: [] }] })
const errors = (p: Project) => checkPlan(p).issues.filter((i) => i.severity === 'error').map((i) => i.message)
const warnings = (p: Project) => checkPlan(p).issues.filter((i) => i.severity === 'warning').map((i) => i.message)

describe('rooms', () => {
  it('attaches a room beside another so they share one wall', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', kind: 'living', width: 16, depth: 14 })
    const k = m.addRoom(p, { name: 'Kitchen', kind: 'kitchen', width: 12, depth: 14, next_to: 'Living', side: 'east' })
    expect(m.box(k).minX).toBeCloseTo(16 * FT)
    const shared = computeWalls(p.floors[0]).filter((w) => w.left && w.right)
    expect(shared).toHaveLength(1)
    expect(Math.hypot(shared[0].b.x - shared[0].a.x, shared[0].b.y - shared[0].a.y)).toBeCloseTo(14 * FT)
  })

  it('aligns along the shared wall', () => {
    const p = empty()
    m.addRoom(p, { name: 'A', width: 20, depth: 10 })
    const b = m.addRoom(p, { name: 'B', width: 8, depth: 8, next_to: 'A', side: 'south', align: 'end' })
    expect(m.box(b).maxX).toBeCloseTo(20 * FT)
    expect(m.box(b).minY).toBeCloseTo(10 * FT)
    const c = m.addRoom(p, { name: 'C', width: 4, depth: 6, next_to: 'A', side: 'north', align: 'center' })
    expect((m.box(c).minX + m.box(c).maxX) / 2).toBeCloseTo(10 * FT)
  })

  it('reads lengths as text and in meters', () => {
    const p = empty()
    const r = m.addRoom(p, { name: 'A', width: `12' 6"`, depth: '3 m' })
    expect(m.box(r).maxX).toBeCloseTo(12.5 * FT)
    expect(m.box(r).maxY).toBeCloseTo(3)
    const q = empty('metric')
    expect(m.box(m.addRoom(q, { name: 'B', width: 4, depth: 3.5 })).maxX).toBeCloseTo(4)
  })

  it('explains mistakes in terms Claude can fix', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', width: 16, depth: 14 })
    expect(() => m.addRoom(p, { name: 'living', width: 10, depth: 10, next_to: 'Living', side: 'east' })).toThrow(/already a room called/)
    expect(() => m.addRoom(p, { name: 'Den', width: 10, depth: 10, next_to: 'Garage', side: 'east' })).toThrow(/No room called "Garage".*Rooms: Living/)
    expect(() => m.addRoom(p, { name: 'Den', width: 10, depth: 10 })).toThrow(/Give x and y/)
  })

  it('moves furniture with a room it resizes or moves', () => {
    const p = empty()
    m.addRoom(p, { name: 'Den', kind: 'office', width: 12, depth: 12 })
    const f = m.place(p, { type: 'desk', room: 'Den', at: 'north' })
    const x = f.x
    m.updateRoom(p, { room: 'Den', x: 10 })
    expect(p.floors[0].furniture[0].x).toBeCloseTo(x + 10 * FT)
  })
})

describe('doors and windows', () => {
  const house = () => {
    const p = empty()
    m.addRoom(p, { name: 'Hall', kind: 'hall', width: 4, depth: 20 })
    m.addRoom(p, { name: 'Bedroom', kind: 'bedroom', width: 12, depth: 12, next_to: 'Hall', side: 'east' })
    // 6' deep at the hall's south end, so a 2' gap separates it from the bedroom.
    m.addRoom(p, { name: 'Bath', kind: 'bath', width: 8, depth: 6, next_to: 'Hall', side: 'east', align: 'end' })
    return p
  }

  it('puts a door on the shared wall, swinging into the second room', () => {
    const p = house()
    const o = m.addDoor(p, { between: ['Hall', 'Bedroom'] })
    const w = computeWalls(p.floors[0]).find((x) => (x.left?.name === 'Bedroom' || x.right?.name === 'Bedroom') && (x.left?.name === 'Hall' || x.right?.name === 'Hall'))!
    expect(o.x).toBeCloseTo(4 * FT)
    expect(o.flip ? w.right?.name : w.left?.name).toBe('Bedroom')
  })

  it("refuses a door between rooms that don't touch", () => {
    const p = house()
    expect(() => m.addDoor(p, { between: ['Bedroom', 'Bath'] })).toThrow(/don't share a wall/)
  })

  it('keeps two doors on one wall apart', () => {
    const p = empty()
    m.addRoom(p, { name: 'A', width: 12, depth: 10 })
    m.addRoom(p, { name: 'B', width: 12, depth: 10, next_to: 'A', side: 'east' })
    const d1 = m.addDoor(p, { between: ['A', 'B'] })
    const d2 = m.addDoor(p, { between: ['A', 'B'] })
    expect(Math.abs(d1.y - d2.y)).toBeGreaterThan((d1.width + d2.width) / 2)
  })

  it('spreads windows along an outside wall only', () => {
    const p = house()
    const ws = m.addWindows(p, { room: 'Bedroom', side: 'north', count: 2 })
    expect(ws).toHaveLength(2)
    expect(ws.every((w) => Math.abs(w.y) < 0.01)).toBe(true)
    expect(() => m.addWindows(p, { room: 'Bedroom', side: 'west' })).toThrow(/no outside wall on its west side/)
  })

  it('turns a door wider than 4 feet into an opening, like a garage door', () => {
    const p = empty()
    m.addRoom(p, { name: 'Garage', kind: 'garage', width: 22, depth: 22 })
    expect(m.addDoor(p, { room: 'Garage', side: 'south', width: 16 }).type).toBe('opening')
    // The door into the house, at the back.
    expect(m.addDoor(p, { room: 'Garage', side: 'north', width: 3, at: 0.85 }).type).toBe('door')
    expect(furnishRoom(p, { room: 'Garage' }).filter((f) => f.type === 'car')).toHaveLength(2)
  })

  it('opens up a shared wall', () => {
    const p = empty()
    m.addRoom(p, { name: 'Kitchen', width: 12, depth: 12 })
    m.addRoom(p, { name: 'Dining', width: 12, depth: 12, next_to: 'Kitchen', side: 'east' })
    const [o] = m.openWall(p, { between: ['Kitchen', 'Dining'] })
    expect(o.type).toBe('opening')
    expect(o.width).toBeCloseTo(12 * FT)
  })
})

describe('fixes from review', () => {
  it('puts a door onto a deck in the house wall the deck touches', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', kind: 'living', width: 16, depth: 14 })
    m.addRoom(p, { name: 'Deck', kind: 'outdoor', width: 16, depth: 10, next_to: 'Living', side: 'north' })
    const o = m.addDoor(p, { between: ['Living', 'Deck'], type: 'slider' })
    expect(o.y).toBeCloseTo(0)
    expect(errors(p).some((e) => /no way into the house/.test(e))).toBe(false)
    expect(m.addDoor(p, { between: ['Living', 'Deck'], floor: 1, at: 0.9 }).type).toBe('door')
  })

  it('moves outside doors and windows with a room, and drops doors to rooms it left', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', kind: 'living', width: 16, depth: 14 })
    m.addRoom(p, { name: 'Kitchen', kind: 'kitchen', width: 12, depth: 14, next_to: 'Living', side: 'east' })
    m.addDoor(p, { between: ['Living', 'Kitchen'] })
    const [w] = m.addWindows(p, { room: 'Kitchen', side: 'north' })
    const wx = w.x
    const { removed } = m.updateRoom(p, { room: 'Kitchen', x: 30 })
    expect(removed).toEqual(['the door to Living'])
    expect(p.floors[0].openings.filter((o) => o.type === 'door')).toHaveLength(0)
    m.settle(p)
    const moved = p.floors[0].openings.find((o) => o.type === 'window')!
    expect(moved.x).toBeCloseTo(wx + 14 * FT)
    expect(moved.y).toBeCloseTo(0)
    // Growing the room south carries its south windows along.
    const [s] = m.addWindows(p, { room: 'Kitchen', side: 'south' })
    m.updateRoom(p, { room: 'Kitchen', depth: 18 })
    m.settle(p)
    expect(p.floors[0].openings.find((o) => o.id === s.id)!.y).toBeCloseTo(18 * FT)
  })

  it('refuses rooms that are far too big, which is usually a unit mix-up', () => {
    const q = empty('metric')
    expect(() => m.addRoom(q, { name: 'Oops', width: 4000, depth: 3 })).toThrow(/far bigger than a house.*meters/)
  })

  it('skips wall pieces too short for a window', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', kind: 'living', width: 16, depth: 14 })
    m.addRoom(p, { name: 'Nook', width: 15.5, depth: 6, next_to: 'Living', side: 'north' })
    // Living's north side is now Nook plus a 6" sliver of outside wall.
    expect(() => m.addWindows(p, { room: 'Living', side: 'north' })).toThrow(/long enough for a window/)
  })

  it('refuses to write over a plan that changed since it was read', async () => {
    const store = await import('./store')
    const id = store.createPlan({ ...empty(), name: 'Race' })
    const first = store.readPlan(id)
    await new Promise((r) => setTimeout(r, 5))
    store.writePlan(id, { ...first.project, name: 'The app saved' })
    expect(() => store.writePlan(id, { ...first.project, name: 'Stale' }, first.version)).toThrow(store.Conflict)
    expect(store.readPlan(id).project.name).toBe('The app saved')
    expect(() => store.revertPlan(id, '../../x')).toThrow(/No version/)
  })

  it('takes the lock the app uses, and a stale one', async () => {
    const store = await import('./store')
    const { closeSync, openSync, utimesSync, existsSync } = await import('node:fs')
    const id = store.createPlan({ ...empty(), name: 'Locked' })
    const lock = join(dir, `${id}.lock`)
    closeSync(openSync(lock, 'w'))
    const old = new Date(Date.now() - 11_000)
    utimesSync(lock, old, old)
    store.writePlan(id, { ...empty(), name: 'After a crash' })
    expect(existsSync(lock)).toBe(false)
    // Each write moves the file's time forward, even within one millisecond.
    const a = store.readPlan(id).version!
    store.writePlan(id, { ...empty(), name: 'Again' })
    expect(store.readPlan(id).version!).toBeGreaterThan(a)
  })
})

describe('furniture', () => {
  it('places wall pieces with their back to the wall', () => {
    const p = empty()
    m.addRoom(p, { name: 'Room', width: 12, depth: 12 })
    const s = m.place(p, { type: 'sofa', room: 'Room', at: 'east' })
    expect(s.rotation).toBe(90)
    const fp = m.footprint(s)
    expect(12 * FT - fp.maxX).toBeCloseTo(0.075, 2) // flush with the inside of the outside wall
  })

  it('furnishes a bedroom without blocking its door', () => {
    const p = empty()
    m.addRoom(p, { name: 'Hall', kind: 'hall', width: 4, depth: 13 })
    m.addRoom(p, { name: 'Bedroom', kind: 'bedroom', width: 12, depth: 13, next_to: 'Hall', side: 'east' })
    // Near a corner, as the design guide says, which leaves the wall free for a dresser.
    m.addDoor(p, { between: ['Hall', 'Bedroom'], at: 0.15 })
    m.addWindows(p, { room: 'Bedroom', side: 'east' })
    const items = furnishRoom(p, { room: 'Bedroom' })
    expect(items.map((f) => f.type)).toEqual(expect.arrayContaining(['bed-queen', 'nightstand', 'dresser']))
    expect(warnings(p).filter((w) => /overlap|way of a door|pokes/.test(w))).toEqual([])
  })

  it('furnishes kitchens, living rooms, dining rooms and baths cleanly', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', kind: 'living', width: 16, depth: 16 })
    m.addRoom(p, { name: 'Kitchen', kind: 'kitchen', width: 13, depth: 14, next_to: 'Living', side: 'east' })
    m.addRoom(p, { name: 'Dining', kind: 'dining', width: 12, depth: 14, next_to: 'Kitchen', side: 'east' })
    m.addRoom(p, { name: 'Bath', kind: 'bath', width: 8, depth: 9, next_to: 'Living', side: 'south' })
    m.addDoor(p, { between: ['Living', 'Bath'] })
    m.addDoor(p, { room: 'Living', side: 'west' })
    m.openWall(p, { between: ['Living', 'Kitchen'] })
    m.openWall(p, { between: ['Kitchen', 'Dining'] })
    for (const r of ['Living', 'Kitchen', 'Dining', 'Bath']) expect(furnishRoom(p, { room: r }).length, r).toBeGreaterThan(2)
    expect(warnings(p).filter((w) => /overlap|way of a door|pokes/.test(w))).toEqual([])
  })
})

describe('furnish never doubles up', () => {
  it('puts one of each fixture in a room, even when a run wraps a corner', () => {
    const p = empty()
    // A small kitchen: the run can't fit on one wall.
    m.addRoom(p, { name: 'Kitchen', kind: 'kitchen', width: 9, depth: 10 })
    m.addRoom(p, { name: 'Bath', kind: 'bath', width: 8, depth: 9, next_to: 'Kitchen', side: 'east' })
    m.addRoom(p, { name: 'Office', kind: 'office', width: 10, depth: 10, next_to: 'Bath', side: 'east' })
    m.addDoor(p, { room: 'Kitchen', side: 'west' })
    for (const r of ['Kitchen', 'Bath', 'Office']) furnishRoom(p, { room: r })
    const count = (t: string) => p.floors[0].furniture.filter((f) => f.type === t).length
    for (const t of ['fridge', 'range', 'sink', 'dishwasher', 'toilet', 'desk']) expect(count(t), t).toBeLessThanOrEqual(1)
    expect(count('vanity') + count('vanity-double')).toBe(1)
    expect(count('fridge') + count('range') + count('sink')).toBe(3)
  })
})

describe('check_plan', () => {
  it('finds unreachable rooms, a missing front door and overlaps', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', kind: 'living', width: 16, depth: 14 })
    m.addRoom(p, { name: 'Bedroom', kind: 'bedroom', width: 12, depth: 12, next_to: 'Living', side: 'east' })
    m.addRoom(p, { name: 'Oops', width: 10, depth: 10, x: 5, y: 5 })
    const e = errors(p)
    expect(e.some((x) => /no way into the house/.test(x))).toBe(true)
    expect(e.some((x) => /Bedroom can't be reached/.test(x))).toBe(true)
    expect(e.some((x) => /Living and Oops overlap/.test(x))).toBe(true)
    expect(warnings(p).some((x) => /Bedroom has no window/.test(x))).toBe(true)
  })

  it('passes a small complete house', () => {
    const p = empty()
    m.addRoom(p, { name: 'Living', kind: 'living', width: 16, depth: 14 })
    m.addRoom(p, { name: 'Bedroom', kind: 'bedroom', width: 12, depth: 14, next_to: 'Living', side: 'east' })
    m.addDoor(p, { room: 'Living', side: 'south' })
    m.addDoor(p, { between: ['Living', 'Bedroom'] })
    m.addWindows(p, { room: 'Bedroom', side: 'east' })
    expect(errors(p)).toEqual([])
    expect(warnings(p)).toEqual([])
  })

  it('reaches upper floors by stairs and flags stairs to nowhere', () => {
    const p = empty()
    m.addRoom(p, { name: 'Hall', kind: 'hall', width: 6, depth: 14 })
    m.addDoor(p, { room: 'Hall', side: 'south' })
    m.place(p, { type: 'stairs', room: 'Hall', at: 'west' })
    expect(warnings(p).some((w) => /lead nowhere/.test(w))).toBe(true)
    m.addFloor(p, { name: 'Upstairs' })
    m.addRoom(p, { name: 'Landing', kind: 'hall', floor: 'Upstairs', width: 6, depth: 14, x: 0, y: 0 })
    m.addRoom(p, { name: 'Loft', kind: 'other', floor: 'Upstairs', width: 12, depth: 14, next_to: 'Landing', side: 'east' })
    expect(errors(p).some((e) => /Loft can't be reached/.test(e))).toBe(true)
    m.addDoor(p, { between: ['Landing', 'Loft'], type: 'opening', floor: 2 })
    expect(errors(p)).toEqual([])
    expect(warnings(p).some((w) => /Loft hangs over nothing/.test(w))).toBe(true)
  })
})

describe('MCP server', () => {
  let client: Client
  beforeAll(async () => {
    const [a, b] = InMemoryTransport.createLinkedPair()
    await createServer('test').connect(a)
    client = new Client({ name: 'test', version: '1' })
    await client.connect(b)
  })
  afterAll(() => client.close())

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string; data?: string }[]; isError?: boolean }
    return { ...res, text: res.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') }
  }

  it('offers the tools, the prompt and the guide, with instructions', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['check_plan', 'create_plan', 'edit_plan', 'get_catalog', 'get_design_guide', 'get_plan', 'list_plans', 'plan_history', 'render_plan', 'revert_plan', 'show_in_roomy'])
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toEqual(['design_home'])
    expect((await client.listResources()).resources[0].uri).toBe('roomy://design-guide')
    expect(client.getInstructions()).toMatch(/next_to/)
  })

  it('builds a small house from nothing, all through the tools', async () => {
    const created = await call('create_plan', { name: 'Tiny House' })
    const id = /\(([0-9a-f]{8})\)/.exec(created.text)![1]
    expect(JSON.parse(readFileSync(join(dir, '.open'), 'utf8')).id).toBe(id)

    const edit = await call('edit_plan', {
      plan: 'Tiny House',
      render: true,
      changes: [
        { op: 'add_room', name: 'Living', kind: 'living', width: 14, depth: 14 },
        { op: 'add_room', name: 'Kitchen', kind: 'kitchen', width: 10, depth: 14, next_to: 'Living', side: 'east' },
        { op: 'add_room', name: 'Bedroom', kind: 'bedroom', width: 12, depth: 11, next_to: 'Living', side: 'south' },
        { op: 'add_room', name: 'Bath', kind: 'bath', width: 8, depth: 11, next_to: 'Bedroom', side: 'east' },
        { op: 'open_wall', between: ['Living', 'Kitchen'] },
        { op: 'add_door', room: 'Living', side: 'west' },
        { op: 'add_door', between: ['Living', 'Bedroom'] },
        { op: 'add_door', between: ['Bedroom', 'Bath'] },
        { op: 'add_window', room: 'Living', side: 'north', count: 2 },
        { op: 'add_window', room: 'Bedroom', side: 'south' },
        { op: 'furnish', room: 'all' },
      ],
    })
    expect(edit.isError).toBeFalsy()
    expect(edit.text).toMatch(/Saved "Tiny House"/)
    expect(edit.text).toMatch(/0 errors/)
    const image = edit.content.find((c) => c.type === 'image')!
    expect(Buffer.from(image.data!, 'base64').subarray(1, 4).toString()).toBe('PNG')

    const plan = JSON.parse((await call('get_plan', { plan: id })).text)
    const bedroom = plan.floors[0].rooms.find((r: { name: string }) => r.name === 'Bedroom')
    expect(bedroom).toMatchObject({ x: 0, y: 14, width: 12, depth: 11 })
    expect(bedroom.sides.north).toEqual(['Living'])
    expect(bedroom.furniture).toEqual(expect.arrayContaining(['Queen bed']))
  })

  it('saves nothing when one change in a batch fails', async () => {
    const before = readdirSync(dir).length
    const { id } = { id: /\(([0-9a-f]{8})\)/.exec((await call('create_plan', { name: 'Batch' })).text)![1] }
    const res = await call('edit_plan', { plan: id, changes: [{ op: 'add_room', name: 'A', width: 10, depth: 10 }, { op: 'add_door', between: ['A', 'Nowhere'] }] })
    expect(res.isError).toBe(true)
    expect(res.text).toMatch(/Change 2 \(add_door\) failed: No room called "Nowhere".*Nothing was saved/s)
    expect(JSON.parse((await call('get_plan', { plan: id })).text).floors[0].rooms).toEqual([])
    expect(readdirSync(dir).length).toBe(before + 1)
  })

  it('keeps every version, and reverts', async () => {
    await call('edit_plan', { plan: 'Tiny House', changes: [{ op: 'delete_room', room: 'Bath' }] })
    const history = (await call('plan_history', { plan: 'Tiny House' })).text
    const versions = [...history.matchAll(/^(\d+):/gm)].map((x) => x[1])
    expect(versions.length).toBeGreaterThanOrEqual(2)
    // The newest saved version is the one before the Bath was deleted.
    const res = await call('revert_plan', { plan: 'Tiny House', version: versions[0] })
    expect(res.text).toMatch(/Bath \[bath\]/)
  })

  it('lists the catalog with sizes', async () => {
    const res = await call('get_catalog', { category: 'bedroom' })
    expect(res.text).toMatch(/bed-queen: Queen bed, 64" × 86"/)
  })
})
