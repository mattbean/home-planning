import { memo, useCallback, useMemo, useRef, type ReactElement } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import type { Floor, Furniture, Opening, Room, Selection, Vec2 } from '../../store/types'
import { add, norm, perp, pointInPolygon, rectCorners, scale, sub } from '../../lib/geometry'
import { computeWalls, EXTERIOR_WALL, isOnWall, openingsOnWall, roomCeiling, SLAB, wallPieces, type Wall } from '../../lib/walls'
import { DEFAULT_WALL, EXTERIOR_COLOR } from '../../lib/rooms'
import { furnitureHeight } from '../../lib/factory'
import { floorTexture } from './textures'
import { Furniture3D, GEO, material } from './Furniture3D'

const WALL_TOP = '#7C7771'
const TRIM = '#FAF8F4'
const SLAB_EDGE = '#D9D4CC'

/**
 * R3F passes each kind of pointer event through objects that don't handle it,
 * so a wall that only takes clicks would let presses and hovers reach the
 * furniture behind it (grabbing it through the wall). Surfaces stop them.
 */
const stop = (e: ThreeEvent<PointerEvent>) => e.stopPropagation()
const SOLID = { onPointerDown: stop, onPointerOver: stop }

export interface FloorSceneProps {
  floor: Floor
  /** The floor underneath, whose stairs cut a hole through this one. */
  below: Floor | null
  elevation: number
  /** Walls are cut at this height (dollhouse cutaway), or null for full height. */
  cut: number | null
  ceilings: boolean
  selection: Selection
  accent: string
  interactive: boolean
  /** Called with null for a click on a floor that isn't interactive. */
  onSelect: (s: Selection, e: ThreeEvent<MouseEvent>) => void
  onFloorClick?: (p: THREE.Vector3, e: ThreeEvent<MouseEvent>) => void
  onDragStart?: (item: Furniture, e: ThreeEvent<PointerEvent>) => void
}

export const Floor3D = memo(function Floor3D(props: FloorSceneProps) {
  const { floor, below, elevation, cut, ceilings, selection, accent, onDragStart } = props
  const walls = useMemo(() => computeWalls(floor), [floor.rooms, floor.ceilingHeight]) // eslint-disable-line react-hooks/exhaustive-deps
  const stairHoles = useMemo(() => (below ? below.furniture.filter((f) => f.type === 'stairs').map((s) => rectCorners(s, s.width, s.depth, s.rotation)) : []), [below])
  const ownStairs = useMemo(() => floor.furniture.filter((f) => f.type === 'stairs').map((s) => rectCorners(s, s.width, s.depth, s.rotation)), [floor.furniture])

  // Stable handlers (reading the latest props) let every mesh stay memoized,
  // so dragging one chair doesn't re-render the whole house.
  const latest = useRef(props)
  latest.current = props
  const pick = useCallback((sel: Selection, e: ThreeEvent<MouseEvent>, allowInWalk = false) => {
    const { interactive, onFloorClick, onSelect } = latest.current
    // The nearest surface takes the click, even on a floor you aren't editing,
    // so it never lands on something hidden behind it.
    e.stopPropagation()
    if (e.delta > 6) return false
    if (!interactive) {
      onSelect(null, e)
      return false
    }
    // While walking, a click on a wall shouldn't walk you into the next room.
    if (onFloorClick && !allowInWalk) return false
    onSelect(sel, e)
    return true
  }, [])
  const onRoom = useCallback((id: string, e: ThreeEvent<MouseEvent>) => {
    const { interactive, onFloorClick } = latest.current
    if (interactive && onFloorClick && e.delta <= 6) {
      e.stopPropagation()
      onFloorClick(e.point, e)
      return
    }
    pick({ kind: 'room', id }, e)
  }, [pick])
  const onWall = useCallback((id: string, e: ThreeEvent<MouseEvent>) => void pick({ kind: 'wall', id }, e), [pick])
  const onOpening = useCallback((id: string, e: ThreeEvent<MouseEvent>) => void pick({ kind: 'opening', id }, e), [pick])
  const onItem = useCallback((id: string, e: ThreeEvent<MouseEvent>) => void pick({ kind: 'furniture', id }, e, true), [pick])
  const onItemDown = useCallback((item: Furniture, e: ThreeEvent<PointerEvent>) => latest.current.onDragStart?.(item, e), [])

  return (
    <group position={[0, elevation, 0]}>
      {floor.rooms.map((room, i) => (
        <RoomSlab key={room.id} room={room} lift={i * 0.0004} holes={stairHoles} selected={selection?.kind === 'room' && selection.id === room.id} accent={accent} onClick={onRoom} />
      ))}
      {below?.furniture
        .filter((f) => f.type === 'stairs' && floor.rooms.some((r) => rectCorners(f, f.width, f.depth, f.rotation).every((p) => pointInPolygon(p, r.points))))
        .map((f) => <StairRailing key={f.id} stair={f} cut={cut} />)}
      {ceilings &&
        floor.rooms
          .filter((r) => r.kind !== 'outdoor')
          .map((room) => <Ceiling key={room.id} room={room} height={roomCeiling(room, floor)} holes={ownStairs} />)}
      {walls.map((w) => (
        <Wall3D key={w.key} wall={w} openings={floor.openings} cut={cut} selected={selection?.kind === 'wall' && selection.id === w.key} accent={accent} onClick={onWall} />
      ))}
      {floor.openings.map((o) => (
        <Opening3D
          key={o.id}
          o={o}
          wall={walls.find((x) => isOnWall(o, x))}
          cut={cut}
          selected={selection?.kind === 'opening' && selection.id === o.id}
          accent={accent}
          onClick={onOpening}
          hittable={!props.onFloorClick}
        />
      ))}
      {floor.furniture.map((f) => (
        <Furniture3D
          key={f.id}
          item={f}
          height={furnitureHeight(f, floor)}
          elevation={0}
          selected={selection?.kind === 'furniture' && selection.id === f.id}
          accent={accent}
          onSelect={onItem}
          onPointerDown={onItemDown}
          draggable={!!onDragStart}
        />
      ))}
    </group>
  )
})

function shapeFrom(points: Vec2[], holes: Vec2[][]) {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, p.y)))
  for (const h of holes) {
    const inset = h
    if (inset.every((p) => pointInPolygon(p, points))) shape.holes.push(new THREE.Path(inset.map((p) => new THREE.Vector2(p.x, p.y))))
  }
  return shape
}

const RoomSlab = memo(function RoomSlab({ room, lift, holes, selected, accent, onClick }: { room: Room; lift: number; holes: Vec2[][]; selected: boolean; accent: string; onClick: (id: string, e: ThreeEvent<MouseEvent>) => void }) {
  const geo = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(shapeFrom(room.points, holes), { depth: SLAB, bevelEnabled: false })
    g.rotateX(Math.PI / 2)
    return g
  }, [room.points, holes])
  const mats = useMemo(() => {
    const top = new THREE.MeshStandardMaterial({ map: floorTexture(room.finish), roughness: room.finish === 'tile' || room.finish === 'stone' ? 0.45 : 0.7 })
    return [top, material(SLAB_EDGE, { rough: 0.9 })]
  }, [room.finish])
  const overlay = useMemo(() => {
    const g = new THREE.ShapeGeometry(shapeFrom(room.points, holes))
    g.rotateX(Math.PI / 2)
    return g
  }, [room.points, holes])
  return (
    <group position={[0, lift, 0]}>
      <mesh geometry={geo} material={mats} receiveShadow castShadow onClick={(e) => onClick(room.id, e)} {...SOLID} />
      {selected && (
        <mesh geometry={overlay} position={[0, 0.006, 0]} raycast={() => null}>
          <meshBasicMaterial color={accent} transparent opacity={0.13} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
})

function Ceiling({ room, height, holes }: { room: Room; height: number; holes: Vec2[][] }) {
  const geo = useMemo(() => {
    const g = new THREE.ShapeGeometry(shapeFrom(room.points, holes))
    // Plan (x, y) → world (x, z), with the face pointing down into the room.
    g.rotateX(Math.PI / 2)
    return g
  }, [room.points, holes])
  return (
    <mesh geometry={geo} position={[0, height - 0.002, 0]} raycast={() => null}>
      <meshStandardMaterial color="#FBFAF7" roughness={0.95} side={THREE.DoubleSide} />
    </mesh>
  )
}

const wallTopMats = new Map<string, THREE.Material[]>()
function wallMats(side: string, top: string) {
  const key = `${side}|${top}`
  let m = wallTopMats.get(key)
  if (!m) {
    const s = material(side, { rough: 0.92 })
    const t = material(top, { rough: 0.9 })
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z.
    m = [s, s, t, s, s, s]
    wallTopMats.set(key, m)
  }
  return m
}

const Wall3D = memo(function Wall3D({ wall, openings, cut, selected, accent, onClick }: { wall: Wall; openings: Opening[]; cut: number | null; selected: boolean; accent: string; onClick: (key: string, e: ThreeEvent<MouseEvent>) => void }) {
  const d = norm(sub(wall.b, wall.a))
  const n = perp(d)
  const L = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y)
  const rotY = -Math.atan2(d.y, d.x)
  const t = wall.thickness
  const pieces = wallPieces(wall, openingsOnWall(wall, openings))
    .map((p) => (cut == null ? p : { ...p, z1: Math.min(p.z1, cut) }))
    .filter((p) => p.z1 - p.z0 > 0.005)
  const top = cut == null ? wall.height : Math.min(wall.height, cut)
  const leftColor = wall.left ? wall.left.wallColor ?? DEFAULT_WALL : null
  const rightColor = wall.right ? wall.right.wallColor ?? DEFAULT_WALL : null

  return (
    <group>
      {pieces.map((p, i) => {
        const e0 = p.s0 < 1e-4 ? t / 2 : 0
        const e1 = p.s1 > L - 1e-4 ? t / 2 : 0
        const s0 = p.s0 - e0
        const s1 = p.s1 + e1
        const mid = add(wall.a, scale(d, (s0 + s1) / 2))
        const isTop = Math.abs(p.z1 - top) < 1e-4
        return (
          <group key={i}>
            <mesh
              onClick={(e) => onClick(wall.key, e)}
              {...SOLID}
              geometry={GEO.box}
              material={selected ? wallMats(accent, accent) : wallMats(EXTERIOR_COLOR, isTop ? WALL_TOP : EXTERIOR_COLOR)}
              position={[mid.x, (p.z0 + p.z1) / 2, mid.y]}
              rotation={[0, rotY, 0]}
              scale={[s1 - s0, p.z1 - p.z0, t]}
              castShadow
              receiveShadow
            />
            {([
              [leftColor, 1],
              [rightColor, -1],
            ] as const).map(([color, sign]) => {
              if (!color) return null
              const pm = add(add(wall.a, scale(d, (p.s0 + p.s1) / 2)), scale(n, sign * (t / 2 + 0.0015)))
              return (
                <mesh
                  key={sign}
                  geometry={GEO.box}
                  material={material(selected ? accent : color, { rough: 0.95 })}
                  position={[pm.x, (p.z0 + p.z1) / 2, pm.y]}
                  rotation={[0, rotY, 0]}
                  scale={[p.s1 - p.s0, p.z1 - p.z0, 0.003]}
                  receiveShadow
                  raycast={() => null}
                />
              )
            })}
          </group>
        )
      })}
    </group>
  )
})

const GLASS = { color: '#CFE3EE', opacity: 0.28, rough: 0.05, metal: 0.1 }

const Opening3D = memo(function Opening3D({ o, wall, cut, selected, accent, onClick, hittable }: { o: Opening; wall?: Wall; cut: number | null; selected: boolean; accent: string; onClick: (id: string, e: ThreeEvent<MouseEvent>) => void; hittable: boolean }) {
  const t = wall?.thickness ?? EXTERIOR_WALL
  const rad = (o.angle * Math.PI) / 180
  const dir = { x: Math.cos(rad), y: Math.sin(rad) }
  const rotY = -rad
  const clip = (z: number) => (cut == null ? z : Math.min(z, cut))
  const top = clip(o.sill + o.height)
  const bottom = o.sill
  const hVis = top - bottom
  const trimMat = material(TRIM, { rough: 0.6 })
  const parts: ReactElement[] = []
  const k = (key: string) => `${o.id}-${key}`
  const w = o.width

  // Frame trim, proud of both faces.
  const fw = 0.05
  const depth = t + 0.025
  if (hVis > 0.01) {
    for (const side of [-1, 1]) {
      const p = add(o, scale(dir, side * (w / 2 - fw / 2 + 0.005)))
      parts.push(<mesh key={k(`j${side}`)} geometry={GEO.box} material={trimMat} position={[p.x, bottom + hVis / 2, p.y]} rotation={[0, rotY, 0]} scale={[fw, hVis, depth]} castShadow />)
    }
    if (cut == null || o.sill + o.height <= cut)
      parts.push(<mesh key={k('head')} geometry={GEO.box} material={trimMat} position={[o.x, top - fw / 2, o.y]} rotation={[0, rotY, 0]} scale={[w, fw, depth]} castShadow />)
  }

  if (o.type === 'window' && hVis > 0.01) {
    parts.push(<mesh key={k('sill')} geometry={GEO.box} material={trimMat} position={[o.x, bottom + 0.015, o.y]} rotation={[0, rotY, 0]} scale={[w + 0.08, 0.03, t + 0.07]} castShadow />)
    parts.push(
      <mesh key={k('glass')} geometry={GEO.box} material={material(GLASS.color, GLASS)} position={[o.x, bottom + hVis / 2, o.y]} rotation={[0, rotY, 0]} scale={[w - 0.08, Math.max(0.01, hVis - 0.06), 0.012]} />,
    )
    if (w > 0.9)
      parts.push(<mesh key={k('mull')} geometry={GEO.box} material={trimMat} position={[o.x, bottom + hVis / 2, o.y]} rotation={[0, rotY, 0]} scale={[0.035, hVis, 0.05]} castShadow />)
  }

  if (o.type === 'slider' && hVis > 0.01) {
    const half = w / 2 + 0.03
    for (const side of [-1, 1]) {
      const c = add(add(o, scale(dir, side * (w / 4 - 0.0))), scale({ x: -dir.y, y: dir.x }, side * t * 0.15))
      parts.push(<mesh key={k(`p${side}`)} geometry={GEO.box} material={material(GLASS.color, GLASS)} position={[c.x, bottom + hVis / 2, c.y]} rotation={[0, rotY, 0]} scale={[half - 0.06, hVis - 0.06, 0.012]} />)
      parts.push(<mesh key={k(`pf${side}`)} geometry={GEO.box} material={material('#3A3C3F', { rough: 0.5 })} position={[c.x, bottom + hVis / 2, c.y]} rotation={[0, rotY, 0]} scale={[0.035, hVis - 0.04, 0.03]} castShadow />)
    }
  }

  if (o.type === 'door' && hVis > 0.01) {
    const swing = o.flip ? { x: -Math.sin(rad), y: Math.cos(rad) } : { x: Math.sin(rad), y: -Math.cos(rad) }
    const hingeEnd = o.hinge ? 1 : -1
    const hinge = add(add(o, scale(dir, hingeEnd * (w / 2 - fw))), scale(swing, t / 2))
    const leafW = w - fw * 2
    const center = add(hinge, scale(swing, leafW / 2))
    const leafRot = -Math.atan2(swing.y, swing.x)
    const exterior = wall?.exterior ?? false
    const color = exterior ? '#40505F' : '#F3F0EA'
    parts.push(
      <mesh key={k('leaf')} geometry={GEO.box} material={material(color, { rough: 0.55 })} position={[center.x, bottom + hVis / 2, center.y]} rotation={[0, leafRot, 0]} scale={[leafW, hVis - 0.01, 0.04]} castShadow receiveShadow />,
    )
    const knob = add(hinge, scale(swing, leafW - 0.07))
    if (hVis > 1)
      parts.push(<mesh key={k('knob')} geometry={GEO.sphere} material={material('#C9A86A', { metal: 0.8, rough: 0.3 })} position={[knob.x - dir.x * hingeEnd * 0.035, 0.95, knob.y - dir.y * hingeEnd * 0.035]} scale={[0.055, 0.055, 0.055]} />)
  }

  // Invisible hit box so doors and windows can be clicked in 3D (but not
  // while walking, where a click on a doorway should walk through it).
  if (hittable)
    parts.push(
      <mesh key={k('hit')} geometry={GEO.box} position={[o.x, bottom + Math.max(0.2, hVis) / 2, o.y]} rotation={[0, rotY, 0]} scale={[w, Math.max(0.2, hVis), t + 0.04]} onClick={(e) => onClick(o.id, e)} {...SOLID} visible={false} />,
    )

  if (selected)
    parts.push(
      <lineSegments key={k('sel')} position={[o.x, bottom + Math.max(0.2, hVis) / 2, o.y]} rotation={[0, rotY, 0]} scale={[w + 0.04, Math.max(0.2, hVis) + 0.04, t + 0.08]} raycast={() => null}>
        <edgesGeometry args={[new THREE.BoxGeometry(1, 1, 1)]} />
        <lineBasicMaterial color={accent} depthTest={false} transparent />
      </lineSegments>,
    )

  return <group>{parts}</group>
})

/**
 * A glass-and-oak guard around a stair opening on the floor above, leaving the
 * top of the flight open to step off.
 */
const StairRailing = memo(function StairRailing({ stair, cut }: { stair: Furniture; cut: number | null }) {
  const h = cut == null ? 0.95 : Math.min(0.95, cut)
  const { width: w, depth: d } = stair
  const rot = (-stair.rotation * Math.PI) / 180
  const wood = material('#A67D58', { rough: 0.6 })
  const glass = material('#CFE3EE', { opacity: 0.22, rough: 0.05, metal: 0.1 })
  // Local segments: both sides and the far (bottom-of-flight) end.
  const segs: [number, number, number, number][] = [
    [-w / 2, -d / 2, -w / 2, d / 2],
    [w / 2, -d / 2, w / 2, d / 2],
    [-w / 2, d / 2, w / 2, d / 2],
  ]
  return (
    <group position={[stair.x, 0, stair.y]} rotation={[0, rot, 0]}>
      {segs.map(([x1, z1, x2, z2], i) => {
        const len = Math.hypot(x2 - x1, z2 - z1)
        const cx = (x1 + x2) / 2
        const cz = (z1 + z2) / 2
        const ry = -Math.atan2(z2 - z1, x2 - x1)
        return (
          <group key={i} position={[cx, 0, cz]} rotation={[0, ry, 0]}>
            <mesh geometry={GEO.box} material={glass} position={[0, h / 2, 0]} scale={[len, h - 0.06, 0.012]} raycast={() => null} />
            <mesh geometry={GEO.box} material={wood} position={[0, h - 0.025, 0]} scale={[len + 0.05, 0.05, 0.06]} castShadow raycast={() => null} />
          </group>
        )
      })}
    </group>
  )
})
