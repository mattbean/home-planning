import type { Vec2 } from '../../store/types'

/** Bridge so the library can drop items into the 3D view. */
export const view3dApi: {
  el: HTMLElement | null
  worldAt: ((clientX: number, clientY: number) => Vec2 | null) | null
  drop: ((clientX: number, clientY: number) => boolean) | null
} = { el: null, worldAt: null, drop: null }
