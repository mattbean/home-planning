import { renderToStaticMarkup } from 'react-dom/server'
import type { Floor, Project, Vec2 } from '../store/types'
import { bounds, area } from '../lib/geometry'
import { computeWalls, EXTERIOR_WALL, isOnWall, solidSpans } from '../lib/walls'
import { kindInfo } from '../lib/rooms'
import { formatArea } from '../lib/units'
import { furnitureHeight } from '../lib/factory'
import { PALETTES } from '../lib/theme'
import { slug } from '../lib/storage'
import { saveFile } from '../lib/host'
import { FurnitureSymbol } from './plan/symbols'
import { OpeningShape, RoomLabel } from './plan/PlanView'

/** A clean, print-ready drawing of one floor. */
function StaticPlan({ project, floor, zoom, pad }: { project: Project; floor: Floor; zoom: number; pad: number }) {
  const pal = PALETTES.light
  const walls = computeWalls(floor)
  const pts: Vec2[] = [...floor.rooms.flatMap((r) => r.points), ...floor.furniture.map((f) => ({ x: f.x, y: f.y }))]
  const b = bounds(pts.length ? pts : [{ x: 0, y: 0 }, { x: 4, y: 4 }])
  const header = 64
  const W = Math.ceil((b.maxX - b.minX) * zoom + pad * 2)
  const H = Math.ceil((b.maxY - b.minY) * zoom + pad * 2 + header)
  const tx = pad - b.minX * zoom
  const ty = pad + header - b.minY * zoom
  const S = (p: Vec2) => ({ x: p.x * zoom + tx, y: p.y * zoom + ty })
  const sqm = floor.rooms.filter((r) => r.kind !== 'outdoor').reduce((a, r) => a + area(r.points), 0)
  const sorted = [...floor.furniture].sort((a, c) => furnitureHeight(a, floor) - furnitureHeight(c, floor))
  const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif'
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} fontFamily={font}>
      <rect width={W} height={H} fill="#FFFFFF" />
      <text x={pad} y={pad * 0.5 + 18} fontSize={22} fontWeight={700} fill={pal.text}>
        {project.name}
      </text>
      <text x={pad} y={pad * 0.5 + 42} fontSize={14} fill={pal.muted}>
        {floor.name} · {formatArea(sqm, project.units)}
      </text>
      <g transform={`translate(${tx} ${ty}) scale(${zoom})`}>
        {floor.rooms.map((r) => (
          <polygon key={r.id} points={r.points.map((p) => `${p.x},${p.y}`).join(' ')} fill={kindInfo(r.kind).fill} />
        ))}
        {sorted.map((f) => (
          <g key={f.id} transform={`translate(${f.x} ${f.y}) rotate(${f.rotation})`}>
            <FurnitureSymbol type={f.type} w={f.width} d={f.depth} color={f.color ?? '#999'} h={furnitureHeight(f, floor)} />
          </g>
        ))}
        {walls.flatMap((w) =>
          solidSpans(w, floor.openings).map(([a, b], k) => <line key={`${w.key}-${k}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={pal.wall} strokeWidth={w.thickness} />),
        )}
        {floor.openings.map((o) => (
          <OpeningShape key={o.id} o={o} thickness={walls.find((w) => isOnWall(o, w))?.thickness ?? EXTERIOR_WALL} pal={{ ...pal, paper: '#FFFFFF' }} selected={false} hovered={false} interactive={false} zoom={zoom} />
        ))}
      </g>
      {floor.rooms.map((r) => (
        <RoomLabel key={r.id} room={r} S={S} zoom={zoom} units={project.units} pal={pal} halo={kindInfo(r.kind).fill} />
      ))}
    </svg>
  )
}

export async function exportPlanPNG(project: Project, floor: Floor) {
  const zoom = 70
  const markup = renderToStaticMarkup(<StaticPlan project={project} floor={floor} zoom={zoom} pad={56} />)
  const svgBlob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = new Image()
    await new Promise<void>((res, rej) => {
      img.onload = () => res()
      img.onerror = () => rej(new Error('Could not render the plan'))
      img.src = url
    })
    const scale = 2
    const canvas = document.createElement('canvas')
    canvas.width = img.width * scale
    canvas.height = img.height * scale
    const g = canvas.getContext('2d')!
    g.scale(scale, scale)
    g.drawImage(img, 0, 0)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
    if (blob) return saveFile(`${slug(project.name)}-${slug(floor.name)}.png`, blob)
    return 'failed' as const
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function export3DPNG(project: Project) {
  const canvas = document.querySelector('.scene3d canvas') as HTMLCanvasElement | null
  if (!canvas) return false
  canvas.toBlob((blob) => blob && saveFile(`${slug(project.name)}-3d.png`, blob), 'image/png')
  return true
}
