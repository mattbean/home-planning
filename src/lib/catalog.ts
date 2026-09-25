import { shade } from './color'
import { IN } from './units'

export type Category = 'living' | 'bedroom' | 'dining' | 'kitchen' | 'bath' | 'office' | 'outdoor' | 'structure'

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'living', label: 'Living' },
  { id: 'bedroom', label: 'Bedroom' },
  { id: 'dining', label: 'Dining' },
  { id: 'kitchen', label: 'Kitchen' },
  { id: 'bath', label: 'Bath & laundry' },
  { id: 'office', label: 'Office' },
  { id: 'outdoor', label: 'Garage & outdoor' },
  { id: 'structure', label: 'Structure' },
]

/** One primitive of a procedural 3D model. Positions are part centers. */
export interface Part {
  kind: 'box' | 'cyl' | 'cone' | 'sphere'
  p: [number, number, number]
  s: [number, number, number]
  c: string
  r?: [number, number, number]
  metal?: number
  rough?: number
  opacity?: number
  glow?: boolean
}

export type Builder = (w: number, d: number, h: number, c: string) => Part[]

export interface CatalogItem {
  type: string
  name: string
  category: Category
  width: number
  depth: number
  height: number
  color: string
  /** Snaps with its back against walls. */
  wall?: boolean
  keywords?: string
  model: string
}

// ── Palette ───────────────────────────────────────────────────────────────
const WOOD = '#A67D58'
const DARK = '#3B3632'
const METAL = '#BFC3C7'
const STEEL = '#D3D6D9'
const WHITE = '#F5F3EF'
const BLACK = '#1E1F21'
const STONE = '#E9E5DE'
const GLASS = '#BFD9E6'
const FRAME = '#8A6A50'

export const FURNITURE_COLORS = [
  '#F4F1EA',
  '#D8D0C3',
  '#B9A58B',
  '#A67D58',
  '#6E5442',
  '#8C9CA8',
  '#5F7C70',
  '#3F4E60',
  '#C4826A',
  '#D9B45A',
  '#34363A',
]

// ── Helpers (bottom-based boxes read naturally: y0 is the underside) ─────
const box = (x: number, y0: number, z: number, w: number, h: number, d: number, c: string, extra: Partial<Part> = {}): Part => ({
  kind: 'box',
  p: [x, y0 + h / 2, z],
  s: [w, h, d],
  c,
  ...extra,
})
const cyl = (x: number, y0: number, z: number, w: number, h: number, d: number, c: string, extra: Partial<Part> = {}): Part => ({
  kind: 'cyl',
  p: [x, y0 + h / 2, z],
  s: [w, h, d],
  c,
  ...extra,
})
const cone = (x: number, y0: number, z: number, w: number, h: number, d: number, c: string, extra: Partial<Part> = {}): Part => ({
  kind: 'cone',
  p: [x, y0 + h / 2, z],
  s: [w, h, d],
  c,
  ...extra,
})
const sphere = (x: number, yc: number, z: number, w: number, h: number, d: number, c: string): Part => ({
  kind: 'sphere',
  p: [x, yc, z],
  s: [w, h, d],
  c,
})

function legs(w: number, d: number, h: number, inset: number, size: number, c: string): Part[] {
  const out: Part[] = []
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(box(sx * (w / 2 - inset), 0, sz * (d / 2 - inset), size, h, size, c))
  return out
}

// ── Builders ──────────────────────────────────────────────────────────────
const sofa: Builder = (w, d, h, c) => {
  const arm = Math.min(0.22, w * 0.12)
  const back = Math.min(0.24, d * 0.26)
  const seat = Math.min(0.46, h * 0.55)
  const leg = 0.07
  const light = shade(c, 0.1)
  const n = w - 2 * arm > 1.5 ? 3 : w - 2 * arm > 0.95 ? 2 : 1
  const cw = (w - 2 * arm) / n
  const out: Part[] = [
    ...legs(w, d, leg, 0.07, 0.05, DARK),
    box(0, leg, 0, w, seat - leg - 0.12, d, c),
    box(0, leg, -d / 2 + back / 2, w, h - leg, back, c),
    box(-(w / 2 - arm / 2), leg, 0, arm, h * 0.68 - leg, d, c),
    box(w / 2 - arm / 2, leg, 0, arm, h * 0.68 - leg, d, c),
  ]
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + arm + cw * (i + 0.5)
    out.push(box(x, seat - 0.12, back / 2, cw - 0.012, 0.14, d - back - 0.01, light))
    out.push(box(x, seat + 0.02, -d / 2 + back + 0.08, cw - 0.02, (h - seat) * 0.78, 0.16, light))
  }
  return out
}

const sectional: Builder = (w, d, h, c) => {
  const arm = 0.2
  const back = 0.24
  const sd = Math.min(0.98, d * 0.5)
  const seat = 0.46
  const leg = 0.07
  const light = shade(c, 0.1)
  const cw = sd
  const baseH = seat - leg - 0.12
  const armH = h * 0.68 - leg
  const out: Part[] = [
    box(0, leg, -d / 2 + back / 2, w, h - leg, back, c),
    box(-w / 2 + arm / 2, leg, -d / 2 + sd / 2, arm, armH, sd, c),
    box(w / 2 - arm / 2, leg, 0, arm, armH, d, c),
    box(0, leg, -d / 2 + sd / 2, w, baseH, sd, c),
    box(w / 2 - cw / 2, leg, -d / 2 + sd + (d - sd) / 2, cw, baseH, d - sd, c),
    box(0, 0, -d / 2 + sd / 2, w - 0.1, leg, sd - 0.1, DARK),
    box(w / 2 - cw / 2, 0, (sd - 0.1) / 2, cw - 0.1, leg, d - sd, DARK),
  ]
  const span = w - arm - cw
  const n = span > 1.3 ? 2 : 1
  const sw = span / n
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + arm + sw * (i + 0.5)
    out.push(box(x, seat - 0.12, -d / 2 + back + (sd - back) / 2, sw - 0.012, 0.14, sd - back - 0.01, light))
    out.push(box(x, seat + 0.02, -d / 2 + back + 0.08, sw - 0.02, (h - seat) * 0.78, 0.16, light))
  }
  const chaiseW = cw - arm
  const cx = w / 2 - arm - chaiseW / 2
  out.push(box(cx, seat - 0.12, (back + 0.0) / 2, chaiseW - 0.012, 0.14, d - back - 0.01, light))
  out.push(box(cx, seat + 0.02, -d / 2 + back + 0.08, chaiseW - 0.02, (h - seat) * 0.78, 0.16, light))
  return out
}

const table: Builder = (w, d, h, c) => [box(0, h - 0.04, 0, w, 0.04, d, c), ...legs(w, d, h - 0.04, 0.07, 0.05, shade(c, -0.18))]

const roundTable: Builder = (w, d, h, c) => [
  cyl(0, h - 0.04, 0, w, 0.04, d, c),
  cyl(0, 0.03, 0, 0.1, h - 0.07, 0.1, shade(c, -0.25)),
  cyl(0, 0, 0, w * 0.45, 0.03, d * 0.45, shade(c, -0.25)),
]

const coffeeTable: Builder = (w, d, h, c) => [
  box(0, h - 0.04, 0, w, 0.04, d, c),
  box(0, 0.08, 0, w - 0.12, 0.02, d - 0.1, shade(c, -0.08)),
  ...legs(w, d, h - 0.04, 0.05, 0.045, shade(c, -0.2)),
]

const chair: Builder = (w, d, h, c) => {
  const seat = 0.46
  return [
    ...legs(w, d, seat - 0.04, 0.03, 0.035, shade(WOOD, -0.2)),
    box(0, seat - 0.04, 0.01, w, 0.05, d - 0.02, c),
    box(0, seat, -d / 2 + 0.02, w, h - seat, 0.035, c),
  ]
}

const stool: Builder = (w, d, h, c) => [
  cyl(0, h - 0.05, 0, w, 0.05, d, c),
  ...legs(w * 0.8, d * 0.8, h - 0.05, 0.02, 0.025, DARK),
  box(0, h * 0.3, 0, w * 0.7, 0.02, 0.02, DARK),
  box(0, h * 0.3, 0, 0.02, 0.02, d * 0.7, DARK),
]

const bench: Builder = (w, d, h, c) => [box(0, 0.1, 0, w, h - 0.1, d, c), ...legs(w, d, 0.1, 0.05, 0.04, DARK)]

const bed: Builder = (w, d, h, c) => {
  const pillows = w > 1.3 ? 2 : 1
  const pw = (w - 0.16) / pillows - 0.05
  const duvetStart = -d / 2 + 0.08 + 0.58
  const duvetLen = d / 2 - duvetStart + 0.01
  const out: Part[] = [
    box(0, 0.08, 0.04, w, 0.22, d - 0.08, FRAME),
    ...legs(w, d - 0.08, 0.08, 0.05, 0.06, shade(FRAME, -0.2)).map((p) => ({ ...p, p: [p.p[0], p.p[1], p.p[2] + 0.04] as [number, number, number] })),
    box(0, 0, -d / 2 + 0.04, w, h, 0.08, FRAME),
    box(0, 0.3, 0.04, w - 0.05, 0.24, d - 0.14, WHITE),
    box(0, 0.3, duvetStart + duvetLen / 2, w + 0.01, 0.265, duvetLen, c),
    box(0, 0.3, duvetStart + 0.1, w + 0.016, 0.272, 0.2, shade(c, 0.18)),
  ]
  for (let i = 0; i < pillows; i++) {
    const x = pillows === 1 ? 0 : (i === 0 ? -1 : 1) * (pw / 2 + 0.035)
    out.push(box(x, 0.53, -d / 2 + 0.1 + 0.2, pw, 0.13, 0.36, '#FCFBF8'))
  }
  return out
}

const nightstand: Builder = (w, d, h, c) => [
  box(0, 0.06, 0, w, h - 0.06, d, c),
  ...legs(w, d, 0.06, 0.03, 0.035, shade(c, -0.25)),
  box(0, h * 0.58, d / 2, w - 0.05, 0.006, 0.006, shade(c, -0.3)),
  sphere(0, h * 0.78, d / 2 + 0.01, 0.025, 0.025, 0.025, METAL),
  cyl(0, h, -0.02, 0.12, 0.2, 0.12, '#D8D2C8'),
  cone(0, h + 0.18, -0.02, 0.26, 0.18, 0.26, '#FBF7EE', { glow: true }),
]

const dresser: Builder = (w, d, h, c) => {
  const out: Part[] = [box(0, 0.08, 0, w, h - 0.08, d, c), ...legs(w, d, 0.08, 0.04, 0.04, shade(c, -0.25))]
  const rows = 3
  const cols = w > 1.1 ? 2 : 1
  for (let r = 1; r < rows; r++) out.push(box(0, 0.08 + ((h - 0.08) * r) / rows, d / 2, w - 0.04, 0.006, 0.006, shade(c, -0.3)))
  if (cols === 2) out.push(box(0, 0.1, d / 2, 0.006, h - 0.12, 0.006, shade(c, -0.3)))
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < cols; k++) {
      const x = cols === 1 ? 0 : (k === 0 ? -1 : 1) * (w / 4)
      out.push(box(x, 0.08 + ((h - 0.08) * (r + 0.5)) / rows, d / 2 + 0.01, 0.12, 0.015, 0.02, METAL))
    }
  return out
}

const wardrobe: Builder = (w, d, h, c) => [
  box(0, 0.05, 0, w, h - 0.05, d, c),
  box(0, 0, 0, w - 0.04, 0.05, d - 0.04, shade(c, -0.3)),
  box(0, 0.07, d / 2, 0.006, h - 0.1, 0.006, shade(c, -0.3)),
  box(-0.05, h * 0.42, d / 2 + 0.012, 0.018, 0.3, 0.024, METAL),
  box(0.05, h * 0.42, d / 2 + 0.012, 0.018, 0.3, 0.024, METAL),
]

const BOOKS = ['#B5543C', '#3F5E7A', '#D9A441', '#5F7C63', '#E6DFD2', '#7A4E6E', '#2F3A40', '#C98E6B']

const bookshelf: Builder = (w, d, h, c) => {
  const t = 0.022
  const shelves = Math.max(2, Math.round(h / 0.36))
  const gap = (h - t) / shelves
  const out: Part[] = [
    box(-w / 2 + t / 2, 0, 0, t, h, d, c),
    box(w / 2 - t / 2, 0, 0, t, h, d, c),
    box(0, 0, -d / 2 + 0.006, w, h, 0.012, shade(c, -0.08)),
  ]
  for (let i = 0; i <= shelves; i++) out.push(box(0, i * gap, 0, w - t, t, d, c))
  let seed = Math.round(w * 97 + h * 31)
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280)
  for (let i = 0; i < shelves; i++) {
    let x = -w / 2 + t + 0.02
    const maxX = w / 2 - t - 0.02 - (i % 2 ? 0.2 : 0.05)
    while (x < maxX) {
      const bw = 0.02 + rand() * 0.03
      if (x + bw > maxX) break
      const bh = Math.min(gap - t - 0.03, 0.17 + rand() * 0.09)
      out.push(box(x + bw / 2, i * gap + t, 0.01, bw, bh, d * 0.75, BOOKS[Math.floor(rand() * BOOKS.length)]))
      x += bw + 0.002
    }
  }
  return out
}

const tvConsole: Builder = (w, d, h, c) => {
  const tw = Math.min(w * 0.9, 1.45)
  const th = tw * 0.5625
  return [
    box(0, 0.08, 0, w, h - 0.08, d, c),
    ...legs(w, d, 0.08, 0.05, 0.035, DARK),
    box(0, 0.1, d / 2, 0.006, h - 0.12, 0.006, shade(c, -0.3)),
    box(0, h, -0.02, 0.32, 0.02, 0.2, BLACK),
    box(0, h + 0.02, -0.02, 0.05, 0.08, 0.03, BLACK),
    box(0, h + 0.08, -0.02, tw, th, 0.035, BLACK, { rough: 0.25 }),
  ]
}

const fireplace: Builder = (w, d, h, c) => [
  box(0, 0, 0, w, h, d, c),
  box(0, 0.12, d / 2 - 0.004, w * 0.52, h * 0.52, 0.012, '#141414'),
  box(0, 0.12, d / 2 - 0.002, w * 0.4, 0.05, 0.012, '#E27D3B', { glow: true }),
  box(0, h, 0.02, w + 0.12, 0.06, d + 0.06, shade(c, -0.12)),
]

const piano: Builder = (w, d, h, c) => [
  box(0, 0.12, -0.06, w, h - 0.12, d - 0.12, c, { rough: 0.3 }),
  box(0, 0.68, d / 2 - 0.13, w - 0.06, 0.06, 0.26, c, { rough: 0.3 }),
  box(0, 0.74, d / 2 - 0.15, w - 0.14, 0.014, 0.15, WHITE),
  box(-w / 2 + 0.05, 0, d / 2 - 0.1, 0.06, 0.68, 0.06, c),
  box(w / 2 - 0.05, 0, d / 2 - 0.1, 0.06, 0.68, 0.06, c),
]

const rug: Builder = (w, d, _h, c) => [box(0, 0, 0, w, 0.01, d, c), box(0, 0.01, 0, w - 0.18, 0.002, d - 0.18, shade(c, 0.14))]

const floorLamp: Builder = (w, d, h, c) => [
  cyl(0, 0, 0, w * 0.6, 0.03, d * 0.6, DARK),
  cyl(0, 0.03, 0, 0.025, h - 0.34, 0.025, DARK),
  cone(0, h - 0.34, 0, w, 0.34, d, c, { glow: true }),
]

const plant: Builder = (w, d, h, c) => [
  cone(0, 0, 0, w * 0.55, h * 0.3, d * 0.55, '#C27C5A', { r: [Math.PI, 0, 0] }),
  sphere(0, h * 0.62, 0, w, h * 0.6, d, c),
  sphere(w * 0.18, h * 0.78, -d * 0.1, w * 0.6, h * 0.4, d * 0.6, shade(c, 0.12)),
  sphere(-w * 0.15, h * 0.5, d * 0.12, w * 0.55, h * 0.35, d * 0.55, shade(c, -0.1)),
]

function cabinetRun(w: number, d: number, h: number, c: string, top = STONE, cabDepth = d - 0.03, cabZ = -0.015): Part[] {
  const out: Part[] = [
    box(0, 0, cabZ - 0.03, w - 0.02, 0.1, cabDepth - 0.06, DARK),
    box(0, 0.1, cabZ, w, h - 0.14, cabDepth, c),
    box(0, h - 0.04, 0, w, 0.04, d, top, { rough: 0.45 }),
  ]
  const n = Math.max(1, Math.round(w / 0.5))
  const front = cabZ + cabDepth / 2
  for (let i = 1; i < n; i++) out.push(box(-w / 2 + (w * i) / n, 0.12, front, 0.005, h - 0.18, 0.005, shade(c, -0.25)))
  out.push(box(0, h - 0.2, front, w - 0.02, 0.005, 0.005, shade(c, -0.25)))
  for (let i = 0; i < n; i++) out.push(box(-w / 2 + (w * (i + 0.5)) / n, h - 0.13, front + 0.01, 0.12, 0.012, 0.018, METAL))
  return out
}

const counter: Builder = (w, d, h, c) => cabinetRun(w, d, h, c)

const island: Builder = (w, d, h, c) => {
  const cab = Math.max(0.4, d - 0.3)
  return cabinetRun(w, d, h, c, STONE, cab, -d / 2 + cab / 2)
}

const kitchenSink: Builder = (w, d, h, c) => [
  ...cabinetRun(w, d, h, c),
  box(0, h - 0.003, 0.03, Math.min(0.8, w * 0.6), 0.004, d * 0.55, '#8F969C', { metal: 0.6, rough: 0.3 }),
  cyl(0, h, -d / 2 + 0.08, 0.035, 0.32, 0.035, METAL, { metal: 0.8, rough: 0.25 }),
  box(0, h + 0.29, -d / 2 + 0.16, 0.025, 0.025, 0.17, METAL, { metal: 0.8, rough: 0.25 }),
]

const dishwasher: Builder = (w, d, h, c) => [
  box(0, 0, -0.045, w - 0.02, 0.1, d - 0.09, DARK),
  box(0, 0.1, -0.015, w, h - 0.14, d - 0.03, c, { metal: 0.5, rough: 0.35 }),
  box(0, h - 0.04, 0, w, 0.04, d, STONE),
  box(0, h - 0.14, d / 2 - 0.02, w * 0.8, 0.02, 0.025, METAL),
]

const fridge: Builder = (w, d, h, c) => [
  box(0, 0, 0, w, h, d, c, { metal: 0.45, rough: 0.35 }),
  box(0, h * 0.38, d / 2, w, 0.006, 0.006, DARK),
  box(0, h * 0.38, d / 2, 0.006, h * 0.62, 0.006, DARK),
  box(-0.05, h * 0.46, d / 2 + 0.02, 0.02, h * 0.4, 0.03, METAL, { metal: 0.8 }),
  box(0.05, h * 0.46, d / 2 + 0.02, 0.02, h * 0.4, 0.03, METAL, { metal: 0.8 }),
  box(0, h * 0.32, d / 2 + 0.02, w * 0.6, 0.02, 0.03, METAL, { metal: 0.8 }),
]

const range: Builder = (w, d, h, c) => {
  const out: Part[] = [
    box(0, 0, 0, w, h - 0.02, d, c, { metal: 0.45, rough: 0.35 }),
    box(0, h - 0.02, 0, w, 0.02, d, BLACK, { rough: 0.2 }),
    box(0, h, -d / 2 + 0.035, w, 0.1, 0.07, c, { metal: 0.45, rough: 0.35 }),
    box(0, h * 0.18, d / 2 - 0.002, w * 0.72, h * 0.34, 0.006, '#26292C', { rough: 0.15 }),
    box(0, h * 0.62, d / 2 + 0.02, w * 0.8, 0.02, 0.025, METAL, { metal: 0.8 }),
  ]
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(cyl((sx * w) / 4, h, (sz * d) / 5 + 0.03, 0.17, 0.008, 0.17, '#3A3D40'))
  return out
}

const toilet: Builder = (w, d, h, c) => [
  box(0, 0.38, -d / 2 + 0.1, w * 0.9, h - 0.38, 0.19, c),
  box(0, 0, -d / 2 + 0.16, w * 0.45, 0.38, 0.2, c),
  cyl(0, 0, 0.05, w * 0.82, 0.38, d * 0.62, c),
  cyl(0, 0.38, 0.05, w * 0.88, 0.03, d * 0.66, c),
]

const bathtub: Builder = (w, d, h, c) => {
  const t = 0.07
  return [
    box(0, 0, 0, w, 0.14, d, c),
    box(0, 0.14, 0, w - 2 * t, 0.002, d - 2 * t, '#E3EBEE'),
    box(-(w / 2 - t / 2), 0, 0, t, h, d, c),
    box(w / 2 - t / 2, 0, 0, t, h, d, c),
    box(0, 0, -(d / 2 - t / 2), w, h, t, c),
    box(0, 0, d / 2 - t / 2, w, h, t, c),
    cyl(-w / 2 + 0.035, h, 0, 0.03, 0.14, 0.03, METAL, { metal: 0.8 }),
  ]
}

const shower: Builder = (w, d, h, c) => [
  box(0, 0, 0, w, 0.08, d, c),
  cyl(0, 0.08, 0, 0.08, 0.002, 0.08, '#9AA2A8'),
  box(0, 0.08, d / 2 - 0.008, w, h - 0.08, 0.01, GLASS, { opacity: 0.25, rough: 0.05 }),
  box(w / 2 - 0.008, 0.08, 0, 0.01, h - 0.08, d, GLASS, { opacity: 0.25, rough: 0.05 }),
  box(0, h - 0.32, -d / 2 + 0.04, 0.02, 0.02, 0.1, METAL, { metal: 0.8 }),
  cyl(0, h - 0.34, -d / 2 + 0.1, 0.2, 0.02, 0.2, METAL, { metal: 0.8 }),
]

const vanity: Builder = (w, d, h, c) => {
  const sinks = w > 1.2 ? 2 : 1
  const out: Part[] = [
    box(0, 0, -0.02, w - 0.04, 0.1, d - 0.05, DARK),
    box(0, 0.1, 0, w, h - 0.14, d, c),
    box(0, h - 0.04, 0.005, w + 0.02, 0.04, d + 0.01, STONE, { rough: 0.4 }),
    box(0, 0.12, d / 2, 0.005, h - 0.2, 0.005, shade(c, -0.25)),
  ]
  for (let i = 0; i < sinks; i++) {
    const x = sinks === 1 ? 0 : (i === 0 ? -1 : 1) * (w / 4)
    out.push(cyl(x, h - 0.004, 0.03, 0.4, 0.006, 0.3, '#DDE4E7'))
    out.push(cyl(x, h, -d / 2 + 0.06, 0.03, 0.2, 0.03, METAL, { metal: 0.8 }))
    out.push(box(x, h + 0.3, -d / 2 + 0.01, sinks === 1 ? Math.min(0.7, w * 0.85) : w * 0.4, 0.75, 0.015, '#CAD6DB', { metal: 0.9, rough: 0.08 }))
  }
  return out
}

const laundry: Builder = (w, d, h, c) => [
  box(0, 0, 0, w, h, d, c),
  box(0, h - 0.12, d / 2, w, 0.1, 0.006, '#DADDE0'),
  cyl(0, h * 0.45 - 0.2, d / 2 + 0.005, 0.42, 0.02, 0.42, '#8F99A1', { r: [Math.PI / 2, 0, 0], p: [0, h * 0.45, d / 2 + 0.005] }),
]

const desk: Builder = (w, d, h, c) => [
  box(0, h - 0.03, 0, w, 0.03, d, c),
  ...legs(w, d, h - 0.03, 0.04, 0.035, DARK),
  box(0, h, -d / 2 + 0.12, 0.2, 0.012, 0.14, DARK),
  box(0, h + 0.012, -d / 2 + 0.1, 0.04, 0.12, 0.02, DARK),
  box(0, h + 0.1, -d / 2 + 0.1, Math.min(0.6, w * 0.5), 0.34, 0.02, BLACK, { rough: 0.25 }),
]

const officeChair: Builder = (w, d, h, c) => [
  cyl(0, 0.04, 0, w * 0.9, 0.03, d * 0.9, DARK),
  cyl(0, 0.07, 0, 0.05, 0.36, 0.05, METAL, { metal: 0.7 }),
  box(0, 0.43, 0.02, w * 0.85, 0.08, d * 0.78, c),
  box(0, 0.54, -d / 2 + 0.06, w * 0.78, h - 0.54, 0.06, c),
]

const car: Builder = (w, d, h, c) => {
  const out: Part[] = [
    box(0, 0.22, 0, w, 0.5, d, c, { metal: 0.3, rough: 0.35 }),
    box(0, 0.72, -d * 0.04, w * 0.84, h - 0.76, d * 0.5, '#2A3036', { rough: 0.15 }),
    box(0, h - 0.04, -d * 0.04, w * 0.84, 0.04, d * 0.44, c, { metal: 0.3, rough: 0.35 }),
  ]
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      out.push({ kind: 'cyl', p: [sx * (w / 2 - 0.1), 0.32, sz * (d / 2 - 0.7)], s: [0.64, 0.22, 0.64], c: '#1B1C1E', r: [0, 0, Math.PI / 2] })
  return out
}

const lounger: Builder = (w, d, _h, c) => [
  box(0, 0.18, 0.15, w, 0.08, d - 0.3, c),
  ...legs(w, d - 0.3, 0.18, 0.04, 0.04, shade(WOOD, -0.1)).map((p) => ({ ...p, p: [p.p[0], p.p[1], p.p[2] + 0.15] as [number, number, number] })),
  box(0, 0.25, -d / 2 + 0.3, w, 0.06, 0.62, c, { r: [0.7, 0, 0], p: [0, 0.4, -d / 2 + 0.28] }),
]

const column: Builder = (w, d, h, c) => [box(0, 0, 0, w, h, d, c)]

export const BUILDERS: Record<string, Builder> = {
  sofa,
  sectional,
  table,
  roundTable,
  coffeeTable,
  chair,
  stool,
  bench,
  bed,
  nightstand,
  dresser,
  wardrobe,
  bookshelf,
  tvConsole,
  fireplace,
  piano,
  rug,
  floorLamp,
  plant,
  counter,
  island,
  kitchenSink,
  dishwasher,
  fridge,
  range,
  toilet,
  bathtub,
  shower,
  vanity,
  laundry,
  desk,
  officeChair,
  car,
  lounger,
  column,
}

// ── Catalog ───────────────────────────────────────────────────────────────
const i = (n: number) => n * IN
const item = (
  type: string,
  name: string,
  category: Category,
  [w, d, h]: [number, number, number],
  model: string,
  color: string,
  extra: Partial<CatalogItem> = {},
): CatalogItem => ({ type, name, category, width: i(w), depth: i(d), height: i(h), model, color, ...extra })

export const CATALOG: CatalogItem[] = [
  item('sofa', 'Sofa', 'living', [84, 38, 34], 'sofa', '#8C9CA8', { wall: true, keywords: 'couch' }),
  item('loveseat', 'Loveseat', 'living', [62, 38, 34], 'sofa', '#B9A58B', { wall: true, keywords: 'couch small sofa' }),
  item('sectional', 'Sectional', 'living', [112, 88, 34], 'sectional', '#D8D0C3', { wall: true, keywords: 'couch l-shaped sofa corner' }),
  item('armchair', 'Armchair', 'living', [34, 36, 34], 'sofa', '#C4826A', { keywords: 'chair accent' }),
  item('coffee-table', 'Coffee table', 'living', [48, 24, 17], 'coffeeTable', '#A67D58'),
  item('side-table', 'Side table', 'living', [20, 20, 24], 'table', '#A67D58', { keywords: 'end table' }),
  item('tv', 'TV & console', 'living', [64, 18, 22], 'tvConsole', '#6E5442', { wall: true, keywords: 'television media' }),
  item('bookshelf', 'Bookshelf', 'living', [36, 13, 72], 'bookshelf', '#F4F1EA', { wall: true, keywords: 'books shelves' }),
  item('fireplace', 'Fireplace', 'living', [60, 16, 44], 'fireplace', '#E9E5DE', { wall: true, keywords: 'hearth mantel' }),
  item('piano', 'Upright piano', 'living', [58, 25, 48], 'piano', '#1E1F21', { wall: true, keywords: 'music' }),
  item('rug', 'Rug 8×5', 'living', [96, 60, 1], 'rug', '#D9CFBF', { keywords: 'carpet' }),
  item('rug-large', 'Rug 10×8', 'living', [120, 96, 1], 'rug', '#B8C2BF', { keywords: 'carpet big' }),
  item('floor-lamp', 'Floor lamp', 'living', [16, 16, 62], 'floorLamp', '#FBF7EE', { keywords: 'light' }),
  item('plant', 'Plant', 'living', [20, 20, 42], 'plant', '#5F8B62', { keywords: 'tree greenery' }),

  item('bed-king', 'King bed', 'bedroom', [80, 86, 46], 'bed', '#B8C4CE', { wall: true }),
  item('bed-queen', 'Queen bed', 'bedroom', [64, 86, 44], 'bed', '#D8CDBE', { wall: true }),
  item('bed-full', 'Full bed', 'bedroom', [58, 80, 42], 'bed', '#C9D5CB', { wall: true, keywords: 'double' }),
  item('bed-twin', 'Twin bed', 'bedroom', [42, 80, 40], 'bed', '#E4C9B5', { wall: true, keywords: 'single kids' }),
  item('nightstand', 'Nightstand', 'bedroom', [22, 16, 24], 'nightstand', '#A67D58', { wall: true, keywords: 'bedside table' }),
  item('dresser', 'Dresser', 'bedroom', [60, 20, 32], 'dresser', '#F4F1EA', { wall: true, keywords: 'drawers chest' }),
  item('wardrobe', 'Wardrobe', 'bedroom', [48, 24, 78], 'wardrobe', '#D8D0C3', { wall: true, keywords: 'closet armoire' }),
  item('bench', 'Bench', 'bedroom', [48, 16, 18], 'bench', '#B9A58B'),

  item('dining-4', 'Table for 4', 'dining', [48, 36, 30], 'table', '#A67D58', { keywords: 'dining table' }),
  item('dining-6', 'Table for 6', 'dining', [72, 40, 30], 'table', '#6E5442', { keywords: 'dining table' }),
  item('dining-round', 'Round table', 'dining', [48, 48, 30], 'roundTable', '#D8D0C3', { keywords: 'dining table circle' }),
  item('chair', 'Dining chair', 'dining', [18, 21, 34], 'chair', '#A67D58', { keywords: 'seat' }),
  item('stool', 'Bar stool', 'dining', [16, 16, 30], 'stool', '#34363A', { keywords: 'counter seat' }),
  item('sideboard', 'Sideboard', 'dining', [60, 18, 34], 'dresser', '#6E5442', { wall: true, keywords: 'buffet credenza' }),

  item('counter', 'Counter', 'kitchen', [72, 25, 36], 'counter', '#F4F1EA', { wall: true, keywords: 'cabinets base' }),
  item('island', 'Island', 'kitchen', [72, 40, 36], 'island', '#5F7C70', { keywords: 'kitchen island' }),
  item('sink', 'Sink', 'kitchen', [36, 25, 36], 'kitchenSink', '#F4F1EA', { wall: true, keywords: 'kitchen sink' }),
  item('range', 'Range', 'kitchen', [30, 26, 36], 'range', '#D3D6D9', { wall: true, keywords: 'stove oven cooktop' }),
  item('fridge', 'Refrigerator', 'kitchen', [36, 30, 70], 'fridge', '#D3D6D9', { wall: true, keywords: 'fridge' }),
  item('dishwasher', 'Dishwasher', 'kitchen', [24, 25, 36], 'dishwasher', '#D3D6D9', { wall: true }),

  item('toilet', 'Toilet', 'bath', [20, 28, 30], 'toilet', WHITE, { wall: true, keywords: 'wc' }),
  item('vanity', 'Vanity', 'bath', [30, 21, 34], 'vanity', '#F4F1EA', { wall: true, keywords: 'sink bathroom' }),
  item('vanity-double', 'Double vanity', 'bath', [60, 22, 34], 'vanity', '#3F4E60', { wall: true, keywords: 'sink bathroom' }),
  item('bathtub', 'Bathtub', 'bath', [60, 30, 20], 'bathtub', WHITE, { wall: true, keywords: 'tub bath' }),
  item('shower', 'Shower', 'bath', [36, 36, 78], 'shower', '#EEF1F2', { wall: true }),
  item('washer', 'Washer', 'bath', [27, 30, 38], 'laundry', WHITE, { wall: true, keywords: 'laundry washing machine' }),
  item('dryer', 'Dryer', 'bath', [27, 30, 38], 'laundry', WHITE, { wall: true, keywords: 'laundry' }),

  item('desk', 'Desk', 'office', [60, 30, 30], 'desk', '#A67D58', { wall: true, keywords: 'work table' }),
  item('office-chair', 'Office chair', 'office', [25, 25, 40], 'officeChair', '#34363A', { keywords: 'desk chair' }),
  item('bookshelf-tall', 'Tall bookshelf', 'office', [30, 13, 84], 'bookshelf', '#6E5442', { wall: true, keywords: 'books shelves' }),

  item('car', 'Car', 'outdoor', [74, 186, 58], 'car', '#6D7F8C', { keywords: 'vehicle garage suv' }),
  item('lounger', 'Lounge chair', 'outdoor', [26, 78, 14], 'lounger', '#E9E5DE', { keywords: 'patio pool chaise' }),
  item('patio-table', 'Patio table', 'outdoor', [42, 42, 29], 'roundTable', '#3B3632', { keywords: 'outdoor table' }),

  item('stairs', 'Stairs', 'structure', [36, 132, 120], 'stairs', '#C9A67E', { keywords: 'staircase steps' }),
  item('column', 'Column', 'structure', [12, 12, 96], 'column', '#F4F1EA', { keywords: 'post pillar' }),
]

export const catalogItem = (type: string) => CATALOG.find((c) => c.type === type)

/** Number of steps and rise for a stair covering the given height. */
export function stairSteps(height: number) {
  const n = Math.max(3, Math.round(height / 0.185))
  return { n, rise: height / n }
}

export function stairParts(w: number, d: number, h: number, c: string): Part[] {
  const { n, rise } = stairSteps(h)
  const run = d / n
  const out: Part[] = []
  // Each step is a solid block from the floor, so the flight reads as one mass.
  // The flight climbs toward the back (-z), matching the "UP" arrow in plan.
  for (let k = 0; k < n; k++) out.push(box(0, 0, d / 2 - (k + 0.5) * run, w, (k + 1) * rise, run, k % 2 ? c : shade(c, -0.05)))
  return out
}

export function partsFor(type: string, w: number, d: number, h: number, c: string): Part[] {
  const item = catalogItem(type)
  if (!item) return [box(0, 0, 0, w, h, d, c)]
  if (item.model === 'stairs') return stairParts(w, d, h, c)
  const b = BUILDERS[item.model]
  return b ? b(w, d, h, c) : [box(0, 0, 0, w, h, d, c)]
}

export { STEEL, WHITE }
