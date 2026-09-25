import { memo, useMemo } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import type { Furniture } from '../../store/types'
import { partsFor, type Part } from '../../lib/catalog'

// Unit primitives shared by every part; each mesh just scales one of these.
export const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 28),
  cone: new THREE.CylinderGeometry(0.34, 0.5, 1, 28, 1, true),
  sphere: new THREE.SphereGeometry(0.5, 24, 16),
}

const materials = new Map<string, THREE.MeshStandardMaterial>()

export function material(color: string, opts: { metal?: number; rough?: number; opacity?: number; glow?: boolean } = {}) {
  const key = `${color}|${opts.metal ?? 0}|${opts.rough ?? 0.75}|${opts.opacity ?? 1}|${opts.glow ? 1 : 0}`
  let m = materials.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      metalness: opts.metal ?? 0,
      roughness: opts.rough ?? 0.75,
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
      side: opts.glow ? THREE.DoubleSide : THREE.FrontSide,
      ...(opts.glow ? { emissive: new THREE.Color(color), emissiveIntensity: 0.35 } : {}),
      depthWrite: (opts.opacity ?? 1) >= 1,
    })
    materials.set(key, m)
  }
  return m
}

interface Props {
  item: Furniture
  height: number
  elevation: number
  selected?: boolean
  ghost?: boolean
  accent?: string
  onSelect?: (id: string, e: ThreeEvent<MouseEvent>) => void
  onPointerDown?: (item: Furniture, e: ThreeEvent<PointerEvent>) => void
  draggable?: boolean
}

export const Furniture3D = memo(function Furniture3D({ item, height, elevation, selected, ghost, accent = '#E5573F', onSelect, onPointerDown, draggable }: Props) {
  const parts = useMemo(
    () => partsFor(item.type, item.width, item.depth, height, item.color ?? '#999'),
    [item.type, item.width, item.depth, height, item.color],
  )
  return (
    <group
      position={[item.x, elevation, item.y]}
      rotation={[0, (-item.rotation * Math.PI) / 180, 0]}
      onClick={onSelect ? (e) => onSelect(item.id, e) : undefined}
      onPointerDown={draggable && onPointerDown ? (e) => onPointerDown(item, e) : undefined}
      onPointerOver={draggable ? (e) => {
        e.stopPropagation()
        const el = (e.nativeEvent.target as HTMLElement)
        if (el && !el.style.cursor) el.style.cursor = 'grab'
      } : undefined}
      onPointerOut={draggable ? (e) => {
        const el = (e.nativeEvent.target as HTMLElement)
        if (el && el.style.cursor === 'grab') el.style.cursor = ''
      } : undefined}
    >
      {parts.map((p, i) => (
        <PartMesh key={i} part={p} ghost={ghost} />
      ))}
      {selected && <SelectionBox w={item.width} d={item.depth} h={height} color={accent} />}
    </group>
  )
})

function PartMesh({ part, ghost }: { part: Part; ghost?: boolean }) {
  const mat = ghost ? material(part.c, { opacity: 0.45 }) : material(part.c, { metal: part.metal, rough: part.rough, opacity: part.opacity, glow: part.glow })
  const transparent = (part.opacity ?? 1) < 1 || ghost
  return (
    <mesh
      geometry={GEO[part.kind]}
      material={mat}
      position={part.p}
      scale={part.s}
      rotation={part.r ?? [0, 0, 0]}
      castShadow={!transparent && !part.glow}
      receiveShadow={!transparent}
    />
  )
}

const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1))

export function SelectionBox({ w, d, h, color }: { w: number; d: number; h: number; color: string }) {
  return (
    <lineSegments geometry={edgeGeo} position={[0, h / 2, 0]} scale={[w + 0.04, h + 0.04, d + 0.04]} raycast={() => null}>
      <lineBasicMaterial color={color} depthTest={false} transparent opacity={0.95} />
    </lineSegments>
  )
}
