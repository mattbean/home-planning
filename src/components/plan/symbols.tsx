import type { ReactNode } from 'react'
import { catalogItem, stairSteps } from '../../lib/catalog'
import { mix, shade } from '../../lib/color'

const NS = { vectorEffect: 'non-scaling-stroke' as const }

interface SymbolProps {
  type: string
  w: number
  d: number
  color: string
  /** Stair height, to draw the right number of treads. */
  h?: number
  ghost?: boolean
  /** Stairs seen from the floor above: the arrow reads "DN". */
  down?: boolean
}

/**
 * Top-down drawing of a furniture item in its local frame: x across the width,
 * y from the back (-d/2) to the front (+d/2). Units are meters.
 */
export function FurnitureSymbol({ type, w, d, color, h = 3, ghost, down }: SymbolProps) {
  const model = catalogItem(type)?.model ?? 'box'
  const fill = ghost ? 'rgba(128,128,136,0.10)' : mix(color, '#ffffff', 0.45)
  const soft = ghost ? 'rgba(128,128,136,0.10)' : mix(color, '#ffffff', 0.7)
  const deep = ghost ? 'rgba(128,128,136,0.55)' : mix(color, '#ffffff', 0.18)
  const stroke = ghost ? 'rgba(128,128,136,0.55)' : shade(color, -0.55)
  const line = { stroke, strokeWidth: 1, ...NS }
  const thin = { stroke, strokeWidth: 0.75, strokeOpacity: 0.55, ...NS }
  const x0 = -w / 2
  const y0 = -d / 2
  const r = Math.min(0.05, w * 0.08, d * 0.08)
  const base = (extra: Record<string, unknown> = {}) => (
    <rect x={x0} y={y0} width={w} height={d} rx={r} fill={fill} {...line} {...extra} />
  )

  let body: ReactNode
  switch (model) {
    case 'sofa': {
      const arm = Math.min(0.22, w * 0.12)
      const back = Math.min(0.24, d * 0.26)
      const n = w - 2 * arm > 1.5 ? 3 : w - 2 * arm > 0.95 ? 2 : 1
      const cw = (w - 2 * arm) / n
      body = (
        <>
          {base()}
          <rect x={x0} y={y0} width={w} height={back} rx={r} fill={deep} {...line} />
          <rect x={x0} y={y0} width={arm} height={d} rx={r} fill={deep} {...line} />
          <rect x={w / 2 - arm} y={y0} width={arm} height={d} rx={r} fill={deep} {...line} />
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x0 + arm + cw * (i + 1)} x2={x0 + arm + cw * (i + 1)} y1={y0 + back} y2={d / 2 - 0.03} {...thin} />
          ))}
        </>
      )
      break
    }
    case 'sectional': {
      const sd = Math.min(0.98, d * 0.5)
      const back = 0.24
      const arm = 0.2
      const path = `M${x0},${y0} H${w / 2} V${d / 2} H${w / 2 - sd} V${y0 + sd} H${x0} Z`
      body = (
        <>
          <path d={path} fill={fill} {...line} strokeLinejoin="round" />
          <rect x={x0} y={y0} width={w} height={back} fill={deep} {...line} />
          <rect x={x0} y={y0} width={arm} height={sd} fill={deep} {...line} />
          <rect x={w / 2 - arm} y={y0} width={arm} height={d} fill={deep} {...line} />
          <line x1={w / 2 - sd} x2={w / 2 - arm} y1={y0 + sd} y2={y0 + sd} {...thin} />
          <line x1={(x0 + arm + w / 2 - sd) / 2} x2={(x0 + arm + w / 2 - sd) / 2} y1={y0 + back} y2={y0 + sd} {...thin} />
        </>
      )
      break
    }
    case 'table':
    case 'coffeeTable':
      body = (
        <>
          {base()}
          {model === 'coffeeTable' && <rect x={x0 + 0.06} y={y0 + 0.06} width={w - 0.12} height={d - 0.12} rx={r} {...thin} />}
        </>
      )
      break
    case 'roundTable':
    case 'stool':
      body = <ellipse cx={0} cy={0} rx={w / 2} ry={d / 2} fill={fill} {...line} />
      break
    case 'chair':
      body = (
        <>
          <rect x={x0} y={y0 + 0.02} width={w} height={d - 0.02} rx={r * 1.5} fill={fill} {...line} />
          <rect x={x0} y={y0} width={w} height={0.05} rx={0.02} fill={deep} {...line} />
        </>
      )
      break
    case 'bench':
      body = (
        <>
          {base()}
          <line x1={0} x2={0} y1={y0 + 0.03} y2={d / 2 - 0.03} {...thin} />
        </>
      )
      break
    case 'bed': {
      const pillows = w > 1.3 ? 2 : 1
      const pw = (w - 0.16) / pillows - 0.05
      const start = y0 + 0.08 + 0.58
      body = (
        <>
          <rect x={x0} y={y0} width={w} height={d} rx={r} fill="#FBFAF7" {...line} />
          <rect x={x0} y={y0} width={w} height={0.08} fill={ghost ? fill : '#B99C80'} {...line} />
          {Array.from({ length: pillows }, (_, i) => {
            const cx = pillows === 1 ? 0 : (i === 0 ? -1 : 1) * (pw / 2 + 0.035)
            return <rect key={i} x={cx - pw / 2} y={y0 + 0.14} width={pw} height={0.34} rx={0.06} fill="#FFFFFF" {...thin} strokeOpacity={0.8} />
          })}
          <path d={`M${x0},${start} H${w / 2} V${d / 2 - r} Q${w / 2},${d / 2} ${w / 2 - r},${d / 2} H${x0 + r} Q${x0},${d / 2} ${x0},${d / 2 - r} Z`} fill={fill} {...line} />
          <line x1={x0} x2={w / 2} y1={start + 0.2} y2={start + 0.2} {...thin} />
        </>
      )
      break
    }
    case 'nightstand':
      body = (
        <>
          {base()}
          <circle cx={0} cy={-0.02} r={Math.min(w, d) * 0.3} fill={ghost ? fill : '#FBF7EE'} {...thin} />
        </>
      )
      break
    case 'dresser':
    case 'wardrobe':
      body = (
        <>
          {base()}
          <line x1={x0 + 0.03} x2={w / 2 - 0.03} y1={d / 2 - 0.05} y2={d / 2 - 0.05} {...thin} />
          {model === 'wardrobe' && <line x1={x0 + 0.06} x2={w / 2 - 0.06} y1={0} y2={0} {...thin} strokeDasharray="3 3" />}
        </>
      )
      break
    case 'bookshelf': {
      const n = Math.max(2, Math.round(w / 0.3))
      body = (
        <>
          {base()}
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x0 + (w * (i + 1)) / n} x2={x0 + (w * (i + 1)) / n} y1={y0} y2={d / 2} {...thin} />
          ))}
        </>
      )
      break
    }
    case 'tvConsole':
      body = (
        <>
          {base()}
          <rect x={-Math.min(w * 0.45, 0.72)} y={-0.05} width={Math.min(w * 0.9, 1.45)} height={0.05} fill={ghost ? fill : '#2A2B2E'} {...line} />
        </>
      )
      break
    case 'fireplace':
      body = (
        <>
          {base()}
          <path d={`M${-w * 0.26},${d / 2} L${-w * 0.18},${y0 + 0.08} H${w * 0.18} L${w * 0.26},${d / 2}`} fill={ghost ? fill : '#3A3634'} {...line} />
          <rect x={-w * 0.42} y={d / 2} width={w * 0.84} height={0.4} fill={soft} {...thin} strokeDasharray="4 3" />
        </>
      )
      break
    case 'piano':
      body = (
        <>
          <rect x={x0} y={y0} width={w} height={d - 0.26} fill={fill} {...line} />
          <rect x={x0 + 0.05} y={d / 2 - 0.26} width={w - 0.1} height={0.22} fill="#FFFFFF" {...line} />
          {Array.from({ length: Math.floor((w - 0.1) / 0.1) }, (_, i) => (
            <line key={i} x1={x0 + 0.05 + (i + 1) * 0.1} x2={x0 + 0.05 + (i + 1) * 0.1} y1={d / 2 - 0.26} y2={d / 2 - 0.12} {...thin} />
          ))}
        </>
      )
      break
    case 'rug':
      body = (
        <>
          <rect x={x0} y={y0} width={w} height={d} fill={soft} {...thin} />
          <rect x={x0 + 0.09} y={y0 + 0.09} width={w - 0.18} height={d - 0.18} {...thin} strokeDasharray="2 3" />
        </>
      )
      break
    case 'floorLamp':
      body = (
        <>
          <circle cx={0} cy={0} r={Math.min(w, d) / 2} fill={ghost ? fill : '#FBF7EE'} {...line} />
          <circle cx={0} cy={0} r={Math.min(w, d) * 0.1} fill={stroke} stroke="none" />
        </>
      )
      break
    case 'plant': {
      const R = Math.min(w, d) / 2
      const pts = Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2
        const rr = i % 2 ? R * 0.62 : R
        return `${Math.cos(a) * rr},${Math.sin(a) * rr}`
      }).join(' ')
      body = (
        <>
          <polygon points={pts} fill={ghost ? fill : mix(color, '#ffffff', 0.25)} {...line} strokeLinejoin="round" />
          <circle cx={0} cy={0} r={R * 0.3} fill={ghost ? fill : shade(color, -0.1)} stroke="none" />
        </>
      )
      break
    }
    case 'counter':
    case 'island':
    case 'dishwasher':
      body = (
        <>
          {base({ rx: 0.01 })}
          {model === 'island' && <line x1={x0} x2={w / 2} y1={y0 + Math.max(0.4, d - 0.3)} y2={y0 + Math.max(0.4, d - 0.3)} {...thin} strokeDasharray="4 3" />}
          {model === 'dishwasher' && <path d={`M${x0 + 0.05},${y0 + 0.05} L${w / 2 - 0.05},${d / 2 - 0.05} M${w / 2 - 0.05},${y0 + 0.05} L${x0 + 0.05},${d / 2 - 0.05}`} {...thin} />}
        </>
      )
      break
    case 'kitchenSink': {
      const bw = Math.min(0.8, w * 0.6)
      body = (
        <>
          {base({ rx: 0.01 })}
          <rect x={-bw / 2} y={-d * 0.22} width={bw} height={d * 0.55} rx={0.05} fill="#E6EAEC" {...line} />
          <circle cx={0} cy={y0 + 0.08} r={0.025} fill={stroke} stroke="none" />
        </>
      )
      break
    }
    case 'fridge':
      body = (
        <>
          {base({ rx: 0.02 })}
          <line x1={0} x2={0} y1={d / 2 - 0.12} y2={d / 2} {...thin} />
          <line x1={x0} x2={w / 2} y1={d / 2 - 0.12} y2={d / 2 - 0.12} {...thin} />
        </>
      )
      break
    case 'range':
      body = (
        <>
          {base({ rx: 0.01 })}
          {[-1, 1].flatMap((sx) =>
            [-1, 1].map((sz) => <circle key={`${sx}${sz}`} cx={(sx * w) / 4} cy={(sz * d) / 5 + 0.03} r={Math.min(w, d) * 0.15} {...line} />),
          )}
        </>
      )
      break
    case 'toilet':
      body = (
        <>
          <rect x={-w * 0.45} y={y0} width={w * 0.9} height={0.2} rx={0.03} fill={fill} {...line} />
          <ellipse cx={0} cy={0.05} rx={w * 0.42} ry={d * 0.32} fill={fill} {...line} />
          <ellipse cx={0} cy={0.07} rx={w * 0.28} ry={d * 0.2} {...thin} />
        </>
      )
      break
    case 'bathtub':
      body = (
        <>
          {base({ rx: 0.04 })}
          <rect x={x0 + 0.07} y={y0 + 0.07} width={w - 0.14} height={d - 0.14} rx={Math.min(0.2, d * 0.3)} fill="#EEF4F6" {...line} />
          <circle cx={x0 + 0.2} cy={0} r={0.025} {...thin} />
        </>
      )
      break
    case 'shower':
      body = (
        <>
          {base({ rx: 0.01 })}
          <path d={`M${x0},${y0} L${w / 2},${d / 2} M${w / 2},${y0} L${x0},${d / 2}`} {...thin} />
          <circle cx={0} cy={0} r={0.04} fill={fill} {...line} />
        </>
      )
      break
    case 'vanity': {
      const sinks = w > 1.2 ? 2 : 1
      body = (
        <>
          {base({ rx: 0.01 })}
          {Array.from({ length: sinks }, (_, i) => {
            const cx = sinks === 1 ? 0 : (i === 0 ? -1 : 1) * (w / 4)
            return <ellipse key={i} cx={cx} cy={0.03} rx={0.2} ry={Math.min(0.15, d * 0.3)} fill="#EEF4F6" {...line} />
          })}
        </>
      )
      break
    }
    case 'laundry':
      body = (
        <>
          {base({ rx: 0.02 })}
          <circle cx={0} cy={0.02} r={Math.min(w, d) * 0.33} {...line} />
        </>
      )
      break
    case 'desk':
      body = (
        <>
          {base({ rx: 0.01 })}
          <rect x={-Math.min(0.3, w * 0.25)} y={y0 + 0.08} width={Math.min(0.6, w * 0.5)} height={0.03} fill={ghost ? fill : '#2A2B2E'} stroke="none" />
        </>
      )
      break
    case 'officeChair':
      body = (
        <>
          <circle cx={0} cy={0.02} r={Math.min(w, d) * 0.42} fill={fill} {...line} />
          <path d={`M${-w * 0.38},${y0 + 0.08} Q0,${y0 - 0.02} ${w * 0.38},${y0 + 0.08}`} {...line} strokeWidth={3} />
        </>
      )
      break
    case 'car':
      body = (
        <>
          <rect x={x0} y={y0} width={w} height={d} rx={w * 0.25} fill={fill} {...line} />
          <path d={`M${x0 + 0.12},${y0 + d * 0.28} Q0,${y0 + d * 0.22} ${w / 2 - 0.12},${y0 + d * 0.28}`} {...line} />
          <path d={`M${x0 + 0.12},${y0 + d * 0.74} Q0,${y0 + d * 0.8} ${w / 2 - 0.12},${y0 + d * 0.74}`} {...line} />
          <rect x={x0 + 0.12} y={y0 + d * 0.3} width={w - 0.24} height={d * 0.42} rx={0.12} fill={soft} {...thin} />
        </>
      )
      break
    case 'lounger':
      body = (
        <>
          {base({ rx: 0.04 })}
          <line x1={x0} x2={w / 2} y1={y0 + 0.62} y2={y0 + 0.62} {...line} />
        </>
      )
      break
    case 'column':
      body = <rect x={x0} y={y0} width={w} height={d} fill={ghost ? fill : shade(color, -0.5)} {...line} />
      break
    case 'stairs': {
      const { n } = stairSteps(h)
      const run = d / n
      const tip = y0 + 0.08
      body = (
        <>
          <rect x={x0} y={y0} width={w} height={d} fill={fill} {...line} />
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x0} x2={w / 2} y1={y0 + run * (i + 1)} y2={y0 + run * (i + 1)} {...thin} strokeOpacity={0.7} />
          ))}
          {down ? (
            <>
              <path d={`M0,${y0 + 0.12} V${d / 2 - 0.08}`} {...line} />
              <path d={`M${-0.1},${d / 2 - 0.22} L0,${d / 2 - 0.08} L0.1,${d / 2 - 0.22}`} {...line} strokeLinejoin="round" />
              {/* Text this small in plan units vanishes in WebKit under the plan's geometricPrecision. */}
              <text x={0.07} y={y0 + 0.5} fontSize={0.16} fontWeight={700} fill={stroke} textRendering="auto" style={{ userSelect: 'none' }} transform={`rotate(-90 0.07 ${y0 + 0.5})`}>
                DN
              </text>
            </>
          ) : (
            <>
              <path d={`M0,${d / 2 - 0.12} V${tip}`} {...line} />
              <path d={`M${-0.1},${tip + 0.14} L0,${tip} L0.1,${tip + 0.14}`} {...line} strokeLinejoin="round" />
              <text x={0.07} y={d / 2 - 0.2} fontSize={0.16} fontWeight={700} fill={stroke} textRendering="auto" style={{ userSelect: 'none' }} transform={`rotate(-90 0.07 ${d / 2 - 0.2})`}>
                UP
              </text>
            </>
          )}
        </>
      )
      break
    }
    default:
      body = base()
  }
  // Shapes without an explicit fill stay hollow.
  return <g fill="none">{body}</g>
}
