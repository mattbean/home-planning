/**
 * Renders a floor to PNG so Claude can look at what it built. It's the same
 * drawing as Roomy's "Download floor plan image", rasterized with resvg
 * (WebAssembly, so no native binary to ship).
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import type { Floor, Project } from '../src/store/types'
import { bounds } from '../src/lib/geometry'
import { planSVG } from '../src/components/plan/StaticPlan'

const here = dirname(fileURLToPath(import.meta.url))

let ready: Promise<void> | null = null
function init() {
  // Next to the bundled server, or in node_modules when run from source.
  const wasm = [join(here, 'resvg.wasm'), join(here, '..', 'node_modules', '@resvg', 'resvg-wasm', 'index_bg.wasm')].find(existsSync)
  if (!wasm) throw new Error('resvg.wasm is missing next to the Roomy MCP server')
  // A failed start is retried next time rather than remembered.
  ready ??= initWasm(readFileSync(wasm)).catch((e) => {
    ready = null
    throw e
  })
  return ready
}

// Plans are labeled in the system sans-serif; resvg needs the font files themselves.
const FONT_FILES = ['/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial.ttf', '/System/Library/Fonts/Helvetica.ttc']
let fonts: Uint8Array[] | null = null
const fontBuffers = () => (fonts ??= FONT_FILES.filter(existsSync).map((f) => readFileSync(f)))

/**
 * The plan's thin lines use vector-effect="non-scaling-stroke", which browsers
 * honor and resvg doesn't. Everything sits under one scale(zoom), so dividing
 * those widths (and dashes) by the zoom draws them the same.
 */
export function unscaleStrokes(svg: string, zoom: number) {
  return svg.replace(/<[a-z]+\b[^>]*vector-effect="non-scaling-stroke"[^>]*>/g, (tag) =>
    tag
      .replace(' vector-effect="non-scaling-stroke"', '')
      .replace(/stroke-width="([\d.]+)"/, (_, w) => `stroke-width="${Number(w) / zoom}"`)
      .replace(/stroke-dasharray="([\d.\s]+)"/, (_, d: string) => `stroke-dasharray="${d.trim().split(/\s+/).map((x) => Number(x) / zoom).join(' ')}"`),
  )
}

/** PNG of one floor, sized so its longer side is about 1400 px. */
export async function renderFloor(project: Project, floor: Floor): Promise<Uint8Array> {
  await init()
  const pts = [...floor.rooms.flatMap((r) => r.points), ...floor.furniture.map((f) => ({ x: f.x, y: f.y }))]
  const b = bounds(pts.length ? pts : [{ x: 0, y: 0 }, { x: 4, y: 4 }])
  const zoom = Math.max(2, Math.min(90, 1300 / Math.max(b.maxX - b.minX, b.maxY - b.minY, 1)))
  const svg = unscaleStrokes(planSVG(project, floor, zoom, 48), zoom)
  const fontList = fontBuffers()
  const resvg = new Resvg(svg, { font: { fontBuffers: fontList, defaultFontFamily: 'Arial', sansSerifFamily: 'Arial', loadSystemFonts: false } })
  // WebAssembly memory isn't garbage-collected: free each image when done.
  const image = resvg.render()
  try {
    return image.asPng()
  } finally {
    image.free()
    resvg.free()
  }
}
