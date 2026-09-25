import * as THREE from 'three'
import { finishInfo } from '../../lib/rooms'
import { finishCanvas } from '../../lib/finishCanvas'

const cache = new Map<string, THREE.CanvasTexture>()

export function floorTexture(finishId?: string): THREE.CanvasTexture {
  const id = finishInfo(finishId).id
  const hit = cache.get(id)
  if (hit) return hit
  const { canvas, size } = finishCanvas(id)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1 / size, 1 / size)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  cache.set(id, tex)
  return tex
}
