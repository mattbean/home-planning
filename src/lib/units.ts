import type { Units } from '../store/types'

export const FT = 0.3048
export const IN = 0.0254
const SQFT_PER_SQM = 10.7639

/** Formats a length in meters for display, e.g. 12' 6" or 3.8 m. */
export function formatLength(m: number, units: Units): string {
  if (!Number.isFinite(m)) return '–'
  const neg = m < 0
  const v = Math.abs(m)
  let out: string
  if (units === 'imperial') {
    const totalIn = Math.round(v / IN)
    const ft = Math.floor(totalIn / 12)
    const inch = totalIn - ft * 12
    if (ft === 0) out = `${inch}"`
    else if (inch === 0) out = `${ft}'`
    else out = `${ft}' ${inch}"`
  } else {
    if (v < 1) out = `${Math.round(v * 100)} cm`
    else out = `${trim(v.toFixed(2))} m`
  }
  return neg ? `-${out}` : out
}

export function formatArea(sqm: number, units: Units): string {
  if (units === 'imperial') return `${Math.round(sqm * SQFT_PER_SQM).toLocaleString()} sq ft`
  return `${trim(sqm.toFixed(1))} m²`
}

function trim(s: string) {
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

const NUM = '(\\d+(?:\\.\\d+)?|\\.\\d+)'

/**
 * Parses what people naturally type into a length in meters.
 * Accepts 12' 6", 12'6, 12ft 6in, 12.5', 150", 3.8m, 380cm, 3800mm, "12 6"
 * (feet then inches) or a bare number in the current unit system.
 */
export function parseLength(input: string, units: Units): number | null {
  const s = input.trim().toLowerCase().replace(/,/g, '.').replace(/[’′]/g, "'").replace(/[”″]/g, '"')
  if (!s) return null

  let m = s.match(new RegExp(`^${NUM}\\s*(mm|cm|m|meters?|metres?)$`))
  if (m) {
    const n = parseFloat(m[1])
    const unit = m[2]
    if (unit === 'mm') return n / 1000
    if (unit === 'cm') return n / 100
    return n
  }

  m = s.match(new RegExp(`^${NUM}\\s*(?:'|ft|feet|foot)\\s*(?:-\\s*)?(?:${NUM}\\s*(?:"|in|inch|inches|'')?)?$`))
  if (m) return parseFloat(m[1]) * FT + (m[2] ? parseFloat(m[2]) * IN : 0)

  m = s.match(new RegExp(`^${NUM}\\s*(?:"|in|inch|inches|'')$`))
  if (m) return parseFloat(m[1]) * IN

  if (units === 'imperial') {
    m = s.match(new RegExp(`^${NUM}\\s+${NUM}$`))
    if (m) return parseFloat(m[1]) * FT + parseFloat(m[2]) * IN
  }

  m = s.match(new RegExp(`^${NUM}$`))
  if (m) return parseFloat(m[1]) * (units === 'imperial' ? FT : 1)

  return null
}

/** Snapping grid used while drawing: 6 inches or 10 cm. */
export function gridStep(units: Units) {
  return units === 'imperial' ? 6 * IN : 0.1
}

/** Spacing of the minor grid lines: 1 foot or 1 meter. */
export function majorGrid(units: Units) {
  return units === 'imperial' ? FT : 1
}

export function defaultCeiling(units: Units) {
  return units === 'imperial' ? 9 * FT : 2.7
}

export function formatDegrees(deg: number) {
  return `${Math.round(normalizeDeg(deg))}°`
}

export function normalizeDeg(deg: number) {
  const d = deg % 360
  return d < 0 ? d + 360 : d
}
