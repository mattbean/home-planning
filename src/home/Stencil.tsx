import { CATALOG } from '../lib/catalog'
import { FT, formatLength } from '../lib/units'
import { PALETTES, useTheme } from '../lib/theme'
import { FurnitureSymbol } from '../components/plan/symbols'

/** Pixels per meter, the same for every piece. */
const ZOOM = 34

/** Roomy's whole furniture catalog, drawn to one scale like a drafting template. */
export function Stencil() {
  const pal = PALETTES[useTheme()]
  return (
    <figure className="stencil-inner">
      <ul className="stencil-list">
        {CATALOG.map((c) => {
          // Long pieces lie on their side so the sheet stays even.
          const turn = c.depth > c.width * 1.6
          const w = (turn ? c.depth : c.width) * ZOOM
          const h = (turn ? c.width : c.depth) * ZOOM
          const size = `${formatLength(c.width, 'imperial')} × ${formatLength(c.depth, 'imperial')}`
          return (
            <li key={c.type} title={`${c.name}, ${size}`}>
              <svg width={w + 2} height={h + 2} viewBox={`${-w / 2 - 1} ${-h / 2 - 1} ${w + 2} ${h + 2}`} aria-hidden="true">
                <g transform={`rotate(${turn ? 90 : 0}) scale(${ZOOM})`}>
                  <FurnitureSymbol type={c.type} w={c.width} d={c.depth} color={c.color} h={c.height} />
                </g>
              </svg>
              <span className="stencil-name">{c.name}</span>
              <span className="visually-hidden">, {size}</span>
            </li>
          )
        })}
      </ul>
      <figcaption className="stencil-scale">
        <svg width={5 * FT * ZOOM + 2} height="12" aria-hidden="true">
          <path d={`M1 2v8M1 6h${5 * FT * ZOOM}M${5 * FT * ZOOM + 1} 2v8`} stroke={pal.muted} strokeWidth="1.5" fill="none" />
        </svg>
        <span>5 feet</span>
      </figcaption>
    </figure>
  )
}
