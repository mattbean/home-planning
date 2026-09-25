import type { Floor, Project } from '../store/types'
import { slug } from '../lib/storage'
import { saveFile } from '../lib/host'
import { planSVG } from './plan/StaticPlan'

export async function exportPlanPNG(project: Project, floor: Floor) {
  const markup = planSVG(project, floor)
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
