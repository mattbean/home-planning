// The hero's 3D view: a floor built from the app's own 3D pieces (floor
// finishes, wall colors, doors, windows and furniture models), lit as the app
// lights it. An orthographic camera starts straight above the plan at the
// plan's own scale, so the drawing can cross-fade into it, then swings down
// to the app's dollhouse view while the walls grow up around the furniture.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, events, useFrame, useThree } from '@react-three/fiber'
import { Environment, Grid, Lightformer, OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Floor } from '../store/types'
import { bounds } from '../lib/geometry'
import { FT } from '../lib/units'
import { Floor3D } from '../components/three/House3D'

export interface HouseProps {
  floor: Floor
  /** Pixels per meter the plan is drawn at; the camera matches it from above. */
  scale: number
  mode: 'plan' | '3d'
  dark: boolean
  /** Reduced motion: jump between views instead of moving. */
  still: boolean
  /** Called once the camera has arrived at a view. */
  onSettle: (mode: 'plan' | '3d') => void
}

const RAD = Math.PI / 180
/** The app's dollhouse view: from the front left, looking down at 48°. */
const EL_3D = 48 * RAD
const AZ_3D = 32 * RAD
/** Straight down, nudged so "up" on screen stays north as in the plan. */
const EL_PLAN = 89.95 * RAD
const DIST = 80
const LOW = 0.012
const TARGET_Y = 0.9

export default function House(props: HouseProps) {
  return (
    <Canvas
      orthographic
      frameloop="demand"
      shadows
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      // Nothing in the hero is clickable, so skip hit-testing entirely.
      events={(store) => ({ ...events(store), enabled: false })}
      camera={{ near: 0.1, far: 400, zoom: props.scale, position: [0, DIST, 0.01] }}
      onCreated={({ gl }) => {
        // As in the app: neutral tone mapping keeps paint and wood true to their swatches.
        gl.toneMapping = THREE.NeutralToneMapping
        gl.toneMappingExposure = 1.02
      }}
    >
      <Scene {...props} />
    </Canvas>
  )
}

interface View {
  el: number
  az: number
  /** Zoom as a share of the plan's scale. */
  k: number
  /** How far the walls have grown, 0 to 1. */
  rise: number
}

function Scene({ floor, scale, mode, dark, still, onSettle }: HouseProps) {
  const { camera, invalidate } = useThree()
  const eventTarget = useThree((s) => s.events.connected as HTMLElement | undefined)
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const controls = useRef<OrbitControlsImpl>(null)

  const ext = useMemo(() => {
    const b = bounds([...floor.rooms.flatMap((r) => r.points), ...floor.furniture.map((f) => ({ x: f.x, y: f.y }))])
    const top = Math.max(floor.ceilingHeight, ...floor.rooms.map((r) => r.ceilingHeight ?? 0))
    return { b, cx: (b.minX + b.maxX) / 2, cz: (b.minY + b.maxY) / 2, top }
  }, [floor])
  const target = useMemo(() => new THREE.Vector3(ext.cx, TARGET_Y, ext.cz), [ext])

  // In 3D the house is drawn a little smaller than the plan, so the turned
  // footprint and the walls fit the same space.
  const k3d = useMemo(() => {
    const planW = ext.b.maxX - ext.b.minX
    const planH = ext.b.maxY - ext.b.minY
    const { right, up } = basis(EL_3D, AZ_3D)
    let w = 0
    let h = 0
    for (const x of [ext.b.minX, ext.b.maxX])
      for (const z of [ext.b.minY, ext.b.maxY])
        for (const y of [-0.3, ext.top]) {
          const p = new THREE.Vector3(x, y, z).sub(target)
          w = Math.max(w, Math.abs(p.dot(right)) * 2)
          h = Math.max(h, Math.abs(p.dot(up)) * 2)
        }
    return Math.min(planW / w, planH / h) * 1.06
  }, [ext, target])

  const at = (m: 'plan' | '3d'): View => (m === '3d' ? { el: EL_3D, az: AZ_3D, k: k3d, rise: 1 } : { el: EL_PLAN, az: 0, k: 1, rise: 0 })
  const view = useRef<View>(at(still ? mode : 'plan'))
  const [rise, setRise] = useState(view.current.rise)
  const tween = useRef<{ from: View; to: View; start: number; delay: number; dur: number; mode: 'plan' | '3d' } | null>(null)

  const apply = (v: View) => {
    const { back } = basis(v.el, v.az)
    camera.position.copy(target).addScaledVector(back, DIST)
    camera.zoom = scale * v.k
    camera.lookAt(target)
    camera.updateProjectionMatrix()
    if (controls.current) controls.current.target.copy(target)
    setRise(v.rise)
    invalidate()
  }

  // Start from the plan's view (or, with reduced motion, the one asked for).
  useLayoutEffect(() => apply(view.current), []) // eslint-disable-line react-hooks/exhaustive-deps

  // Move to the view asked for, from wherever the camera is now (someone may
  // have turned it).
  useEffect(() => {
    const c = controls.current
    if (c) c.enabled = false
    const from = { ...current(camera, target), k: camera.zoom / scale, rise: view.current.rise }
    const to = at(mode)
    // Turn the short way round.
    to.az = from.az + ((((to.az - from.az) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    if (still) {
      view.current = to
      apply(to)
      if (mode === '3d' && c) c.enabled = true
      onSettle(mode)
      return
    }
    // Going up, hold still a moment while the drawing fades into this view.
    tween.current = { from, to, start: performance.now(), delay: mode === '3d' ? 320 : 0, dur: mode === '3d' ? 1700 : 1300, mode }
    invalidate()
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the scale in step with the page's layout.
  useEffect(() => {
    if (!tween.current) apply(view.current)
  }, [scale]) // eslint-disable-line react-hooks/exhaustive-deps

  // OrbitControls stops the page scrolling on touch; let vertical swipes through.
  useEffect(() => {
    const el = eventTarget ?? gl.domElement
    el.style.touchAction = 'pan-y'
  }, [eventTarget, gl])

  useFrame(() => {
    const tw = tween.current
    if (!tw) return
    invalidate()
    const t = Math.min(1, Math.max(0, (performance.now() - tw.start - tw.delay) / tw.dur))
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
    // Walls grow over the second part of the move up, and sink first on the way down.
    const r = tw.mode === '3d' ? Math.min(1, Math.max(0, (t - 0.2) / 0.8)) : Math.min(1, t / 0.7)
    const re = 1 - Math.pow(1 - r, 2)
    const v: View = {
      el: tw.from.el + (tw.to.el - tw.from.el) * e,
      az: tw.from.az + (tw.to.az - tw.from.az) * e,
      k: tw.from.k + (tw.to.k - tw.from.k) * e,
      rise: tw.from.rise + (tw.to.rise - tw.from.rise) * re,
    }
    view.current = v
    apply(v)
    if (t >= 1) {
      tween.current = null
      view.current = tw.to
      if (tw.mode === '3d' && controls.current) controls.current.enabled = true
      onSettle(tw.mode)
    }
  })

  const s = Math.max(ext.b.maxX - ext.b.minX, ext.b.maxY - ext.b.minY)
  const sun = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(ext.cx, 0, ext.cz)
    return o
  }, [ext])
  // Snap the grid's center to a 5 ft line so its lines meet the plan's.
  const five = 5 * FT
  const gridAt: [number, number, number] = [Math.round(ext.cx / five) * five, -0.149, Math.round(ext.cz / five) * five]

  return (
    <>
      <hemisphereLight args={[dark ? '#cfd6e0' : '#ffffff', dark ? '#3a3632' : '#c9c1b4', 0.85]} />
      <ambientLight intensity={0.18} />
      <primitive object={sun} />
      <directionalLight
        position={[ext.cx - s * 0.55, s * 1.3 + 8, ext.cz + s * 0.8]}
        target={sun}
        intensity={dark ? 1.6 : 2.3}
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

      {/* The page shows through; the ground only catches the house's shadow. */}
      <mesh rotation-x={-Math.PI / 2} position={[ext.cx, -0.15, ext.cz]} receiveShadow>
        <planeGeometry args={[s * 6, s * 6]} />
        <shadowMaterial transparent opacity={dark ? 0.35 : 0.14} />
      </mesh>
      <Grid
        position={gridAt}
        infiniteGrid
        cellSize={FT}
        sectionSize={five}
        cellThickness={0.7}
        sectionThickness={1}
        cellColor={dark ? '#26272b' : '#e3e0da'}
        sectionColor={dark ? '#303136' : '#d6d2ca'}
        // Gone before the canvas's edge, as the drawing's grid paper fades out.
        fadeDistance={Math.min(size.width, size.height) / 2 / scale}
        fadeStrength={1.6}
        fadeFrom={0}
      />

      <Floor3D
        floor={floor}
        below={null}
        elevation={0}
        cut={rise >= 1 ? null : LOW + rise * (ext.top - LOW)}
        ceilings={false}
        selection={null}
        accent="#E5573F"
        interactive={false}
        onSelect={() => {}}
      />

      <OrbitControls ref={controls} enabled={false} enableZoom={false} enablePan={false} enableDamping dampingFactor={0.09} rotateSpeed={0.55} minPolarAngle={0.35} maxPolarAngle={1.3} target={target} />
    </>
  )
}

/** The unit vector from the target toward the camera, and the screen's axes. */
function basis(el: number, az: number) {
  const back = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
  const fwd = back.clone().negate()
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize()
  const up = new THREE.Vector3().crossVectors(right, fwd)
  return { back, right, up }
}

/** Elevation and azimuth of the camera around the target, as `basis` measures them. */
function current(camera: THREE.Camera, target: THREE.Vector3) {
  const d = camera.position.clone().sub(target).normalize()
  return { el: Math.asin(Math.min(1, Math.max(-1, d.y))), az: Math.atan2(-d.x, d.z) }
}
