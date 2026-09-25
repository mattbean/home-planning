import { finishInfo } from './rooms'
import { shade } from './color'

const cache = new Map<string, { canvas: HTMLCanvasElement; size: number }>()

/** Seeded random so textures look identical between reloads. */
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

/**
 * Procedural floor textures. Each canvas covers `size` meters of floor and
 * tiles seamlessly, so no image files need to be shipped.
 */
export function finishCanvas(finishId?: string): { canvas: HTMLCanvasElement; size: number } {
  const finish = finishInfo(finishId)
  const hit = cache.get(finish.id)
  if (hit) return hit
  const px = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = px
  const g = canvas.getContext('2d')!
  const rand = rng(finish.id.length * 7919 + finish.color.charCodeAt(1))
  let size = 2

  if (finish.pattern === 'planks' || finish.pattern === 'boards') {
    const board = finish.pattern === 'planks' ? 0.19 : 0.14
    size = 2.28
    const rows = Math.round(size / board)
    const rh = px / rows
    const scalePx = px / size
    // Draws a horizontal span, wrapping around the right edge so the texture tiles.
    const span = (x: number, w: number, y: number, h: number) => {
      const x0 = ((x % px) + px) % px
      g.fillRect(x0, y, Math.min(w, px - x0), h)
      if (x0 + w > px) g.fillRect(0, y, x0 + w - px, h)
    }
    for (let r = 0; r < rows; r++) {
      // Plank lengths that add up to exactly one texture width.
      const lens: number[] = []
      let total = 0
      while (total < px) {
        const len = (finish.pattern === 'planks' ? 0.9 + rand() * 1.1 : 1.6 + rand() * 1.2) * scalePx
        lens.push(len)
        total += len
      }
      const over = total - px
      if (lens.length > 1 && lens[lens.length - 1] - over < 0.4 * scalePx) {
        const last = lens.pop()!
        lens[lens.length - 1] += last - over
      } else lens[lens.length - 1] -= over
      let x = rand() * px
      const y = r * rh
      for (const len of lens) {
        g.fillStyle = shade(finish.color, (rand() - 0.5) * 0.14)
        span(x, len, y, rh)
        g.globalAlpha = 0.07
        for (let k = 0; k < 5; k++) {
          g.fillStyle = shade(finish.color, rand() > 0.5 ? -0.3 : 0.25)
          span(x, len, y + rand() * rh, 1 + rand() * 1.5)
        }
        g.globalAlpha = 1
        g.fillStyle = shade(finish.color, -0.32)
        span(x, 1.5, y, rh)
        x += len
      }
      g.fillStyle = shade(finish.color, finish.pattern === 'boards' ? -0.55 : -0.3)
      g.fillRect(0, y, px, finish.pattern === 'boards' ? 3 : 1.5)
    }
  } else if (finish.pattern === 'tiles') {
    const tile = finish.id === 'stone' ? 0.6 : 0.3
    size = tile * Math.round(1.8 / tile)
    const n = Math.round(size / tile)
    const t = px / n
    g.fillStyle = shade(finish.color, -0.18)
    g.fillRect(0, 0, px, px)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        g.fillStyle = shade(finish.color, (rand() - 0.5) * 0.06)
        g.fillRect(i * t + 1.5, j * t + 1.5, t - 3, t - 3)
      }
  } else {
    size = 1.5
    g.fillStyle = finish.color
    g.fillRect(0, 0, px, px)
    const img = g.getImageData(0, 0, px, px)
    const strength = finish.id === 'carpet' ? 22 : 14
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rand() - 0.5) * strength
      img.data[i] += n
      img.data[i + 1] += n
      img.data[i + 2] += n
    }
    g.putImageData(img, 0, 0)
  }

  const out = { canvas, size }
  cache.set(finish.id, out)
  return out
}
