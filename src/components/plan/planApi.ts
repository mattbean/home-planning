import type { Vec2 } from '../../store/types'

/** Lets the library and 3D view talk to the plan canvas without prop drilling. */
export const planApi: {
  el: HTMLElement | null
  drop: ((clientX: number, clientY: number) => boolean) | null
  worldAt: ((clientX: number, clientY: number) => Vec2) | null
} = { el: null, drop: null, worldAt: null }

export function overElement(el: HTMLElement | null, x: number, y: number) {
  if (!el) return false
  const r = el.getBoundingClientRect()
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}
