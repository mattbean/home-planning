import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { Box as BoxIcon, Footprints, Layers, Scissors, Crosshair, X } from 'lucide-react'
import type { Opening, Room, Selection, Vec2 } from '../../store/types'
import { useStore } from '../../store/store'
import { bounds, distToSegment, labelPoint, pointInPolygon } from '../../lib/geometry'
import { computeWalls, floorElevations, SLAB } from '../../lib/walls'
import { usePalette, useTheme } from '../../lib/theme'
import { computePlacement, commitPlacement, type Preview } from '../../lib/placement'
import { Floor3D } from './House3D'
import { Furniture3D } from './Furniture3D'
import { view3dApi } from './view3dApi'

const EYE = 1.6

export function Scene3D() {
  const walk = useStore((s) => s.walk)
  const showAll = useStore((s) => s.showAllFloors)
  const cutaway = useStore((s) => s.cutaway)
  const set = useStore((s) => s.set)
  const theme = useTheme()
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    view3dApi.el = wrapRef.current
    return () => {
      view3dApi.el = null
    }
  }, [])

  return (
    <div className="scene3d" ref={wrapRef} data-testid="scene3d">
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        onCreated={({ gl }) => {
          // Neutral tone mapping keeps paint and wood colors true to their swatches.
          gl.toneMapping = THREE.NeutralToneMapping
          gl.toneMappingExposure = 1.02
        }}
        camera={{ fov: 42, near: 0.1, far: 800, position: [20, 18, 26] }}
        onPointerMissed={(e) => {
          if (e.type === 'click' && !useStore.getState().walk) useStore.getState().select(null)
        }}
      >
        <color attach="background" args={[theme === 'dark' ? '#1D1F23' : '#EEF0F1']} />
        <SceneContents />
      </Canvas>

      <div className="scene-toolbar">
        <div className="seg small" role="tablist" aria-label="3D mode">
          <button className={!walk ? 'on' : ''} onClick={() => set({ walk: false })} title="Orbit around the house">
            <BoxIcon size={15} /> <span className="lbl">Dollhouse</span>
          </button>
          <button className={walk ? 'on' : ''} onClick={() => set({ walk: true })} title="Walk through at eye level">
            <Footprints size={15} /> <span className="lbl">Walk</span>
          </button>
        </div>
        {!walk && (
          <>
            <button className={`chip ${showAll ? 'on' : ''}`} onClick={() => set({ showAllFloors: !showAll })} title="Show the floors above the one you're editing">
              <Layers size={15} /> <span className="lbl">All floors</span>
            </button>
            <button className={`chip ${cutaway ? 'on' : ''}`} onClick={() => set({ cutaway: !cutaway })} title="Cut the walls down to see furniture layouts">
              <Scissors size={15} /> <span className="lbl">Cutaway</span>
            </button>
            <button className="chip icon" onClick={() => window.dispatchEvent(new CustomEvent('hp:frame3d'))} title="Recenter view">
              <Crosshair size={15} />
            </button>
          </>
        )}
      </div>
      {walk && (
        <div className="walk-hint">
          <span>Drag to look · W A S D to move · Click the floor to walk there</span>
          <button className="chip icon" onClick={() => set({ walk: false })} title="Exit walk mode (Esc)">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}

function SceneContents() {
  const project = useStore((s) => s.project)
  const floorId = useStore((s) => s.floorId)
  const selection = useStore((s) => s.selection)
  const walk = useStore((s) => s.walk)
  const showAll = useStore((s) => s.showAllFloors)
  const cutaway = useStore((s) => s.cutaway)
  const placing = useStore((s) => s.placing)
  const pal = usePalette()
  const theme = useTheme()
  const elevations = useMemo(() => floorElevations(project.floors), [project.floors])
  const activeIndex = Math.max(0, project.floors.findIndex((f) => f.id === floorId))
  const activeFloor = project.floors[activeIndex]
  const { camera, gl } = useThree()

  const extents = useMemo(() => {
    const pts = project.floors.flatMap((f) => f.rooms.flatMap((r) => r.points))
    if (!pts.length) return { cx: 6, cz: 4.5, size: 12, w: 12, d: 9 }
    const b = bounds(pts)
    const w = Math.max(4, b.maxX - b.minX)
    const d = Math.max(4, b.maxY - b.minY)
    return { cx: (b.minX + b.maxX) / 2, cz: (b.minY + b.maxY) / 2, size: Math.max(w, d), w, d }
  }, [project.floors])

  const select = (s: Selection) => useStore.getState().select(s)

  // Raycast helper so the library can drop items straight into 3D.
  useEffect(() => {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevations[activeIndex])
    const ray = new THREE.Raycaster()
    view3dApi.worldAt = (clientX: number, clientY: number): Vec2 | null => {
      const r = gl.domElement.getBoundingClientRect()
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      const hit = new THREE.Vector3()
      if (!ray.ray.intersectPlane(plane, hit)) return null
      return { x: hit.x, y: hit.z }
    }
    view3dApi.drop = (clientX, clientY) => {
      const st = useStore.getState()
      const p = view3dApi.worldAt?.(clientX, clientY)
      if (!st.placing || !p) return false
      const pv = computePlacement(st.placing.payload, p, placementCtx())
      st.setPlacing(null)
      return commitPlacement(pv)
    }
  }, [camera, gl, elevations, activeIndex])

  const [preview, setPreview] = useState<Preview>(null)
  useEffect(() => {
    if (!placing || !view3dApi.el) return setPreview(null)
    const r = view3dApi.el.getBoundingClientRect()
    if (placing.x < r.left || placing.x > r.right || placing.y < r.top || placing.y > r.bottom) return setPreview(null)
    const p = view3dApi.worldAt?.(placing.x, placing.y)
    setPreview(p ? computePlacement(placing.payload, p, placementCtx()) : null)
  }, [placing])

  const visible = project.floors
    .map((f, i) => ({ f, i }))
    .filter(({ i }) => walk || showAll || i <= activeIndex)

  const sunTarget = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(extents.cx, 0, extents.cz)
    return o
  }, [extents])

  const s = extents.size
  return (
    <>
      <hemisphereLight args={[theme === 'dark' ? '#cfd6e0' : '#ffffff', theme === 'dark' ? '#3a3632' : '#c9c1b4', walk ? 1.1 : 0.85]} />
      <ambientLight intensity={walk ? 0.5 : 0.18} />
      <primitive object={sunTarget} />
      <directionalLight
        position={[extents.cx - s * 0.55, s * 1.3 + 8, extents.cz + s * 0.8]}
        target={sunTarget}
        intensity={theme === 'dark' ? 1.6 : 2.3}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-s}
        shadow-camera-right={s}
        shadow-camera-top={s}
        shadow-camera-bottom={-s}
        shadow-camera-near={0.5}
        shadow-camera-far={s * 5 + 40}
      />
      <Environment resolution={128} frames={1}>
        <Lightformer intensity={1.4} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} color="#ffffff" />
        <Lightformer intensity={0.6} position={[-6, 2, 4]} scale={[8, 3, 1]} color="#fff3e6" />
        <Lightformer intensity={0.5} position={[6, 2, -4]} scale={[8, 3, 1]} color="#e6f0ff" />
      </Environment>
      <fog attach="fog" args={[theme === 'dark' ? '#1D1F23' : '#EEF0F1', s * 3 + 30, s * 7 + 90]} />

      <mesh rotation-x={-Math.PI / 2} position={[extents.cx, -0.15, extents.cz]} receiveShadow onClick={(e) => e.delta < 6 && !walk && select(null)}>
        <circleGeometry args={[Math.max(60, s * 6), 64]} />
        <meshStandardMaterial color={theme === 'dark' ? '#2A2C30' : '#E6E3DC'} roughness={1} />
      </mesh>

      {visible.map(({ f, i }) => (
        <Floor3D
          key={f.id}
          floor={f}
          below={i > 0 ? project.floors[i - 1] : null}
          elevation={elevations[i]}
          cut={!walk && cutaway && i === activeIndex ? 1.05 : null}
          ceilings={walk}
          selection={f.id === floorId ? selection : null}
          accent={pal.accent}
          interactive={f.id === floorId}
          onSelect={(sel) => select(sel)}
          onFloorClick={walk && f.id === floorId ? (p) => window.dispatchEvent(new CustomEvent('hp:walkto', { detail: p })) : undefined}
        />
      ))}

      {preview?.kind === 'furniture' && (
        <Furniture3D item={preview.item} height={preview.item.height} elevation={elevations[activeIndex] + 0.002} ghost />
      )}
      {preview?.kind === 'room' && <RoomPreview points={preview.points} elevation={elevations[activeIndex]} height={activeFloor.ceilingHeight} color={pal.accent} />}

      {walk ? (
        <WalkControls elevation={elevations[activeIndex]} />
      ) : (
        <OrbitRig extents={extents} elevation={elevations[activeIndex]} />
      )}
    </>
  )
}

function placementCtx() {
  const st = useStore.getState()
  const idx = Math.max(0, st.project.floors.findIndex((f) => f.id === st.floorId))
  const floor = st.project.floors[idx]
  return { floor, below: idx > 0 ? st.project.floors[idx - 1] : null, walls: computeWalls(floor), units: st.project.units, zoom: 40, alt: false }
}

function RoomPreview({ points, elevation, height, color }: { points: Vec2[]; elevation: number; height: number; color: string }) {
  const geo = useMemo(() => {
    const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, p.y)))
    const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false })
    g.rotateX(-Math.PI / 2)
    return g
  }, [points, height])
  return (
    <mesh geometry={geo} position={[0, elevation, 0]} raycast={() => null}>
      <meshStandardMaterial color={color} transparent opacity={0.18} depthWrite={false} />
    </mesh>
  )
}

/** Orbit camera that frames the house and glides between floors. */
function OrbitRig({ extents, elevation }: { extents: Extents; elevation: number }) {
  const controls = useRef<OrbitControlsImpl>(null)
  const { camera } = useThree()
  const targetY = useRef(elevation + 1)
  const framed = useRef(false)

  const size = useThree((s) => s.size)
  const frame = () => {
    const c = controls.current
    if (!c) return
    const y = elevation + 1
    c.target.set(extents.cx, y, extents.cz)
    camera.position.copy(framePosition(extents, y, size.width / Math.max(1, size.height)))
    targetY.current = y
    c.update()
  }

  useEffect(() => {
    // Restore the orbit view we left when walking, otherwise frame the house.
    const saved = savedOrbit.current
    if (saved && controls.current) {
      camera.position.copy(saved.pos)
      controls.current.target.copy(saved.target)
      ;(camera as THREE.PerspectiveCamera).fov = 42
      camera.updateProjectionMatrix()
      controls.current.update()
      framed.current = true
    } else if (!framed.current) {
      ;(camera as THREE.PerspectiveCamera).fov = 42
      camera.updateProjectionMatrix()
      frame()
      framed.current = true
    }
    const onFrame = () => {
      touched.current = false
      frame()
    }
    window.addEventListener('hp:frame3d', onFrame)
    return () => {
      window.removeEventListener('hp:frame3d', onFrame)
      if (controls.current) savedOrbit.current = { pos: camera.position.clone(), target: controls.current.target.clone() }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const fitNonce = useStore((s) => s.fitNonce)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    touched.current = false
    frame()
  }, [fitNonce, extents.size > 6]) // eslint-disable-line react-hooks/exhaustive-deps

  // Until the user takes the camera, keep the house framed as the pane resizes.
  const touched = useRef(false)
  useEffect(() => {
    const c = controls.current
    if (!c) return
    const onStart = () => (touched.current = true)
    c.addEventListener('start', onStart)
    return () => c.removeEventListener('start', onStart)
  }, [])
  useEffect(() => {
    if (!touched.current && !savedOrbit.current) frame()
  }, [size.width, size.height]) // eslint-disable-line react-hooks/exhaustive-deps

  // Glide the orbit target to the active floor.
  useEffect(() => {
    targetY.current = elevation + 1
  }, [elevation])

  useFrame(() => {
    const c = controls.current
    if (!c) return
    const dy = targetY.current - c.target.y
    if (Math.abs(dy) > 0.001) {
      const step = dy * 0.12
      c.target.y += step
      camera.position.y += step
      c.update()
    }
  })

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.09}
      minDistance={2}
      maxDistance={Math.max(80, extents.size * 6)}
      maxPolarAngle={Math.PI / 2 - 0.04}
      screenSpacePanning
      zoomToCursor
      target={[extents.cx, elevation + 1, extents.cz]}
    />
  )
}

interface Extents {
  cx: number
  cz: number
  size: number
  w: number
  d: number
}

/** A three-quarter view from the front-left that fits the whole footprint. */
function framePosition(e: Extents, targetY: number, aspect: number) {
  const el = (50 * Math.PI) / 180
  const v = (42 * Math.PI) / 180
  const h = 2 * Math.atan(Math.tan(v / 2) * aspect)
  // Half-extents of the house as seen on screen.
  const rw = Math.hypot(e.w, e.d) / 2 + 0.6
  const rv = rw * Math.sin(el) + 1.6 * Math.cos(el)
  const dist = Math.max(rw / Math.tan(h / 2), rv / Math.tan(v / 2)) * 1.12
  const az = (32 * Math.PI) / 180
  return new THREE.Vector3(e.cx - Math.sin(az) * Math.cos(el) * dist, targetY + Math.sin(el) * dist, e.cz + Math.cos(az) * Math.cos(el) * dist)
}

const savedOrbit: { current: { pos: THREE.Vector3; target: THREE.Vector3 } | null } = { current: null }

/** First-person walking: drag to look, WASD / arrows to move, click to go. */
function WalkControls({ elevation }: { elevation: number }) {
  const { camera, gl } = useThree()
  const st = useRef({ yaw: 0, pitch: -0.05, keys: new Set<string>(), goal: null as THREE.Vector3 | null, dragging: false, lx: 0, ly: 0 })

  useEffect(() => {
    const s = st.current
    const pc = camera as THREE.PerspectiveCamera
    // Keep a comfortable ~80° horizontal view even in a tall, narrow pane.
    const aspect = gl.domElement.clientWidth / Math.max(1, gl.domElement.clientHeight)
    pc.fov = Math.max(58, Math.min(84, (2 * Math.atan(Math.tan((80 * Math.PI) / 360) / aspect) * 180) / Math.PI))
    pc.updateProjectionMatrix()
    // Start in the selected room, or the biggest room on this floor.
    const state = useStore.getState()
    const floor = state.project.floors.find((f) => f.id === state.floorId)!
    const indoor = floor.rooms.filter((r) => r.kind !== 'outdoor')
    const sel = state.selection?.kind === 'room' ? indoor.find((r) => r.id === state.selection!.id) : undefined
    const room = sel ?? [...indoor].sort((a, b) => area(b.points) - area(a.points))[0]
    const start = room ? walkStart(room, floor.openings) : { p: { x: 0, y: 0 }, yaw: 0 }
    camera.position.set(start.p.x, elevation + EYE, start.p.y)
    s.yaw = start.yaw
    s.pitch = -0.08
    s.goal = null

    const el = gl.domElement
    const down = (e: PointerEvent) => {
      s.dragging = true
      s.lx = e.clientX
      s.ly = e.clientY
    }
    const move = (e: PointerEvent) => {
      if (!s.dragging) return
      s.yaw -= (e.clientX - s.lx) * 0.0045
      s.pitch = Math.max(-1.3, Math.min(1.3, s.pitch - (e.clientY - s.ly) * 0.0045))
      s.lx = e.clientX
      s.ly = e.clientY
      s.goal = null
    }
    const up = () => (s.dragging = false)
    const keyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      if (e.key === 'Escape') useStore.getState().set({ walk: false })
      const k = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        s.keys.add(k)
        s.goal = null
        e.preventDefault()
      }
    }
    const keyUp = (e: KeyboardEvent) => s.keys.delete(e.key.toLowerCase())
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const f = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw))
      camera.position.addScaledVector(f, -e.deltaY * 0.004)
    }
    const walkTo = (e: Event) => {
      const p = (e as CustomEvent<THREE.Vector3>).detail
      s.goal = new THREE.Vector3(p.x, elevation + EYE, p.z)
    }
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('hp:walkto', walkTo)
    return () => {
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('hp:walkto', walkTo)
    }
  }, [elevation]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, dt) => {
    const s = st.current
    const k = s.keys
    const speed = (k.has('shift') ? 4.2 : 2.1) * Math.min(dt, 0.05)
    const fwd = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw))
    const right = new THREE.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw))
    if (k.has('w') || k.has('arrowup')) camera.position.addScaledVector(fwd, speed)
    if (k.has('s') || k.has('arrowdown')) camera.position.addScaledVector(fwd, -speed)
    if (k.has('a')) camera.position.addScaledVector(right, -speed)
    if (k.has('d')) camera.position.addScaledVector(right, speed)
    if (k.has('arrowleft')) s.yaw += 1.6 * Math.min(dt, 0.05)
    if (k.has('arrowright')) s.yaw -= 1.6 * Math.min(dt, 0.05)
    if (s.goal) {
      const d = s.goal.clone().sub(camera.position)
      if (d.length() < 0.03) s.goal = null
      else {
        camera.position.addScaledVector(d, Math.min(1, dt * 3.2))
        // Turn toward where we're heading.
        const want = Math.atan2(-d.x, -d.z)
        let diff = want - s.yaw
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        if (d.length() > 0.4) s.yaw += diff * Math.min(1, dt * 2.5)
      }
    }
    camera.position.y += (elevation + EYE - camera.position.y) * Math.min(1, dt * 6)
    camera.rotation.set(s.pitch, s.yaw, 0, 'YXZ')
  })

  return <Headlamp />
}

/** A soft light that travels with the walker so interiors never feel dark. */
function Headlamp() {
  const ref = useRef<THREE.PointLight>(null)
  const { camera } = useThree()
  useFrame(() => ref.current?.position.copy(camera.position))
  return <pointLight ref={ref} intensity={6} distance={9} decay={1.6} color="#fff6ea" />
}

/**
 * Step into the room through its door and look across it, the way you'd
 * see it walking in. Falls back to the middle of the room.
 */
function walkStart(room: Room, openings: Opening[]): { p: Vec2; yaw: number } {
  const c = labelPoint(room.points)
  const doors = openings.filter((o) => o.type !== 'window' && room.points.some((a, i) => {
    const b = room.points[(i + 1) % room.points.length]
    return distToSegment(o, a, b) < 0.05
  }))
  const yawTo = (from: Vec2, to: Vec2) => Math.atan2(-(to.x - from.x), -(to.y - from.y))
  if (doors.length) {
    const d = [...doors].sort((a, b) => b.width - a.width)[0]
    const r = (d.angle * Math.PI) / 180
    let n = { x: -Math.sin(r), y: Math.cos(r) }
    // Point the normal into the room.
    if (!pointInPolygon({ x: d.x + n.x * 0.3, y: d.y + n.y * 0.3 }, room.points)) n = { x: -n.x, y: -n.y }
    const p = { x: d.x + n.x * 0.7, y: d.y + n.y * 0.7 }
    return { p, yaw: yawTo(p, c) }
  }
  // No door: stand back from the far side, facing the middle.
  const b = bounds(room.points)
  const p = { x: c.x, y: Math.min(b.maxY - 0.6, c.y + (b.maxY - b.minY) * 0.35) }
  return { p: pointInPolygon(p, room.points) ? p : c, yaw: yawTo(p, c) || 0 }
}

function area(pts: Vec2[]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return Math.abs(a / 2)
}

export { SLAB }
