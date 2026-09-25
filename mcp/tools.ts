import { execFile } from 'node:child_process'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Project, RoomKind } from '../src/store/types'
import { CATALOG, CATEGORIES } from '../src/lib/catalog'
import { ROOM_KINDS } from '../src/lib/rooms'
import { defaultCeiling } from '../src/lib/units'
import { uid } from '../src/lib/factory'
import * as m from './model'
import { furnishAll, furnishRoom } from './furnish'
import { checkPlan, type Issue } from './check'
import { describePlan, roomLines } from './describe'
import { renderFloor } from './render'
import { Conflict, createPlan, listPlans, planHistory, readPlan, requestOpen, revertPlan, writePlan } from './store'
import { GUIDE, INSTRUCTIONS } from './guide'

// ── Input shapes ───────────────────────────────────────────────────────────

const length = z.union([z.number(), z.string()])
const L = (what: string) => length.describe(`${what}, in the plan's units (feet or meters), or text like 12' 6" or 3.5 m`)
const side = z.enum(['north', 'south', 'east', 'west'])
const kinds = ROOM_KINDS.map((k) => k.kind) as [RoomKind, ...RoomKind[]]
const kind = z.enum(kinds).describe('living, kitchen, dining, bedroom, bath, office, hall (also entry, landing), closet, laundry, garage, outdoor (deck, porch, patio) or other')
const floorRef = z.union([z.string(), z.number()]).optional().describe('Floor name, or its level (1 is the ground floor). Defaults to the ground floor.')
const room = z.string().describe('Room name (or id)')

const change = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add_room'),
    name: z.string().describe('Unique on its floor, e.g. "Primary Bedroom"'),
    kind: kind.optional(),
    floor: floorRef,
    width: L('East–west size'),
    depth: L('North–south size'),
    next_to: z.string().optional().describe('An existing room to attach to. Their walls line up exactly.'),
    side: side.optional().describe("Which side of next_to the new room goes on"),
    align: z.enum(['start', 'center', 'end']).optional().describe("How the two rooms line up along the shared wall: start = west edges (for north/south) or north edges (for east/west) match; end = east or south edges match. Default start."),
    offset: L('Extra shift along the shared wall').optional(),
    x: L('Northwest corner, x (instead of next_to)').optional(),
    y: L('Northwest corner, y (instead of next_to)').optional(),
    ceiling: L('Ceiling height if different from the floor, e.g. a vaulted living room').optional(),
  }),
  z.object({
    op: z.literal('add_room_shape'),
    name: z.string(),
    kind: kind.optional(),
    floor: floorRef,
    points: z.array(z.tuple([length, length])).min(3).describe('Corners in order, e.g. an L-shape: [[0,0],[20,0],[20,10],[12,10],[12,18],[0,18]]'),
  }),
  z.object({
    op: z.literal('update_room'),
    room,
    floor: floorRef,
    name: z.string().optional(),
    kind: kind.optional(),
    width: L('New east–west size').optional(),
    depth: L('New north–south size').optional(),
    x: L('New northwest corner x').optional(),
    y: L('New northwest corner y').optional(),
    ceiling: L('Ceiling height; null to use the floor’s').nullable().optional(),
  }),
  z.object({ op: z.literal('delete_room'), room, floor: floorRef }),
  z.object({
    op: z.literal('add_door'),
    between: z.tuple([z.string(), z.string()]).optional().describe('Two rooms that share a wall. The door swings into the second.'),
    room: z.string().optional().describe('For an outside door: the room it opens from'),
    side: side.optional().describe('For an outside door: which side of the room'),
    type: z.enum(['door', 'slider', 'opening']).optional().describe('door (default), slider (sliding glass, good onto decks), or opening (a doorway with no door)'),
    width: L('Width (default 32", 36" for outside doors, 72" for sliders)').optional(),
    at: z.number().min(0).max(1).optional().describe('Where along the wall, 0 = west/north end, 1 = east/south end. Default 0.5.'),
    floor: floorRef,
  }),
  z.object({
    op: z.literal('add_window'),
    room,
    side,
    count: z.number().int().min(1).max(8).optional().describe('Spread evenly along that side. Default 1.'),
    width: L('Window width (default 4\' / 1.2 m)').optional(),
    height: L('Window height').optional(),
    sill: L('Sill height above the floor').optional(),
    floor: floorRef,
  }),
  z.object({ op: z.literal('open_wall'), between: z.tuple([z.string(), z.string()]).describe('Two rooms whose shared wall is removed (open plan)'), floor: floorRef }),
  z.object({ op: z.literal('add_floor'), name: z.string().describe('e.g. "Upstairs". Added above the top floor.'), ceiling: L('Ceiling height').optional() }),
  z.object({ op: z.literal('update_floor'), floor: z.union([z.string(), z.number()]), name: z.string().optional(), ceiling: L('Ceiling height').optional() }),
  z.object({
    op: z.literal('place'),
    type: z.string().describe('Furniture type from get_catalog, e.g. "bed-queen", "sofa", "stairs"'),
    room,
    floor: floorRef,
    at: z.enum(['center', 'north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest']).optional().describe('A wall (back against it, facing into the room), a corner, or the center. Default: north wall for wall pieces, else center.'),
    along: z.number().min(0).max(1).optional().describe('Position along that wall, 0 = west/north end, 1 = east/south end. Default 0.5.'),
    x: L('Center x from the room’s northwest corner (instead of at)').optional(),
    y: L('Center y from the room’s northwest corner (instead of at)').optional(),
    rotation: z.number().optional().describe('Degrees. 0 = back to the north wall, facing south; 90 = back to the east; 180 = back to the south; -90 = back to the west.'),
    width: L('Override the standard width').optional(),
    depth: L('Override the standard depth').optional(),
    name: z.string().optional(),
    color: z.string().optional().describe('Hex color, e.g. #8C9CA8'),
  }),
  z.object({ op: z.literal('furnish'), room: z.string().describe('A room name, or "all" for every empty room on the floor'), floor: floorRef }),
  z.object({
    op: z.literal('update_item'),
    id: z.string().describe('Furniture id from get_plan'),
    x: L('Center x from its room’s northwest corner').optional(),
    y: L('Center y from its room’s northwest corner').optional(),
    rotation: z.number().optional(),
    name: z.string().optional(),
    color: z.string().optional(),
  }),
  z.object({ op: z.literal('delete'), id: z.string().describe('A door, window, opening or furniture id from get_plan') }),
  z.object({ op: z.literal('rename_plan'), name: z.string() }),
  z.object({ op: z.literal('set_units'), units: z.enum(['imperial', 'metric']) }),
])
type Change = z.infer<typeof change>

function apply(p: Project, c: Change): string {
  switch (c.op) {
    case 'add_room': {
      const r = m.addRoom(p, c)
      return `Added ${r.name} (${r.id})`
    }
    case 'add_room_shape': {
      const r = m.addRoomShape(p, c)
      return `Added ${r.name} (${r.id})`
    }
    case 'update_room': {
      const { room, removed } = m.updateRoom(p, c)
      return `Updated ${room.name}${removed.length ? `; removed ${removed.join(', ')}, since they no longer share a wall` : ''}`
    }
    case 'delete_room':
      m.removeRoom(p, c)
      return `Deleted ${c.room}`
    case 'add_door': {
      const o = m.addDoor(p, c)
      return `Added ${o.type === 'opening' ? 'an opening' : o.type === 'slider' ? 'a sliding door' : 'a door'} (${o.id})`
    }
    case 'add_window':
      const n = m.addWindows(p, c).length
      return `Added ${n === 1 ? 'a window' : `${n} windows`} to the ${c.side} of ${c.room}`
    case 'open_wall':
      m.openWall(p, c)
      return `Opened the wall between ${c.between.join(' and ')}`
    case 'add_floor': {
      const f = m.addFloor(p, c)
      return `Added ${f.name} (level ${p.floors.length})`
    }
    case 'update_floor':
      m.updateFloor(p, c)
      return `Updated ${c.name ?? c.floor}`
    case 'place': {
      const f = m.place(p, c)
      return `Placed ${f.name} (${f.id}) in ${c.room}`
    }
    case 'furnish': {
      if (c.room.toLowerCase() === 'all') {
        const done = furnishAll(p, c).filter((r) => r.items.length)
        return done.length ? `Furnished ${done.map((r) => `${r.room} (${r.items.map((f) => f.name).join(', ')})`).join('; ')}` : 'No empty rooms to furnish'
      }
      const items = furnishRoom(p, c)
      return items.length ? `Furnished ${c.room}: ${items.map((f) => `${f.name} (${f.id})`).join(', ')}` : `Nothing to add to ${c.room} (no preset for its kind, or no room left)`
    }
    case 'update_item':
      return `Updated ${m.updateItem(p, c).name}`
    case 'delete':
      m.removeItem(p, c)
      return `Deleted ${c.id}`
    case 'rename_plan':
      p.name = c.name
      return `Renamed the plan to ${c.name}`
    case 'set_units':
      p.units = c.units
      return `Now in ${m.unitName(c.units)}`
  }
}

// ── Results ────────────────────────────────────────────────────────────────

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] })
const fail = (t: string) => ({ content: [{ type: 'text' as const, text: t }], isError: true })
const issueLines = (issues: Issue[]) => issues.map((i) => `- ${i.severity} (${i.floor}): ${i.message}`).join('\n')

async function renders(p: Project, floor?: string | number): Promise<Content[]> {
  const floors = floor != null ? [m.findFloor(p, floor)] : p.floors.filter((f) => f.rooms.length)
  const out: Content[] = []
  for (const f of floors) out.push({ type: 'text', text: `${f.name}:` }, { type: 'image', data: Buffer.from(await renderFloor(p, f)).toString('base64'), mimeType: 'image/png' })
  return out
}

/** Runs a tool body, turning mistakes into messages Claude can act on. */
async function guard<T>(fn: () => Promise<T> | T) {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof m.EditError) return fail(e.message)
    console.error(e)
    return fail(`Something went wrong in Roomy: ${e instanceof Error ? e.message : String(e)}`)
  }
}

// ── Server ─────────────────────────────────────────────────────────────────

export function createServer(version: string) {
  const server = new McpServer({ name: 'roomy', title: 'Roomy', version }, { instructions: INSTRUCTIONS })
  const plan = z.string().describe('Plan id or name')
  const readOnly = { readOnlyHint: true, openWorldHint: false }

  server.registerTool('list_plans', { title: 'List plans', description: 'Every plan in Roomy, newest first.', inputSchema: {}, annotations: readOnly }, () =>
    guard(() => {
      const plans = listPlans()
      return text(plans.length ? plans.map((p) => `${p.name} (${p.id}): ${p.area}, ${p.floors} floor${p.floors > 1 ? 's' : ''}, changed ${new Date(p.updated).toLocaleString()}`).join('\n') : 'No plans yet. Use create_plan.')
    }),
  )

  server.registerTool(
    'get_plan',
    { title: 'Read a plan', description: 'A plan in detail: each room’s position, size, neighbors on every side, doors, windows and furniture, with ids for edit_plan.', inputSchema: { plan }, annotations: readOnly },
    ({ plan: ref }) =>
      guard(() => {
        const { id, project } = readPlan(ref)
        return text(JSON.stringify(describePlan(project, id), null, 1))
      }),
  )

  server.registerTool(
    'create_plan',
    {
      title: 'Create a plan',
      description: 'Starts a new, empty plan (one floor) and opens it in Roomy. Then build it with edit_plan.',
      inputSchema: {
        name: z.string().describe('e.g. "Lakeside Cabin"'),
        units: z.enum(['imperial', 'metric']).optional().describe('imperial (feet, the default) or metric (meters)'),
        floor_name: z.string().optional().describe('Name of the first floor. Default "Ground floor".'),
      },
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    ({ name, units = 'imperial', floor_name }) =>
      guard(() => {
        const project: Project = { version: 1, name, units, floors: [{ id: uid(), name: floor_name ?? 'Ground floor', ceilingHeight: defaultCeiling(units), rooms: [], openings: [], furniture: [] }] }
        const id = createPlan(project)
        requestOpen(id)
        return text(`Created "${name}" (${id}) in ${m.unitName(units)}. It's open in Roomy. Add rooms with edit_plan.`)
      }),
  )

  server.registerTool(
    'edit_plan',
    {
      title: 'Edit a plan',
      description:
        'Applies a list of changes in order: rooms (add_room, add_room_shape, update_room, delete_room), floors (add_floor, update_floor), doors and windows (add_door, add_window, open_wall), furniture (place, furnish, update_item, delete) and plan settings (rename_plan, set_units). All changes succeed together or none are saved. Returns every room, the check_plan results and, with render: true, a picture of each floor. The person sees the result live in Roomy.',
      inputSchema: { plan, changes: z.array(change).min(1), render: z.boolean().optional().describe('Also return a PNG of each floor') },
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    ({ plan: ref, changes, render }) =>
      guard(async () => {
        let target = ref
        let saved: Project | null = null
        let id = ''
        let done: string[] = []
        // If the person saves in Roomy between reading and writing, apply the
        // same changes again on top of their version.
        for (let attempt = 0; !saved; attempt++) {
          const read = readPlan(target)
          id = target = read.id
          const draft = structuredClone(read.project)
          done = []
          for (const [i, c] of changes.entries()) {
            try {
              done.push(apply(draft, c))
            } catch (e) {
              if (e instanceof m.EditError) return fail(`Change ${i + 1} (${c.op}) failed: ${e.message}\nNothing was saved; fix that change and send the list again.`)
              throw e
            }
          }
          m.settle(draft)
          try {
            saved = writePlan(id, draft, read.version)
          } catch (e) {
            if (!(e instanceof Conflict) || attempt >= 4) throw e
          }
        }
        const header = [`Saved "${saved.name}" (${id}).`, done.map((d, i) => `${i + 1}. ${d}`).join('\n')].join('\n\n')
        // The changes are saved; a problem checking or drawing them mustn't
        // look like a failed edit, or Claude would apply them twice.
        try {
          const { issues, summary } = checkPlan(saved)
          const report = [header, roomLines(saved), `Check: ${summary}`, issueLines(issues)].filter(Boolean).join('\n\n')
          return { content: [{ type: 'text' as const, text: report }, ...(render ? await renders(saved) : [])] }
        } catch (e) {
          console.error(e)
          return text(`${header}\n\n(Saved, but couldn't check or draw it: ${e instanceof Error ? e.message : String(e)}. Use check_plan or render_plan.)`)
        }
      }),
  )

  server.registerTool(
    'check_plan',
    { title: 'Check a plan', description: 'Finds problems: overlapping or unreachable rooms, no front door, bedrooms without windows, narrow halls, furniture through walls or blocking doors, stairs to nowhere.', inputSchema: { plan }, annotations: readOnly },
    ({ plan: ref }) =>
      guard(() => {
        const { issues, summary } = checkPlan(readPlan(ref).project)
        return text(`${summary}\n${issues.length ? issueLines(issues) : 'No problems found.'}`)
      }),
  )

  server.registerTool(
    'render_plan',
    { title: 'Look at a plan', description: 'A picture (PNG) of each floor with rooms, walls, doors, windows, furniture and labels. Use it to check the layout by eye.', inputSchema: { plan, floor: floorRef }, annotations: readOnly },
    ({ plan: ref, floor }) =>
      guard(async () => {
        const { project } = readPlan(ref)
        return { content: await renders(project, floor) }
      }),
  )

  server.registerTool(
    'get_catalog',
    {
      title: 'Furniture catalog',
      description: 'Furniture types for place, with standard sizes. Wall pieces go against a wall.',
      inputSchema: { category: z.enum(CATEGORIES.map((c) => c.id) as [string, ...string[]]).optional() },
      annotations: readOnly,
    },
    ({ category }) =>
      guard(() => {
        const items = CATALOG.filter((c) => !category || c.category === category)
        const inches = (x: number) => Math.round(x / 0.0254)
        return text(
          CATEGORIES.filter((c) => items.some((i) => i.category === c.id))
            .map((c) => `${c.label}:\n${items.filter((i) => i.category === c.id).map((i) => `  ${i.type}: ${i.name}, ${inches(i.width)}" × ${inches(i.depth)}" (${i.width.toFixed(2)} × ${i.depth.toFixed(2)} m)${i.wall ? ', wall piece' : ''}`).join('\n')}`)
            .join('\n'),
        )
      }),
  )

  server.registerTool('get_design_guide', { title: 'Design guide', description: 'How to design a good home in Roomy: the steps from a description to a plan, typical room sizes, and rules of thumb. Read it before designing.', inputSchema: {}, annotations: readOnly }, () => text(GUIDE))

  server.registerTool(
    'plan_history',
    { title: 'Plan versions', description: 'Earlier versions of a plan, newest first. Each edit keeps the version it replaced.', inputSchema: { plan }, annotations: readOnly },
    ({ plan: ref }) =>
      guard(() => {
        const { id } = readPlan(ref)
        const versions = planHistory(id)
        return text(versions.length ? versions.map((v) => `${v.version}: ${v.saved}, ${v.rooms} rooms`).join('\n') : 'No earlier versions yet.')
      }),
  )

  server.registerTool(
    'revert_plan',
    { title: 'Go back to a version', description: 'Restores an earlier version from plan_history. The current version is kept, so this can be undone too.', inputSchema: { plan, version: z.string() }, annotations: { destructiveHint: false, openWorldHint: false } },
    ({ plan: ref, version }) =>
      guard(() => {
        const { id } = readPlan(ref)
        const p = revertPlan(id, version)
        return text(`Restored ${p.name} to version ${version}.\n\n${roomLines(p)}`)
      }),
  )

  server.registerTool(
    'show_in_roomy',
    { title: 'Show in Roomy', description: 'Opens the Roomy app on this plan.', inputSchema: { plan }, annotations: { readOnlyHint: true, openWorldHint: false } },
    ({ plan: ref }) =>
      guard(async () => {
        const { id, project } = readPlan(ref)
        requestOpen(id)
        if (!process.env.ROOMY_NO_LAUNCH) await new Promise<void>((res) => execFile('open', ['-b', 'com.mattbean.roomy'], () => res()))
        return text(`Opened "${project.name}" in Roomy.`)
      }),
  )

  server.registerPrompt(
    'design_home',
    { title: 'Design a home', description: 'Design a complete, furnished home in Roomy from a short description.', argsSchema: { brief: z.string().describe('e.g. "a 3-bed ranch with an open kitchen and a big deck"') } },
    ({ brief }) => ({
      messages: [{ role: 'user', content: { type: 'text', text: `Design this home in Roomy: ${brief}\n\nFollow the Roomy design guide (get_design_guide): plan the rooms, lay them out, add doors and windows, furnish, then check and look at it and fix what you find. Finish with a short summary.` } }],
    }),
  )

  server.registerResource('design-guide', 'roomy://design-guide', { title: 'Roomy design guide', mimeType: 'text/markdown' }, (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: GUIDE }] }))

  return server
}
