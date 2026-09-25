import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Floor, Furniture, Opening, OpeningType, Room, Vec2 } from '../../store/types'
import { commitFloor, getFloor, liveFloor, useFloor, useStore, type Placement } from '../../store/store'
import {
  add,
  bounds,
  clockwise,
  dist,
  distToSegment,
  dot,
  isAxisRect,
  labelPoint,
  lerp,
  openLabelPoint,
  pointInPolygon,
  norm,
  perp,
  projectT,
  rectCorners,
  rectPoints,
  rotate,
  samePoint,
  scale,
  segmentsOverlap,
  snapTo,
  sub,
  toDeg,
  area as polyArea,
  cleanPolygon,
} from '../../lib/geometry'
import { computeWalls, EXTERIOR_WALL, isOnWall, nearestWall, solidSpans, type Wall } from '../../lib/walls'
import { formatArea, formatLength, gridStep, parseLength, FT } from '../../lib/units'
import { snapDelta, snapPoint, snapScalar, type Guide } from '../../lib/snap'
import {
  applyEdgeDrag,
  applyRoomDrag,
  applyVertexDrag,
  beginEdgeDrag,
  beginRoomDrag,
  beginVertexDrag,
  reconcileOpenings,
  setEdgeLength,
  type EdgeDragState,
  type RoomDragState,
  type VertexDragState,
} from '../../lib/ops'
import { catalogItem } from '../../lib/catalog'
import { snapToWalls, normalizeRotation } from '../../lib/furnitureSnap'
import { clearances } from '../../lib/clearance'
import { kindInfo } from '../../lib/rooms'
import { furnitureHeight, newRoom } from '../../lib/factory'
import { PALETTES, usePalette, useTheme, type Palette } from '../../lib/theme'
import { FurnitureSymbol } from './symbols'
import { planApi } from './planApi'
import { EmptyState } from './EmptyState'
import { commitPlacement, computePlacement, fineStep as fineStepFor, placeOnWall, type PlacementContext, type Preview } from '../../lib/placement'

const NS = { vectorEffect: 'non-scaling-stroke' as const }
const MIN_ZOOM = 6
const MAX_ZOOM = 420
const DRAG_PX = 4

type Hit = { kind: string; id?: string; index?: number; side?: string } | null

function readHit(target: EventTarget | null): Hit {
  const el = (target as Element | null)?.closest?.('[data-kind]') as SVGElement | HTMLElement | null
  if (!el) return null
  const ds = el.dataset
  return { kind: ds.kind!, id: ds.id, index: ds.index !== undefined ? Number(ds.index) : undefined, side: ds.side }
}

type Gesture =
  | { t: 'pan'; sx: number; sy: number; cx: number; cy: number; moved: boolean; click: (() => void) | null }
  | { t: 'pinch'; d0: number; zoom0: number; mid0: Vec2; world0: Vec2 }
  | { t: 'room'; sx: number; sy: number; start: Vec2; moved: boolean; st: RoomDragState }
  | { t: 'edge'; start: Vec2; st: EdgeDragState; normal: Vec2; a: Vec2; moved: boolean; roomIds: Set<string>; click: (() => void) | null }
  | { t: 'vertex'; st: VertexDragState; moved: boolean; sx: number; sy: number }
  | { t: 'furniture'; id: string; sx: number; sy: number; offset: Vec2; moved: boolean }
  | { t: 'rotate'; id: string }
  | { t: 'resize'; id: string; side: string; orig: Furniture }
  | { t: 'opening'; id: string; sx: number; sy: number; moved: boolean; grab: number; width: number }
  | { t: 'draw'; sx: number; sy: number; start: Vec2; moved: boolean }

export function PlanView() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const pal = usePalette()
  const theme = useTheme()
  const project = useStore((s) => s.project)
  const floor = useFloor()
  const units = project.units
  const floorIndex = project.floors.findIndex((f) => f.id === floor.id)
  const below = floorIndex > 0 ? project.floors[floorIndex - 1] : null
  const selection = useStore((s) => s.selection)
  const tool = useStore((s) => s.tool)
  const camera = useStore((s) => s.camera)
  const placing = useStore((s) => s.placing)
  const fitNonce = useStore((s) => s.fitNonce)

  const walls = useMemo(() => computeWalls(floor), [floor.rooms, floor.ceilingHeight]) // eslint-disable-line react-hooks/exhaustive-deps
  const belowWalls = useMemo(() => (below ? computeWalls(below) : []), [below])

  const gesture = useRef<Gesture | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const spaceDown = useRef(false)
  const altDown = useRef(false)
  const [panning, setPanning] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [guides, setGuides] = useState<Guide[]>([])
  const [drawRect, setDrawRect] = useState<[Vec2, Vec2] | null>(null)
  const [poly, setPoly] = useState<Vec2[] | null>(null)
  const [cursor, setCursor] = useState<Vec2 | null>(null)
  const [activeRooms, setActiveRooms] = useState<Set<string> | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ roomId: string; index: number; x: number; y: number; value: string } | null>(null)
  const [rotLabel, setRotLabel] = useState<{ x: number; y: number; deg: number } | null>(null)

  const { cx, cy, zoom } = camera
  const tx = size.w / 2 - cx * zoom
  const ty = size.h / 2 - cy * zoom
  const S = (p: Vec2): Vec2 => ({ x: p.x * zoom + tx, y: p.y * zoom + ty })
  const px = (n: number) => n / zoom
  const fmt = (m: number) => formatLength(m, units)

  // ── Size & camera ──────────────────────────────────────────────────────
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    let last = { w: el.clientWidth, h: el.clientHeight }
    const ro = new ResizeObserver(() => {
      const next = { w: el.clientWidth, h: el.clientHeight }
      // Keep the top-left corner fixed so the drawing doesn't jump when the
      // inspector or the 3D pane opens and closes.
      if (last.w && last.h) {
        const cam = useStore.getState().camera
        useStore.getState().setCamera({ cx: cam.cx + (next.w - last.w) / 2 / cam.zoom, cy: cam.cy + (next.h - last.h) / 2 / cam.zoom })
      }
      last = next
      setSize(next)
    })
    ro.observe(el)
    setSize(last)
    return () => ro.disconnect()
  }, [])

  const hasSize = size.w > 0
  useEffect(() => {
    if (!hasSize) return
    const el = wrapRef.current!
    const pts = useStore.getState().project.floors.flatMap((f) => [...f.rooms.flatMap((r) => r.points), ...f.furniture.map((i) => i as Vec2)])
    if (!pts.length) {
      const z = clamp(el.clientWidth / 16, 40, 64)
      useStore.getState().setCamera({ cx: el.clientWidth / 2 / z - 2, cy: el.clientHeight / 2 / z - 2, zoom: z })
      return
    }
    const b = bounds(pts)
    const bw = Math.max(2, b.maxX - b.minX)
    const bh = Math.max(2, b.maxY - b.minY)
    const pad = Math.min(140, el.clientWidth * 0.12)
    const z = Math.min((el.clientWidth - pad * 2) / bw, (el.clientHeight - pad * 2) / bh)
    useStore.getState().setCamera({ cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, zoom: clamp(z, MIN_ZOOM, 160) })
  }, [fitNonce, hasSize])

  const toWorld = (clientX: number, clientY: number): Vec2 => {
    const cam = useStore.getState().camera
    const r = svgRef.current!.getBoundingClientRect()
    return { x: (clientX - r.left - r.width / 2) / cam.zoom + cam.cx, y: (clientY - r.top - r.height / 2) / cam.zoom + cam.cy }
  }

  const zoomAt = (clientX: number, clientY: number, factor: number) => {
    const cam = useStore.getState().camera
    const r = svgRef.current!.getBoundingClientRect()
    const z = clamp(cam.zoom * factor, MIN_ZOOM, MAX_ZOOM)
    const w = toWorld(clientX, clientY)
    const sx = clientX - r.left - r.width / 2
    const sy = clientY - r.top - r.height / 2
    useStore.getState().setCamera({ zoom: z, cx: w.x - sx / z, cy: w.y - sy / z })
  }

  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const lines = e.deltaMode === 1
      const mouseNotch = !e.ctrlKey && e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY)
      if (e.ctrlKey || e.metaKey || lines || mouseNotch) {
        const k = e.ctrlKey && !mouseNotch ? 0.012 : lines ? 0.05 : 0.0018
        zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * k))
      } else {
        const cam = useStore.getState().camera
        useStore.getState().setCamera({ cx: cam.cx + e.deltaX / cam.zoom, cy: cam.cy + e.deltaY / cam.zoom })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // ── Keyboard (plan-local) ──────────────────────────────────────────────
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return
      if (e.code === 'Space') {
        spaceDown.current = true
        e.preventDefault()
      }
      altDown.current = e.altKey
      if (e.key === 'Escape') {
        if (poly) setPoly(null)
        if (gesture.current && gesture.current.t !== 'pan') {
          useStore.getState().cancelGesture()
          gesture.current = null
          resetTransient()
        }
      }
      if (poly && e.key === 'Enter') finishPoly(poly)
      if (poly && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault()
        e.stopPropagation()
        setPoly(poly.length > 1 ? poly.slice(0, -1) : null)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false
      altDown.current = e.altKey
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up)
    }
  })

  useEffect(() => {
    if (tool !== 'room') setPoly(null)
  }, [tool])

  // Switching views mid-drag unmounts the plan; keep the edit, close the gesture.
  useEffect(
    () => () => {
      if (gesture.current) useStore.getState().end()
    },
    [],
  )

  // ── Snapping helpers ───────────────────────────────────────────────────
  const snapThreshold = () => 9 / useStore.getState().camera.zoom
  const grid = () => (altDown.current ? 0 : gridStep(units))
  const targets = (exclude?: (roomId: string, index: number) => boolean): Vec2[] => {
    const f = getFloor()
    const out: Vec2[] = []
    for (const r of f.rooms) r.points.forEach((p, i) => !exclude?.(r.id, i) && out.push(p))
    if (below) for (const r of below.rooms) out.push(...r.points)
    return out
  }
  const snapOpts = (exclude?: (roomId: string, index: number) => boolean) => ({
    targets: altDown.current ? [] : targets(exclude),
    threshold: snapThreshold(),
    grid: grid(),
  })

  const fineStep = fineStepFor(units)

  // ── Placement (library drag & drop) ────────────────────────────────────
  const ctx = (alt: boolean): PlacementContext => ({ floor: getFloor(), below, walls, units, zoom: useStore.getState().camera.zoom, alt })

  const preview: Preview = useMemo(() => {
    if (!placing || !svgRef.current) return null
    const r = svgRef.current.getBoundingClientRect()
    if (placing.x < r.left || placing.x > r.right || placing.y < r.top || placing.y > r.bottom) return null
    return computePlacement(placing.payload, toWorld(placing.x, placing.y), ctx(altDown.current))
  }, [placing, camera, walls]) // eslint-disable-line react-hooks/exhaustive-deps

  const shiftDown = useRef(false)
  const dropAt = (clientX: number, clientY: number): boolean => {
    const st = useStore.getState()
    const placing = st.placing
    if (!placing) return false
    const pv = computePlacement(placing.payload, toWorld(clientX, clientY), ctx(altDown.current))
    st.setPlacing(null)
    const ok = commitPlacement(pv)
    // Shift-click keeps the item on the cursor for placing another (dining chairs!).
    if (ok && shiftDown.current && placing.mode === 'sticky') st.setPlacing({ ...placing, x: clientX, y: clientY })
    return ok
  }

  useEffect(() => {
    planApi.el = wrapRef.current
    planApi.drop = dropAt
    planApi.worldAt = toWorld
  })

  // ── Polygon drawing ────────────────────────────────────────────────────
  const finishPoly = (pts: Vec2[]) => {
    const clean = cleanPolygon(pts)
    setPoly(null)
    setGuides([])
    if (clean.length < 3 || polyArea(clean) < 0.2) return
    const room = newRoom(clockwise(clean))
    commitFloor((f) => void f.rooms.push(room))
    useStore.getState().select({ kind: 'room', id: room.id })
    useStore.getState().setTool('select')
  }

  // ── Pointer handling ───────────────────────────────────────────────────
  const resetTransient = () => {
    setGuides([])
    setDrawRect(null)
    setActiveRooms(null)
    setDragging(null)
    setRotLabel(null)
    setPanning(false)
  }

  const findEdgeForWall = (w: Wall, prefer?: string) => {
    const f = getFloor()
    let fallback: { roomId: string; index: number } | null = null
    for (const r of f.rooms) {
      for (let i = 0; i < r.points.length; i++) {
        const a = r.points[i]
        const b = r.points[(i + 1) % r.points.length]
        if (segmentsOverlap(w.a, w.b, a, b)) {
          if (r.id === prefer) return { roomId: r.id, index: i }
          fallback ??= { roomId: r.id, index: i }
        }
      }
    }
    return fallback
  }

  const startEdge = (roomId: string, index: number, world: Vec2, click: (() => void) | null) => {
    const f = getFloor()
    const room = f.rooms.find((r) => r.id === roomId)!
    const a = room.points[index]
    const b = room.points[(index + 1) % room.points.length]
    const st = beginEdgeDrag(f, roomId, index)
    gesture.current = { t: 'edge', start: world, st, normal: perp(norm(sub(b, a))), a, moved: false, roomIds: new Set(st.edges.map((e) => e.roomId)), click }
  }

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useStore.getState()
    svgRef.current!.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    altDown.current = e.altKey
    shiftDown.current = e.shiftKey
    if (editing) setEditing(null)
    if (pointers.current.size === 2) {
      if (gesture.current && gesture.current.t !== 'pan') st.cancelGesture()
      const [p1, p2] = [...pointers.current.values()]
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
      gesture.current = { t: 'pinch', d0: Math.hypot(p1.x - p2.x, p1.y - p2.y), zoom0: st.camera.zoom, mid0: mid, world0: toWorld(mid.x, mid.y) }
      resetTransient()
      return
    }
    const world = toWorld(e.clientX, e.clientY)

    if (st.placing) {
      if (e.button === 0) dropAt(e.clientX, e.clientY)
      else st.setPlacing(null)
      return
    }
    if (e.button === 1 || e.button === 2 || spaceDown.current) {
      gesture.current = { t: 'pan', sx: e.clientX, sy: e.clientY, cx: st.camera.cx, cy: st.camera.cy, moved: false, click: null }
      setPanning(true)
      return
    }
    if (st.tool === 'room') {
      const sp = snapPoint(world, snapOpts())
      gesture.current = { t: 'draw', sx: e.clientX, sy: e.clientY, start: sp.p, moved: false }
      return
    }

    const hit = readHit(e.target)
    const f = getFloor()
    const pan = (click: (() => void) | null) => {
      gesture.current = { t: 'pan', sx: e.clientX, sy: e.clientY, cx: st.camera.cx, cy: st.camera.cy, moved: false, click }
    }
    switch (hit?.kind) {
      case 'vertex': {
        gesture.current = { t: 'vertex', st: beginVertexDrag(f, hit.id!, hit.index!), moved: false, sx: e.clientX, sy: e.clientY }
        return
      }
      case 'edge': {
        st.begin()
        startEdge(hit.id!, hit.index!, world, null)
        return
      }
      case 'wall': {
        const w = walls[hit.index!]
        if (!w) return pan(null)
        const sel = st.selection?.kind === 'room' ? st.selection.id : undefined
        const edge = findEdgeForWall(w, sel)
        if (!edge) return pan(null)
        st.begin()
        // Dragging moves the wall; a plain click selects it.
        startEdge(edge.roomId, edge.index, world, () => st.select({ kind: 'wall', id: w.key }))
        return
      }
      case 'rotate': {
        st.begin()
        gesture.current = { t: 'rotate', id: hit.id! }
        return
      }
      case 'resize': {
        const item = f.furniture.find((x) => x.id === hit.id)
        if (!item) return
        st.begin()
        gesture.current = { t: 'resize', id: hit.id!, side: hit.side!, orig: { ...item } }
        return
      }
      case 'dim': {
        const room = f.rooms.find((r) => r.id === hit.id)
        if (!room) return
        // Keep the browser from moving focus away from the editor we're about to show.
        e.preventDefault()
        const [a, b] = [room.points[hit.index!], room.points[(hit.index! + 1) % room.points.length]]
        const r = svgRef.current!.getBoundingClientRect()
        setEditing({ roomId: room.id, index: hit.index!, x: e.clientX - r.left, y: e.clientY - r.top, value: fmt(dist(a, b)) })
        return
      }
      case 'furniture': {
        const item = f.furniture.find((x) => x.id === hit.id)
        if (!item) return
        st.select({ kind: 'furniture', id: item.id })
        gesture.current = { t: 'furniture', id: item.id, sx: e.clientX, sy: e.clientY, offset: sub(world, item), moved: false }
        return
      }
      case 'opening': {
        const o = f.openings.find((x) => x.id === hit.id)
        if (!o) return
        st.select({ kind: 'opening', id: o.id })
        const along = dot(sub(world, o), { x: Math.cos((o.angle * Math.PI) / 180), y: Math.sin((o.angle * Math.PI) / 180) })
        gesture.current = { t: 'opening', id: o.id, sx: e.clientX, sy: e.clientY, moved: false, grab: along, width: o.width }
        return
      }
      case 'room': {
        const id = hit.id!
        if (st.selection?.kind === 'room' && st.selection.id === id) {
          gesture.current = { t: 'room', sx: e.clientX, sy: e.clientY, start: world, moved: false, st: beginRoomDrag(f, id) }
          return
        }
        return pan(() => st.select({ kind: 'room', id }))
      }
      default:
        return pan(() => st.select(null))
    }
  }

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useStore.getState()
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    altDown.current = e.altKey
    const g = gesture.current
    const world = toWorld(e.clientX, e.clientY)
    const moved = (sx: number, sy: number) => Math.hypot(e.clientX - sx, e.clientY - sy) > DRAG_PX

    if (!g) {
      if (st.tool === 'room') {
        const sp = snapPoint(world, { ...snapOpts(), targets: [...snapOpts().targets, ...(poly ?? [])] })
        setCursor(sp.p)
        setGuides(sp.guides)
      } else {
        const h = readHit(e.target)
        const key = h ? `${h.kind}:${h.id ?? ''}:${h.index ?? ''}` : null
        if (key !== hover) setHover(key)
      }
      return
    }

    switch (g.t) {
      case 'pinch': {
        const pts = [...pointers.current.values()]
        if (pts.length < 2) return
        const [p1, p2] = pts
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y)
        const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
        const z = clamp((g.zoom0 * d) / g.d0, MIN_ZOOM, MAX_ZOOM)
        const r = svgRef.current!.getBoundingClientRect()
        st.setCamera({ zoom: z, cx: g.world0.x - (mid.x - r.left - r.width / 2) / z, cy: g.world0.y - (mid.y - r.top - r.height / 2) / z })
        return
      }
      case 'pan': {
        if (!g.moved && !moved(g.sx, g.sy)) return
        g.moved = true
        setPanning(true)
        const z = st.camera.zoom
        st.setCamera({ cx: g.cx - (e.clientX - g.sx) / z, cy: g.cy - (e.clientY - g.sy) / z })
        return
      }
      case 'draw': {
        if (!g.moved && !moved(g.sx, g.sy)) {
          setCursor(snapPoint(world, snapOpts()).p)
          return
        }
        g.moved = true
        const sp = snapPoint(world, snapOpts())
        setDrawRect([g.start, sp.p])
        setGuides(sp.guides)
        return
      }
      case 'room': {
        if (!g.moved && !moved(g.sx, g.sy)) return
        if (!g.moved) {
          st.begin()
          g.moved = true
          setDragging('room')
        }
        const delta = sub(world, g.start)
        const sn = snapDelta(g.st.points, delta, g.st.points[0], snapOpts((rid) => rid === g.st.roomId))
        liveFloor((f) => applyRoomDrag(f, g.st, sn.delta))
        setGuides(sn.guides)
        setActiveRooms(new Set([g.st.roomId]))
        return
      }
      case 'edge': {
        const delta = sub(world, g.start)
        let amount = dot(delta, g.normal)
        // A click shouldn't nudge the wall: wait for a real drag.
        if (!g.moved && Math.hypot(delta.x, delta.y) * st.camera.zoom < DRAG_PX) return
        g.moved = true
        setDragging('edge')
        const moving = new Set(g.st.edges.flatMap((ed) => {
          const n = g.st.original[ed.roomId].length
          return [`${ed.roomId}:${ed.index}`, `${ed.roomId}:${(ed.index + 1) % n}`]
        }))
        const opts = snapOpts((rid, i) => moving.has(`${rid}:${i}`))
        const axis = Math.abs(g.normal.x) > 0.999 ? 'x' : Math.abs(g.normal.y) > 0.999 ? 'y' : null
        const gs: Guide[] = []
        if (axis) {
          const base = g.a[axis]
          const target = base + g.normal[axis] * amount
          const sn = snapScalar(target, axis, opts)
          amount = (sn.value - base) * g.normal[axis]
          if (sn.snapped) {
            const other = axis === 'x' ? 'y' : 'x'
            const matches = opts.targets.filter((t) => Math.abs(t[axis] - sn.value) < 1e-6).map((t) => t[other])
            const f0 = g.st.original[g.st.edges[0].roomId]
            const own = [f0[g.st.edges[0].index][other]]
            const all = [...matches, ...own]
            gs.push({ axis, value: sn.value, from: Math.min(...all), to: Math.max(...all) })
          }
        } else if (opts.grid) {
          amount = snapTo(amount, opts.grid)
        }
        const offset = scale(g.normal, amount)
        liveFloor((f) => applyEdgeDrag(f, g.st, offset))
        setGuides(gs)
        setActiveRooms(g.roomIds)
        return
      }
      case 'vertex': {
        if (!g.moved && !moved(g.sx, g.sy)) return
        if (!g.moved) {
          st.begin()
          g.moved = true
          setDragging('vertex')
        }
        const ex = new Set(g.st.refs.map((r) => `${r.roomId}:${r.index}`))
        const sp = snapPoint(world, snapOpts((rid, i) => ex.has(`${rid}:${i}`)))
        liveFloor((f) => applyVertexDrag(f, g.st, sp.p))
        setGuides(sp.guides)
        setActiveRooms(new Set(g.st.refs.map((r) => r.roomId)))
        return
      }
      case 'furniture': {
        if (!g.moved && !moved(g.sx, g.sy)) return
        if (!g.moved) {
          st.begin()
          g.moved = true
          setDragging('furniture')
        }
        const f = getFloor()
        const item = f.furniture.find((x) => x.id === g.id)
        if (!item) return
        const p = sub(world, g.offset)
        let next = { x: snapTo(p.x, fineStep), y: snapTo(p.y, fineStep), rotation: item.rotation }
        if (!e.altKey && catalogItem(item.type)?.wall) {
          const s = snapToWalls(p, item.width, item.depth, item.rotation, walls, Math.max(0.3, 16 / st.camera.zoom), true)
          next = { x: s.x, y: s.y, rotation: s.rotation }
        }
        liveFloor((fl) => {
          const it = fl.furniture.find((x) => x.id === g.id)
          if (it) Object.assign(it, next)
        })
        return
      }
      case 'rotate': {
        const item = getFloor().furniture.find((x) => x.id === g.id)
        if (!item) return
        let deg = toDeg(Math.atan2(world.y - item.y, world.x - item.x)) - 90
        if (!e.shiftKey) deg = Math.round(deg / 15) * 15
        deg = normalizeRotation(deg)
        liveFloor((fl) => {
          const it = fl.furniture.find((x) => x.id === g.id)
          if (it) it.rotation = deg
        })
        const r = svgRef.current!.getBoundingClientRect()
        setRotLabel({ x: e.clientX - r.left, y: e.clientY - r.top, deg })
        setDragging('rotate')
        return
      }
      case 'resize': {
        const o = g.orig
        const ux = rotate({ x: 1, y: 0 }, o.rotation)
        const uy = rotate({ x: 0, y: 1 }, o.rotation)
        const rel = sub(world, o)
        const min = 0.1
        let w = o.width
        let d = o.depth
        let c: Vec2 = { x: o.x, y: o.y }
        const snapLen = (n: number) => Math.max(min, snapTo(n, fineStep))
        if (g.side === 'r') {
          w = snapLen(dot(rel, ux) + o.width / 2)
          c = add(o, scale(ux, (w - o.width) / 2))
        } else if (g.side === 'l') {
          w = snapLen(o.width / 2 - dot(rel, ux))
          c = add(o, scale(ux, -(w - o.width) / 2))
        } else if (g.side === 'b') {
          d = snapLen(dot(rel, uy) + o.depth / 2)
          c = add(o, scale(uy, (d - o.depth) / 2))
        } else {
          d = snapLen(o.depth / 2 - dot(rel, uy))
          c = add(o, scale(uy, -(d - o.depth) / 2))
        }
        liveFloor((fl) => {
          const it = fl.furniture.find((x) => x.id === g.id)
          if (it) Object.assign(it, { width: w, depth: d, x: c.x, y: c.y })
        })
        setDragging('resize')
        return
      }
      case 'opening': {
        if (!g.moved && !moved(g.sx, g.sy)) return
        if (!g.moved) {
          st.begin()
          g.moved = true
          setDragging('opening')
        }
        const o = getFloor().openings.find((x) => x.id === g.id)
        if (!o) return
        const hit = nearestWall(world, walls, Math.max(0.8, 40 / st.camera.zoom))
        if (!hit) return
        const L = dist(hit.wall.a, hit.wall.b)
        const dirW = norm(sub(hit.wall.b, hit.wall.a))
        const od = { x: Math.cos((o.angle * Math.PI) / 180), y: Math.sin((o.angle * Math.PI) / 180) }
        // Keep the grab point under the cursor when staying on a parallel wall.
        const grab = Math.abs(dot(dirW, od)) > 0.99 ? g.grab * dot(dirW, od) : 0
        const t = (hit.t * L - grab) / L
        liveFloor((fl) => {
          const it = fl.openings.find((x) => x.id === g.id)
          if (it) {
            // Start from the original width so crossing a short wall doesn't shrink it for good.
            it.width = g.width
            placeOnWall(it, hit.wall, t, units)
          }
        })
        return
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
    const st = useStore.getState()
    const g = gesture.current
    gesture.current = null
    if (!g) return
    switch (g.t) {
      case 'pinch':
        break
      case 'pan':
        if (!g.moved) g.click?.()
        break
      case 'draw': {
        if (g.moved) {
          const end = snapPoint(toWorld(e.clientX, e.clientY), snapOpts()).p
          const pts = rectPoints(g.start.x, g.start.y, end.x, end.y)
          const b = bounds(pts)
          if (b.maxX - b.minX > 0.3 && b.maxY - b.minY > 0.3) {
            const room = newRoom(pts)
            commitFloor((f) => void f.rooms.push(room))
            st.select({ kind: 'room', id: room.id })
            st.setTool('select')
          }
        } else {
          const p = g.start
          const cur = poly ?? []
          if (cur.length >= 3 && dist(p, cur[0]) * st.camera.zoom < 12) finishPoly(cur)
          else if (!cur.length || !samePoint(p, cur[cur.length - 1])) setPoly([...cur, p])
        }
        break
      }
      case 'edge':
        if (!g.moved) {
          st.cancelGesture()
          g.click?.()
        } else {
          liveFloor(reconcileOpenings)
          st.end()
        }
        break
      case 'vertex':
      case 'room':
        // Walls moved: pull any doors and windows back onto them.
        if (g.moved) {
          liveFloor(reconcileOpenings)
          st.end()
        }
        break
      case 'furniture':
      case 'opening':
        if (g.moved) st.end()
        break
      default:
        st.end()
    }
    resetTransient()
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool === 'room') {
      if (poly && poly.length >= 3) finishPoly(poly)
      return
    }
    const hit = readHit(e.target)
    const world = toWorld(e.clientX, e.clientY)
    const f = getFloor()
    if (hit?.kind === 'vertex') {
      const room = f.rooms.find((r) => r.id === hit.id)
      if (room && room.points.length > 3) commitFloor((fl) => {
        const r = fl.rooms.find((x) => x.id === hit.id)!
        r.points.splice(hit.index!, 1)
      })
      return
    }
    if (hit?.kind === 'edge' || hit?.kind === 'wall') {
      const sel = selection?.kind === 'room' ? selection.id : undefined
      let edge = hit.kind === 'edge' ? { roomId: hit.id!, index: hit.index! } : null
      if (!edge && hit.kind === 'wall' && walls[hit.index!]) edge = findEdgeForWall(walls[hit.index!], sel)
      if (!edge) return
      const room = f.rooms.find((r) => r.id === edge!.roomId)!
      const a = room.points[edge.index]
      const b = room.points[(edge.index + 1) % room.points.length]
      const t = clamp(projectT(world, a, b), 0.05, 0.95)
      let p = lerp(a, b, t)
      const g = gridStep(units)
      if (Math.abs(a.x - b.x) < 1e-6) p = { x: a.x, y: snapTo(p.y, g) }
      else if (Math.abs(a.y - b.y) < 1e-6) p = { x: snapTo(p.x, g), y: a.y }
      // Insert the corner in every room sharing this wall so they stay joined.
      commitFloor((fl) => {
        for (const r of fl.rooms) {
          for (let i = 0; i < r.points.length; i++) {
            const q1 = r.points[i]
            const q2 = r.points[(i + 1) % r.points.length]
            if (distToSegment(p, q1, q2) < 1e-3 && !samePoint(p, q1) && !samePoint(p, q2)) {
              r.points.splice(i + 1, 0, { ...p })
              break
            }
          }
        }
      })
      useStore.getState().select({ kind: 'room', id: edge.roomId })
      return
    }
    if (hit?.kind === 'opening') {
      const o = f.openings.find((x) => x.id === hit.id)
      if (o && (o.type === 'door' || o.type === 'slider')) commitFloor((fl) => {
        const it = fl.openings.find((x) => x.id === hit.id)!
        it.flip = !it.flip
      })
    }
    if (hit?.kind === 'room') {
      useStore.getState().select({ kind: 'room', id: hit.id! })
      window.dispatchEvent(new CustomEvent('hp:rename'))
    }
  }

  // ── Derived render data ────────────────────────────────────────────────
  const selRoom = selection?.kind === 'room' ? floor.rooms.find((r) => r.id === selection.id) : undefined
  const selFurniture = selection?.kind === 'furniture' ? floor.furniture.find((r) => r.id === selection.id) : undefined
  const selOpening = selection?.kind === 'opening' ? floor.openings.find((r) => r.id === selection.id) : undefined
  const selWall = selection?.kind === 'wall' ? walls.find((w) => w.key === selection.id) : undefined

  const sortedFurniture = useMemo(
    () => [...floor.furniture].sort((a, b) => furnitureHeight(a, floor) - furnitureHeight(b, floor)),
    [floor],
  )
  const belowStairs = below ? below.furniture.filter((f) => f.type === 'stairs') : []

  const cursorStyle =
    placing ? 'copy' : panning ? 'grabbing' : tool === 'room' ? 'crosshair' : dragging === 'furniture' || dragging === 'opening' ? 'grabbing' : 'default'

  const roomsToDimension = useMemo(() => {
    if (activeRooms) return floor.rooms.filter((r) => activeRooms.has(r.id))
    return selRoom ? [selRoom] : []
  }, [activeRooms, selRoom, floor.rooms])

  const hint = hintFor({ tool, poly: !!poly, placing: placing?.payload, selection: selection?.kind, dragging })
  const isEmpty = project.floors.every((f) => !f.rooms.length && !f.furniture.length)

  return (
    <div className="plan" ref={wrapRef} data-testid="plan">
      <svg
        ref={svgRef}
        width={size.w}
        height={size.h}
        style={{ cursor: cursorStyle, background: pal.paper, touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          if (!gesture.current) {
            setHover(null)
            setCursor(null)
          }
        }}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Grid size={size} camera={camera} units={units} pal={pal} />

        <g transform={`translate(${tx} ${ty}) scale(${zoom})`}>
          {below && <GhostFloor floor={below} walls={belowWalls} pal={pal} />}

          {floor.rooms.map((room) => (
            <PlanRoom key={room.id} room={room} dark={theme === 'dark'} selected={selRoom?.id === room.id} hovered={hover === `room:${room.id}:` && !dragging} tool={tool} accent={pal.accent} />
          ))}
          {selRoom && <polygon points={selRoom.points.map((p) => `${p.x},${p.y}`).join(' ')} fill={pal.accentSoft} pointerEvents="none" />}

          {sortedFurniture.map((item) => (
            <PlanItem
              key={item.id}
              item={item}
              height={furnitureHeight(item, floor)}
              hovered={hover === `furniture:${item.id}:` && selFurniture?.id !== item.id && !dragging}
              grabbing={dragging === 'furniture'}
              tool={tool}
              accent={pal.accent}
            />
          ))}

          {walls.map((w, i) => (
            <PlanWall
              key={w.key}
              wall={w}
              index={i}
              openings={floor.openings}
              highlight={(hover === `wall::${i}` && tool === 'select' && !dragging && !placing) || selWall?.key === w.key}
              tool={tool}
              color={pal.wall}
              accent={pal.accent}
              minWidth={px(3)}
            />
          ))}
          {/* Invisible fat hit area so thin walls are easy to grab. */}
          {tool === 'select' &&
            walls.map((w, i) => (
              <line
                key={`hit-${w.key}`}
                data-kind="wall"
                data-index={i}
                x1={w.a.x}
                y1={w.a.y}
                x2={w.b.x}
                y2={w.b.y}
                stroke="transparent"
                strokeWidth={Math.max(w.thickness, px(12))}
                style={{ cursor: Math.abs(w.a.x - w.b.x) < 1e-6 ? 'ew-resize' : Math.abs(w.a.y - w.b.y) < 1e-6 ? 'ns-resize' : 'move' }}
              />
            ))}

          {floor.openings.map((o) => (
            <OpeningShape
              key={o.id}
              o={o}
              thickness={walls.find((w) => isOnWall(o, w))?.thickness ?? EXTERIOR_WALL}
              pal={pal}
              selected={selOpening?.id === o.id}
              hovered={hover === `opening:${o.id}:` && !dragging}
              interactive={tool === 'select'}
              zoom={zoom}
            />
          ))}

          {belowStairs.map((s) => (
            <g key={`gs-${s.id}`} transform={`translate(${s.x} ${s.y}) rotate(${s.rotation})`} pointerEvents="none" opacity={0.8}>
              <FurnitureSymbol type="stairs" w={s.width} d={s.depth} color="#999" h={furnitureHeight(s, below!)} ghost down />
            </g>
          ))}

          {preview?.kind === 'furniture' && (
            <g transform={`translate(${preview.item.x} ${preview.item.y}) rotate(${preview.item.rotation})`} opacity={0.75} pointerEvents="none">
              <FurnitureSymbol type={preview.item.type} w={preview.item.width} d={preview.item.depth} color={preview.item.color!} h={preview.item.height} />
            </g>
          )}
          {preview?.kind === 'room' && (
            <polygon
              points={preview.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={theme === 'dark' ? kindInfo(preview.roomKind).fillDark : kindInfo(preview.roomKind).fill}
              fillOpacity={0.85}
              stroke={pal.accent}
              strokeWidth={2}
              strokeDasharray="6 4"
              {...NS}
              pointerEvents="none"
            />
          )}
          {preview?.kind === 'opening' && (
            <g opacity={preview.valid ? 1 : 0.5} pointerEvents="none">
              <OpeningShape o={preview.opening} thickness={EXTERIOR_WALL} pal={pal} selected={preview.valid} hovered={false} interactive={false} zoom={zoom} cover />
            </g>
          )}

          {drawRect && (
            <polygon
              points={rectPoints(drawRect[0].x, drawRect[0].y, drawRect[1].x, drawRect[1].y)
                .map((p) => `${p.x},${p.y}`)
                .join(' ')}
              fill={pal.accentSoft}
              stroke={pal.accent}
              strokeWidth={2}
              {...NS}
              pointerEvents="none"
            />
          )}
          {poly && (
            <g pointerEvents="none">
              <polygon points={[...poly, ...(cursor ? [cursor] : [])].map((p) => `${p.x},${p.y}`).join(' ')} fill={pal.accentSoft} stroke="none" />
              <polyline points={[...poly, ...(cursor ? [cursor] : [])].map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={pal.accent} strokeWidth={2} {...NS} />
            </g>
          )}
        </g>

        {/* ── Screen-space overlays ── */}
        <RoomLabels rooms={floor.rooms} furniture={floor.furniture} frozen={!!dragging} S={S} zoom={zoom} units={units} pal={pal} floorCeiling={floor.ceilingHeight} />

        {roomsToDimension.map((r) => (
          <EdgeDims key={r.id} room={r} S={S} zoom={zoom} fmt={fmt} pal={pal} interactive={!dragging && selRoom?.id === r.id && tool === 'select'} walls={walls} />
        ))}

        {selRoom && !dragging && tool === 'select' && <RoomHandles room={selRoom} S={S} pal={pal} />}

        {selFurniture && <FurnitureHandles item={selFurniture} S={S} zoom={zoom} pal={pal} showHandles={dragging !== 'furniture'} />}
        {selFurniture && (dragging === 'furniture' || dragging === 'resize' || dragging === null) && (
          <ClearanceLines item={selFurniture} walls={walls} S={S} fmt={fmt} pal={pal} faint={!dragging} />
        )}
        {preview?.kind === 'furniture' && <ClearanceLines item={preview.item} walls={walls} S={S} fmt={fmt} pal={pal} faint={false} />}

        {selOpening && <OpeningDims o={selOpening} walls={walls} S={S} fmt={fmt} pal={pal} />}
        {selWall && !dragging && (() => {
          const m = S(lerp(selWall.a, selWall.b, 0.5))
          const out = perp(norm(sub(selWall.b, selWall.a)))
          return <Pill x={m.x + out.x * 22} y={m.y + out.y * 22} text={fmt(dist(selWall.a, selWall.b))} pal={pal} accent />
        })()}

        {drawRect && <DraftDims a={drawRect[0]} b={drawRect[1]} S={S} fmt={fmt} units={units} pal={pal} />}
        {preview?.kind === 'room' && <DraftDims a={preview.points[0]} b={preview.points[2]} S={S} fmt={fmt} units={units} pal={pal} label={preview.name} />}
        {poly && <PolyDraft poly={poly} cursor={cursor} S={S} fmt={fmt} pal={pal} />}
        {tool === 'room' && !poly && !drawRect && cursor && <Crosshair p={S(cursor)} pal={pal} />}

        {guides.map((g, i) => {
          const a = S(g.axis === 'x' ? { x: g.value, y: g.from } : { x: g.from, y: g.value })
          const b = S(g.axis === 'x' ? { x: g.value, y: g.to } : { x: g.to, y: g.value })
          const ext = 24
          return (
            <line
              key={i}
              x1={g.axis === 'x' ? a.x : a.x - ext}
              y1={g.axis === 'x' ? a.y - ext : a.y}
              x2={g.axis === 'x' ? b.x : b.x + ext}
              y2={g.axis === 'x' ? b.y + ext : b.y}
              stroke={pal.accent}
              strokeWidth={1}
              strokeDasharray="4 3"
              pointerEvents="none"
            />
          )
        })}

        {rotLabel && <Pill x={rotLabel.x + 18} y={rotLabel.y - 18} text={`${Math.round(((rotLabel.deg % 360) + 360) % 360)}°`} pal={pal} accent />}
      </svg>

      {editing && (
        <DimEditor
          editing={editing}
          units={units}
          onDone={(value) => {
            const e = editing
            setEditing(null)
            if (value == null) return
            const m = parseLength(value, units)
            if (m == null || m < 0.1) {
              useStore.getState().toastMsg(`Couldn't read “${value}”. Try something like ${units === 'imperial' ? `12' 6"` : '3.8 m'}`)
              return
            }
            commitFloor((f) => setEdgeLength(f, e.roomId, e.index, m))
          }}
        />
      )}

      {isEmpty && !placing && tool === 'select' && <EmptyState />}
      {hint && <div className="hint" key={hint}>{hint}</div>}
    </div>
  )
}

// ── Pieces ─────────────────────────────────────────────────────────────────
// Memoized so that dragging one thing only re-renders that thing.

const PlanRoom = memo(function PlanRoom({ room, dark, selected, hovered, tool, accent }: { room: Room; dark: boolean; selected: boolean; hovered: boolean; tool: string; accent: string }) {
  const info = kindInfo(room.kind)
  return (
    <polygon
      data-kind="room"
      data-id={room.id}
      points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
      fill={dark ? info.fillDark : info.fill}
      stroke={selected ? accent : 'none'}
      strokeWidth={selected ? 2 : 0}
      {...NS}
      style={{ cursor: tool === 'select' ? (selected ? 'move' : 'pointer') : undefined, filter: hovered && !selected ? 'brightness(0.97)' : undefined }}
    />
  )
})

const PlanItem = memo(function PlanItem({ item, height, hovered, grabbing, tool, accent }: { item: Furniture; height: number; hovered: boolean; grabbing: boolean; tool: string; accent: string }) {
  return (
    <g data-kind="furniture" data-id={item.id} transform={`translate(${item.x} ${item.y}) rotate(${item.rotation})`} style={{ cursor: tool === 'select' ? (grabbing ? 'grabbing' : 'grab') : undefined }}>
      <FurnitureSymbol type={item.type} w={item.width} d={item.depth} color={item.color ?? '#999'} h={height} />
      {hovered && <rect x={-item.width / 2} y={-item.depth / 2} width={item.width} height={item.depth} fill="none" stroke={accent} strokeWidth={1.5} {...NS} pointerEvents="none" />}
    </g>
  )
})

const PlanWall = memo(function PlanWall({ wall: w, index, openings, highlight, tool, color, accent, minWidth }: { wall: Wall; index: number; openings: Opening[]; highlight: boolean; tool: string; color: string; accent: string; minWidth: number }) {
  const vertical = Math.abs(w.a.x - w.b.x) < 1e-6
  const horizontal = Math.abs(w.a.y - w.b.y) < 1e-6
  const spans = useMemo(() => solidSpans(w, openings), [w, openings])
  return (
    <g data-kind="wall" data-index={index} style={{ cursor: tool === 'select' ? (vertical ? 'ew-resize' : horizontal ? 'ns-resize' : 'move') : undefined }}>
      {spans.map(([a, b], k) => (
        <line key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={highlight ? accent : color} strokeWidth={Math.max(w.thickness, minWidth)} />
      ))}
    </g>
  )
})

function Grid({ size, camera, units, pal }: { size: { w: number; h: number }; camera: { cx: number; cy: number; zoom: number }; units: 'imperial' | 'metric'; pal: Palette }) {
  const { w, h } = size
  if (!w || !h) return null
  const minor = units === 'imperial' ? FT : 0.2
  const majorEvery = units === 'imperial' ? 5 : 5
  let step = minor
  let every = majorEvery
  // Coarsen the grid as we zoom out so it never turns into noise.
  while (step * camera.zoom < 7) {
    step *= majorEvery
    every = majorEvery
  }
  const x0 = camera.cx - w / 2 / camera.zoom
  const y0 = camera.cy - h / 2 / camera.zoom
  const x1 = camera.cx + w / 2 / camera.zoom
  const y1 = camera.cy + h / 2 / camera.zoom
  let minorPath = ''
  let majorPath = ''
  const sx = (x: number) => Math.round((x - camera.cx) * camera.zoom + w / 2) + 0.5
  const sy = (y: number) => Math.round((y - camera.cy) * camera.zoom + h / 2) + 0.5
  for (let i = Math.floor(x0 / step); i * step <= x1; i++) {
    const X = sx(i * step)
    if (i % every === 0) majorPath += `M${X},0V${h}`
    else minorPath += `M${X},0V${h}`
  }
  for (let j = Math.floor(y0 / step); j * step <= y1; j++) {
    const Y = sy(j * step)
    if (j % every === 0) majorPath += `M0,${Y}H${w}`
    else minorPath += `M0,${Y}H${w}`
  }
  return (
    <g pointerEvents="none">
      <path d={minorPath} stroke={pal.gridMinor} strokeWidth={1} />
      <path d={majorPath} stroke={pal.gridMajor} strokeWidth={1} />
    </g>
  )
}

function GhostFloor({ floor, walls, pal }: { floor: Floor; walls: Wall[]; pal: Palette }) {
  return (
    <g pointerEvents="none">
      {floor.rooms.map((r) => (
        <polygon key={r.id} points={r.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={pal.ghost} strokeWidth={1} strokeDasharray="5 4" {...NS} />
      ))}
      {walls.flatMap((w) =>
        solidSpans(w, floor.openings).map(([a, b], k) => <line key={`${w.key}-${k}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={pal.ghost} strokeWidth={w.thickness} />),
      )}
    </g>
  )
}

export const OpeningShape = memo(function OpeningShape({ o, thickness, pal, selected, hovered, interactive, zoom, cover }: { o: Opening; thickness: number; pal: Palette; selected: boolean; hovered: boolean; interactive: boolean; zoom: number; cover?: boolean }) {
  const rad = (o.angle * Math.PI) / 180
  const dir = { x: Math.cos(rad), y: Math.sin(rad) }
  const n = { x: -dir.y, y: dir.x }
  const c = { x: o.x, y: o.y }
  const a = add(c, scale(dir, -o.width / 2))
  const b = add(c, scale(dir, o.width / 2))
  const t = thickness
  const swing = o.flip ? { x: -Math.sin(rad), y: Math.cos(rad) } : { x: Math.sin(rad), y: -Math.cos(rad) }
  const hinge = o.hinge ? b : a
  const other = o.hinge ? a : b
  const color = selected || hovered ? pal.accent : pal.wall
  const jamb = (p: Vec2) => {
    const p1 = add(p, scale(n, -t / 2))
    const p2 = add(p, scale(n, t / 2))
    return <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={color} strokeWidth={1.5} {...NS} />
  }
  let detail: ReactNode = null
  if (o.type === 'door') {
    const leafEnd = add(hinge, scale(swing, o.width))
    const toOther = sub(other, hinge)
    const sweep = swing.x * toOther.y - swing.y * toOther.x > 0 ? 1 : 0
    detail = (
      <>
        <line x1={hinge.x} y1={hinge.y} x2={leafEnd.x} y2={leafEnd.y} stroke={color} strokeWidth={2} {...NS} />
        <path d={`M${leafEnd.x},${leafEnd.y} A${o.width},${o.width} 0 0 ${sweep} ${other.x},${other.y}`} fill="none" stroke={color} strokeWidth={1} strokeOpacity={0.55} strokeDasharray="3 2" {...NS} />
      </>
    )
  } else if (o.type === 'window') {
    detail = [-t / 2 + px2(zoom), 0, t / 2 - px2(zoom)].map((k, i) => {
      const p1 = add(a, scale(n, k))
      const p2 = add(b, scale(n, k))
      return <line key={i} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={selected || hovered ? pal.accent : pal.glass} strokeWidth={i === 1 ? 1.5 : 1} {...NS} />
    })
  } else if (o.type === 'slider') {
    const half = o.width / 2 + 0.03
    const panels = [
      [a, add(a, scale(dir, half)), -t / 6],
      [add(b, scale(dir, -half)), b, t / 6],
    ] as const
    detail = panels.map(([p, q, k], i) => {
      const p1 = add(p, scale(n, k))
      const q1 = add(q, scale(n, k))
      return <line key={i} x1={p1.x} y1={p1.y} x2={q1.x} y2={q1.y} stroke={selected || hovered ? pal.accent : pal.glass} strokeWidth={3} {...NS} />
    })
  }
  return (
    <g data-kind={interactive ? 'opening' : undefined} data-id={o.id} style={{ cursor: interactive ? 'grab' : undefined }}>
      {/* A lone preview needs its own gap; placed openings already cut the wall. */}
      {cover && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={pal.paper} strokeWidth={t + 0.01} />}
      {/* Generous transparent hit area. */}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={Math.max(t, 14 / zoom)} />
      {(o.type === 'window' || o.type === 'slider') && jamb(a)}
      {(o.type === 'window' || o.type === 'slider') && jamb(b)}
      {detail}
      {selected && (
        <polygon
          points={[add(a, scale(n, -t / 2 - 3 / zoom)), add(b, scale(n, -t / 2 - 3 / zoom)), add(b, scale(n, t / 2 + 3 / zoom)), add(a, scale(n, t / 2 + 3 / zoom))]
            .map((p) => `${p.x},${p.y}`)
            .join(' ')}
          fill={pal.accentSoft}
          stroke={pal.accent}
          strokeWidth={1.5}
          {...NS}
          pointerEvents="none"
        />
      )}
    </g>
  )
})

const px2 = (zoom: number) => 1.5 / zoom

function RoomLabels({ rooms, furniture, frozen, S, zoom, units, pal, floorCeiling }: { rooms: Room[]; furniture: Furniture[]; frozen: boolean; S: (p: Vec2) => Vec2; zoom: number; units: 'imperial' | 'metric'; pal: Palette; floorCeiling: number }) {
  // Labels steer around furniture, but hold still while something is dragged.
  const stable = useRef(furniture)
  if (!frozen) stable.current = furniture
  const spots = useMemo(() => {
    const obstacles = stable.current.filter((f) => !f.type.startsWith('rug')).map((f) => rectCorners(f, f.width, f.depth, f.rotation))
    return new Map(rooms.map((r) => [r.id, openLabelPoint(r.points, obstacles.filter((o) => o.some((p) => pointInPolygon(p, r.points))))]))
  }, [rooms, stable.current]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <g pointerEvents="none" style={{ userSelect: 'none' }}>
      {rooms.map((r) => (
        <RoomLabel key={r.id} room={r} at={spots.get(r.id)} S={S} zoom={zoom} units={units} pal={pal} halo={pal === PALETTES.dark ? kindInfo(r.kind).fillDark : kindInfo(r.kind).fill} floorCeiling={floorCeiling} />
      ))}
    </g>
  )
}

export function RoomLabel({ room, at, S, zoom, units, pal, halo, floorCeiling }: { room: Room; at?: Vec2; S: (p: Vec2) => Vec2; zoom: number; units: 'imperial' | 'metric'; pal: Palette; halo?: string; floorCeiling?: number }) {
  const center = useMemo(() => labelPoint(room.points), [room.points])
  const lp = at ?? center
  const b = bounds(room.points)
  const wpx = (b.maxX - b.minX) * zoom
  const hpx = (b.maxY - b.minY) * zoom
  if (Math.min(wpx, hpx) < 34) return null
  const p = S(lp)
  const rect = isAxisRect(room.points)
  const sub = rect ? `${formatLength(b.maxX - b.minX, units)} × ${formatLength(b.maxY - b.minY, units)}` : formatArea(polyArea(room.points), units)
  const showSub = Math.min(wpx, hpx) > 64 && wpx > 80
  const nameSize = wpx < 90 ? 11 : 13
  // Long names wrap onto two lines before they get truncated.
  const fitChars = Math.max(4, Math.floor((wpx + 6) / (nameSize * 0.58)))
  let lines = [room.name]
  if (room.name.length > fitChars && room.name.includes(' ')) {
    const words = room.name.split(' ')
    let best = 1
    for (let k = 1; k < words.length; k++) {
      const a = words.slice(0, k).join(' ').length
      const b = words.slice(k).join(' ').length
      if (Math.max(a, b) < Math.max(words.slice(0, best).join(' ').length, words.slice(best).join(' ').length)) best = k
    }
    lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]
  }
  lines = lines.map((l) => truncate(l, fitChars))
  // A halo in the room's own color keeps labels legible over furniture.
  const haloProps = halo ? { stroke: halo, strokeWidth: 4, strokeLinejoin: 'round' as const, paintOrder: 'stroke' as const, strokeOpacity: 0.92 } : {}
  return (
    <g>
      <text x={p.x} y={(showSub ? p.y - 3 : p.y + 4) - (lines.length - 1) * nameSize * 0.55} textAnchor="middle" fontSize={nameSize} fontWeight={600} fill={pal.text} style={{ letterSpacing: '-0.01em' }} {...haloProps}>
        {lines.map((l, i) => (
          <tspan key={i} x={p.x} dy={i ? nameSize * 1.1 : 0}>
            {l}
          </tspan>
        ))}
      </text>
      {showSub && (
        <text x={p.x} y={p.y + 13 + (lines.length - 1) * nameSize * 0.55} textAnchor="middle" fontSize={11} fill={pal.muted} style={{ fontVariantNumeric: 'tabular-nums' }} {...haloProps}>
          {sub}
        </text>
      )}
      {showSub && room.ceilingHeight != null && floorCeiling != null && Math.abs(room.ceilingHeight - floorCeiling) > 0.01 && (
        <text x={p.x} y={p.y + 27 + (lines.length - 1) * nameSize * 0.55} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={pal.muted} style={{ fontVariantNumeric: 'tabular-nums' }} {...haloProps}>
          ↑ {formatLength(room.ceilingHeight, units)} ceiling
        </text>
      )}
    </g>
  )
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

export function Pill({ x, y, text, pal, accent, kind, id, index }: { x: number; y: number; text: string; pal: Palette; accent?: boolean; kind?: string; id?: string; index?: number }) {
  const w = text.length * 6.4 + 14
  return (
    <g data-kind={kind} data-id={id} data-index={index} style={{ cursor: kind ? 'text' : undefined }} pointerEvents={kind ? undefined : 'none'}>
      <rect x={x - w / 2} y={y - 10} width={w} height={20} rx={10} fill={accent ? pal.accent : pal.label} stroke={accent ? 'none' : 'rgba(0,0,0,0.08)'} />
      <text x={x} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill={accent ? '#fff' : pal.labelText} style={{ fontVariantNumeric: 'tabular-nums', userSelect: 'none' }}>
        {text}
      </text>
    </g>
  )
}

function EdgeDims({ room, S, zoom, fmt, pal, interactive, walls }: { room: Room; S: (p: Vec2) => Vec2; zoom: number; fmt: (m: number) => string; pal: Palette; interactive: boolean; walls: Wall[] }) {
  const pts = room.points
  return (
    <g>
      {pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length]
        const L = dist(a, b)
        if (L * zoom < 36) return null
        const d = norm(sub(b, a))
        const out = perp(d)
        const wall = walls.find((w) => segmentsOverlap(w.a, w.b, a, b))
        const off = ((wall?.thickness ?? 0.1) / 2) * zoom + 16
        const sa = add(S(a), scale(out, off))
        const sb = add(S(b), scale(out, off))
        const m = lerp(sa, sb, 0.5)
        const tick = scale(out, 4)
        return (
          <g key={i}>
            <line x1={sa.x} y1={sa.y} x2={sb.x} y2={sb.y} stroke={pal.muted} strokeOpacity={0.6} strokeWidth={1} pointerEvents="none" />
            <line x1={sa.x - tick.x} y1={sa.y - tick.y} x2={sa.x + tick.x} y2={sa.y + tick.y} stroke={pal.muted} strokeWidth={1} pointerEvents="none" />
            <line x1={sb.x - tick.x} y1={sb.y - tick.y} x2={sb.x + tick.x} y2={sb.y + tick.y} stroke={pal.muted} strokeWidth={1} pointerEvents="none" />
            <Pill x={m.x} y={m.y} text={fmt(L)} pal={pal} kind={interactive ? 'dim' : undefined} id={room.id} index={i} />
          </g>
        )
      })}
    </g>
  )
}

function RoomHandles({ room, S, pal }: { room: Room; S: (p: Vec2) => Vec2; pal: Palette }) {
  const pts = room.points
  return (
    <g>
      {pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length]
        const sa = S(a)
        const sb = S(b)
        if (dist(sa, sb) < 40) return null
        const m = lerp(sa, sb, 0.5)
        const ang = toDeg(Math.atan2(sb.y - sa.y, sb.x - sa.x))
        const vertical = Math.abs(sa.x - sb.x) < 0.5
        const horizontal = Math.abs(sa.y - sb.y) < 0.5
        return (
          <g key={`e${i}`} data-kind="edge" data-id={room.id} data-index={i} transform={`translate(${m.x} ${m.y}) rotate(${ang})`} style={{ cursor: vertical ? 'ew-resize' : horizontal ? 'ns-resize' : 'move' }}>
            <rect x={-14} y={-8} width={28} height={16} fill="transparent" />
            <rect x={-10} y={-3} width={20} height={6} rx={3} fill={pal.handle} stroke={pal.accent} strokeWidth={1.5} />
          </g>
        )
      })}
      {pts.map((p, i) => {
        const s = S(p)
        return (
          <g key={`v${i}`} data-kind="vertex" data-id={room.id} data-index={i} style={{ cursor: 'grab' }}>
            <circle cx={s.x} cy={s.y} r={10} fill="transparent" />
            <circle cx={s.x} cy={s.y} r={5} fill={pal.handle} stroke={pal.accent} strokeWidth={1.5} />
          </g>
        )
      })}
    </g>
  )
}

function FurnitureHandles({ item, S, zoom, pal, showHandles }: { item: Furniture; S: (p: Vec2) => Vec2; zoom: number; pal: Palette; showHandles: boolean }) {
  const corners = rectCorners(item, item.width, item.depth, item.rotation).map(S)
  const c = S(item)
  const front = S(add(item, rotate({ x: 0, y: item.depth / 2 }, item.rotation)))
  const u = norm(sub(front, c))
  const rh = add(front, scale(u, 22))
  const big = item.width * zoom > 34 && item.depth * zoom > 34
  const sides: [string, Vec2][] = [
    ['r', { x: item.width / 2, y: 0 }],
    ['l', { x: -item.width / 2, y: 0 }],
    ['b', { x: 0, y: item.depth / 2 }],
    ['t', { x: 0, y: -item.depth / 2 }],
  ]
  return (
    <g>
      <polygon points={corners.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={pal.accent} strokeWidth={1.5} pointerEvents="none" />
      {showHandles && (
        <>
          <line x1={front.x} y1={front.y} x2={rh.x} y2={rh.y} stroke={pal.accent} strokeWidth={1.5} pointerEvents="none" />
          <g data-kind="rotate" data-id={item.id} style={{ cursor: 'grab' }}>
            <circle cx={rh.x} cy={rh.y} r={12} fill="transparent" />
            <circle cx={rh.x} cy={rh.y} r={6} fill={pal.handle} stroke={pal.accent} strokeWidth={1.5} />
            <path d={`M${rh.x - 2.5},${rh.y - 1} a2.8,2.8 0 1 1 1,2.6`} fill="none" stroke={pal.accent} strokeWidth={1.2} />
          </g>
          {big &&
            sides.map(([side, local]) => {
              const p = S(add(item, rotate(local, item.rotation)))
              const horizontalAxis = side === 'l' || side === 'r'
              const ang = item.rotation + (horizontalAxis ? 90 : 0)
              const cursorDeg = ((ang % 180) + 180) % 180
              const cur = cursorDeg < 22.5 || cursorDeg > 157.5 ? 'ns-resize' : cursorDeg < 67.5 ? 'nesw-resize' : cursorDeg < 112.5 ? 'ew-resize' : 'nwse-resize'
              return (
                <g key={side} data-kind="resize" data-id={item.id} data-side={side} transform={`translate(${p.x} ${p.y}) rotate(${ang})`} style={{ cursor: cur }}>
                  <rect x={-10} y={-7} width={20} height={14} fill="transparent" />
                  <rect x={-7} y={-2.5} width={14} height={5} rx={2.5} fill={pal.handle} stroke={pal.accent} strokeWidth={1.5} />
                </g>
              )
            })}
        </>
      )}
    </g>
  )
}

function ClearanceLines({ item, walls, S, fmt, pal, faint }: { item: Furniture; walls: Wall[]; S: (p: Vec2) => Vec2; fmt: (m: number) => string; pal: Palette; faint: boolean }) {
  const cl = clearances(item, walls, faint ? 1.5 : 3)
  return (
    <g pointerEvents="none" opacity={faint ? 0.75 : 1}>
      {cl.map((c, i) => {
        const a = S(c.from)
        const b = S(c.to)
        if (dist(a, b) < 16) return null
        const m = lerp(a, b, 0.5)
        return (
          <g key={i}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={pal.accent} strokeWidth={1} strokeDasharray="3 3" />
            {dist(a, b) > 44 && <Pill x={m.x} y={m.y} text={fmt(c.length)} pal={pal} />}
          </g>
        )
      })}
    </g>
  )
}

function OpeningDims({ o, walls, S, fmt, pal }: { o: Opening; walls: Wall[]; S: (p: Vec2) => Vec2; fmt: (m: number) => string; pal: Palette }) {
  const w = walls.find((x) => isOnWall(o, x))
  if (!w) return null
  const L = dist(w.a, w.b)
  const s = projectT(o, w.a, w.b) * L
  const s0 = s - o.width / 2
  const s1 = s + o.width / 2
  const dir = norm(sub(w.b, w.a))
  const n = perp(dir)
  const at = (k: number) => add(w.a, scale(dir, k))
  const off = (w.thickness / 2) * 1 + 0
  const segs: [number, number][] = [
    [0, s0],
    [s1, L],
  ]
  return (
    <g pointerEvents="none">
      {segs.map(([k0, k1], i) => {
        if (k1 - k0 < 0.05) return null
        const a = S(add(at(k0), scale(n, off)))
        const b = S(add(at(k1), scale(n, off)))
        const push = scale(norm(sub(S(add(at(k0), scale(n, 1))), S(at(k0)))), 18)
        const a2 = add(a, push)
        const b2 = add(b, push)
        const m = lerp(a2, b2, 0.5)
        return (
          <g key={i}>
            <line x1={a2.x} y1={a2.y} x2={b2.x} y2={b2.y} stroke={pal.accent} strokeWidth={1} />
            <line x1={a.x} y1={a.y} x2={a2.x + push.x * 0.3} y2={a2.y + push.y * 0.3} stroke={pal.accent} strokeWidth={1} strokeOpacity={0.5} />
            <line x1={b.x} y1={b.y} x2={b2.x + push.x * 0.3} y2={b2.y + push.y * 0.3} stroke={pal.accent} strokeWidth={1} strokeOpacity={0.5} />
            {dist(a2, b2) > 40 && <Pill x={m.x} y={m.y} text={fmt(k1 - k0)} pal={pal} />}
          </g>
        )
      })}
      {(() => {
        const a = S(add(at(s0), scale(n, -w.thickness / 2)))
        const b = S(add(at(s1), scale(n, -w.thickness / 2)))
        const push = scale(norm(sub(S(add(at(s0), scale(n, -1))), S(at(s0)))), 18)
        const m = lerp(add(a, push), add(b, push), 0.5)
        return <Pill x={m.x} y={m.y} text={fmt(o.width)} pal={pal} accent />
      })()}
    </g>
  )
}

function DraftDims({ a, b, S, fmt, units, pal, label }: { a: Vec2; b: Vec2; S: (p: Vec2) => Vec2; fmt: (m: number) => string; units: 'imperial' | 'metric'; pal: Palette; label?: string }) {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  const top = S({ x: (minX + maxX) / 2, y: minY })
  const left = S({ x: minX, y: (minY + maxY) / 2 })
  const center = S({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 })
  const w = maxX - minX
  const h = maxY - minY
  return (
    <g pointerEvents="none">
      {w > 0.05 && <Pill x={top.x} y={top.y - 16} text={fmt(w)} pal={pal} accent />}
      {h > 0.05 && <Pill x={left.x - 8 - fmt(h).length * 3.2} y={left.y} text={fmt(h)} pal={pal} accent />}
      {w > 0.3 && h > 0.3 && (
        <>
          {label && (
            <text x={center.x} y={center.y - 4} textAnchor="middle" fontSize={13} fontWeight={600} fill={pal.text}>
              {label}
            </text>
          )}
          <text x={center.x} y={center.y + (label ? 12 : 4)} textAnchor="middle" fontSize={11} fill={pal.muted}>
            {formatArea(w * h, units)}
          </text>
        </>
      )}
    </g>
  )
}

function PolyDraft({ poly, cursor, S, fmt, pal }: { poly: Vec2[]; cursor: Vec2 | null; S: (p: Vec2) => Vec2; fmt: (m: number) => string; pal: Palette }) {
  const last = poly[poly.length - 1]
  const first = S(poly[0])
  const closing = cursor && poly.length >= 3 && dist(S(cursor), first) < 12
  return (
    <g pointerEvents="none">
      {poly.map((p, i) => {
        const s = S(p)
        return <circle key={i} cx={s.x} cy={s.y} r={i === 0 ? 6 : 4} fill={i === 0 && closing ? pal.accent : pal.handle} stroke={pal.accent} strokeWidth={1.5} />
      })}
      {cursor && dist(cursor, last) > 0.05 && (() => {
        const m = lerp(S(last), S(cursor), 0.5)
        return <Pill x={m.x} y={m.y - 14} text={fmt(dist(cursor, last))} pal={pal} accent />
      })()}
    </g>
  )
}

function Crosshair({ p, pal }: { p: Vec2; pal: Palette }) {
  return (
    <g pointerEvents="none">
      <circle cx={p.x} cy={p.y} r={4} fill={pal.handle} stroke={pal.accent} strokeWidth={1.5} />
    </g>
  )
}

function DimEditor({ editing, units, onDone }: { editing: { x: number; y: number; value: string }; units: 'imperial' | 'metric'; onDone: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.select()
    })
    return () => cancelAnimationFrame(id)
  }, [])
  const finish = (v: string | null) => {
    if (done.current) return
    done.current = true
    onDone(v)
  }
  return (
    <input
      ref={ref}
      className="dim-editor"
      style={{ left: editing.x, top: editing.y }}
      defaultValue={editing.value}
      placeholder={units === 'imperial' ? `12' 6"` : '3.8 m'}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish((e.target as HTMLInputElement).value)
        if (e.key === 'Escape') finish(null)
        e.stopPropagation()
      }}
      onBlur={(e) => finish(e.target.value)}
    />
  )
}

function hintFor(s: { tool: string; poly: boolean; placing?: Placement; selection?: string; dragging: string | null }) {
  if (s.placing) {
    if (s.placing.kind === 'opening') return 'Drop it on a wall · Esc to cancel'
    if (s.placing.kind === 'room') return 'Drop it next to another room — it snaps into place'
    return 'Near a wall it snaps flush · Shift-click to place several'
  }
  if (s.tool === 'room') {
    if (s.poly) return 'Click to add corners · Click the first corner or press Enter to finish'
    return 'Drag to draw a room · Or click corner by corner for any shape'
  }
  if (s.dragging === 'furniture') return 'Hold Alt to turn off wall snapping'
  if (s.dragging === 'rotate') return 'Hold Shift for any angle'
  if (s.dragging === 'edge' || s.dragging === 'vertex' || s.dragging === 'room') return 'Hold Alt to turn off snapping'
  if (s.selection === 'room') return 'Drag to move · Drag walls to resize · Click a measurement to type it'
  if (s.selection === 'furniture') return 'Drag to move · Q / E to rotate · Delete to remove'
  if (s.selection === 'opening') return 'Drag along the wall · Double-click to flip · Delete to remove'
  if (s.selection === 'wall') return 'Drag to move it · Double-click to add a corner'
  return null
}

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n))
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
}

export type { OpeningType }
