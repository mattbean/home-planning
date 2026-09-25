import { useMemo, useRef, useState } from 'react'
import { ChevronDown, Copy, MoreHorizontal, PenLine, Plus, Search, Trash2, X, ArrowUp, ArrowDown } from 'lucide-react'
import type { Floor, OpeningType } from '../store/types'
import { newFloor, uid, useStore, type Placement } from '../store/store'
import { CATALOG, CATEGORIES, type CatalogItem } from '../lib/catalog'
import { kindInfo, presetSize, ROOM_PRESETS } from '../lib/rooms'
import { formatArea, formatLength } from '../lib/units'
import { area } from '../lib/geometry'
import { SLAB } from '../lib/walls'
import { OPENING_LABELS, openingDefaults } from '../lib/factory'
import { FurnitureSymbol } from './plan/symbols'
import { LengthInput, TextInput } from './ui/inputs'
import { useTheme } from '../lib/theme'

export function Sidebar() {
  return (
    <aside className="sidebar">
      <FloorStack />
      <Library />
    </aside>
  )
}

// ── Floors ─────────────────────────────────────────────────────────────────

function FloorStack() {
  const floors = useStore((s) => s.project.floors)
  const floorId = useStore((s) => s.floorId)
  const units = useStore((s) => s.project.units)
  const [menu, setMenu] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

  const addFloor = (where: 'above' | 'below') => {
    const st = useStore.getState()
    const names = where === 'above' ? ['Upstairs', 'Top floor', 'Attic'] : ['Basement', 'Lower level']
    const existing = new Set(st.project.floors.map((f) => f.name))
    const name = names.find((n) => !existing.has(n)) ?? `Floor ${st.project.floors.length + 1}`
    const f = newFloor(name, units)
    const ref = st.project.floors.find((x) => x.id === st.floorId)
    if (ref) f.ceilingHeight = ref.ceilingHeight
    st.commit((p) => {
      if (where === 'above') p.floors.push(f)
      else p.floors.unshift(f)
    })
    st.setFloor(f.id)
    st.toastMsg(where === 'above' ? `${name} added — the floor below shows as a guide for tracing` : `${name} added`)
  }

  const total = floors.reduce((a, f) => a + f.rooms.filter((r) => r.kind !== 'outdoor').reduce((b, r) => b + area(r.points), 0), 0)
  return (
    <section className="floors">
      <div className="section-head">
        <h2>Floors</h2>
        {total > 0 && floors.length > 1 && <span className="section-meta" title="Total indoor floor area">{formatArea(total, units)} total</span>}
      </div>
      <ol className="floor-list">
        <li className="floor add-floor">
          <button className="floor-main" onClick={() => addFloor('above')}>
            <span className="floor-glyph add" aria-hidden>
              <Plus size={13} />
            </span>
            <span className="floor-text">
              <span className="floor-name">Add a floor</span>
            </span>
          </button>
        </li>
        {[...floors].reverse().map((f) => {
          const active = f.id === floorId
          const sqm = f.rooms.filter((r) => r.kind !== 'outdoor').reduce((a, r) => a + area(r.points), 0)
          return (
            <li key={f.id} className={`floor ${active ? 'active' : ''}`}>
              <button
                className="floor-main"
                onClick={() => {
                  if (active) setEditing(editing === f.id ? null : f.id)
                  else {
                    useStore.getState().setFloor(f.id)
                    setEditing(null)
                  }
                }}
              >
                <span className="floor-glyph" aria-hidden>
                  <span className="floor-level">{floors.indexOf(f) + 1}</span>
                </span>
                <span className="floor-text">
                  <span className="floor-name">{f.name}</span>
                  <span className="floor-sub">
                    {formatLength(f.ceilingHeight, units)} ceilings{sqm > 0 ? ` · ${formatArea(sqm, units)}` : ''}
                  </span>
                </span>
                {active && <ChevronDown size={15} className={`floor-chev ${editing === f.id ? 'open' : ''}`} />}
              </button>
              <button className="icon-btn floor-more" onClick={() => setMenu(menu === f.id ? null : f.id)} title="Floor options" aria-label={`${f.name} options`}>
                <MoreHorizontal size={16} />
              </button>
              {menu === f.id && <FloorMenu floor={f} onClose={() => setMenu(null)} onRename={() => setEditing(f.id)} addBelow={() => addFloor('below')} />}
              {active && editing === f.id && <FloorSettings floor={f} />}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function FloorSettings({ floor }: { floor: Floor }) {
  const units = useStore((s) => s.project.units)
  const update = (fn: (f: Floor) => void) =>
    useStore.getState().commit((p) => {
      const f = p.floors.find((x) => x.id === floor.id)
      if (f) fn(f)
    })
  return (
    <div className="floor-settings">
      <label className="field">
        <span className="field-label">Name</span>
        <span className="field-box">
          <TextInput value={floor.name} onChange={(v) => update((f) => void (f.name = v))} />
        </span>
      </label>
      <LengthInput
        label="Ceiling height"
        value={floor.ceilingHeight}
        units={units}
        min={1.8}
        onChange={(m) =>
          update((f) => {
            f.ceilingHeight = m
            for (const it of f.furniture) if (it.type === 'stairs') it.height = m + SLAB
          })
        }
      />
      <p className="fine">Rooms can override this in their own settings — great for vaulted living rooms.</p>
    </div>
  )
}

function FloorMenu({ floor, onClose, onRename, addBelow }: { floor: Floor; onClose: () => void; onRename: () => void; addBelow: () => void }) {
  const floors = useStore((s) => s.project.floors)
  const idx = floors.findIndex((f) => f.id === floor.id)
  const act = (fn: () => void) => () => {
    fn()
    onClose()
  }
  const st = useStore.getState()
  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div className="menu floor-menu" role="menu">
        <button role="menuitem" onClick={act(() => {
          st.setFloor(floor.id)
          onRename()
        })}>
          <PenLine size={15} /> Rename & ceiling height
        </button>
        <button role="menuitem" onClick={act(() => {
          const copy: Floor = JSON.parse(JSON.stringify(floor))
          copy.id = uid()
          copy.name = `${floor.name} copy`
          for (const r of copy.rooms) r.id = uid()
          for (const o of copy.openings) o.id = uid()
          for (const f of copy.furniture) f.id = uid()
          st.commit((p) => void p.floors.splice(idx + 1, 0, copy))
          st.setFloor(copy.id)
          st.toastMsg('Floor duplicated above')
        })}>
          <Copy size={15} /> Duplicate floor
        </button>
        <button role="menuitem" onClick={act(addBelow)}>
          <Plus size={15} /> Add a floor below
        </button>
        {idx < floors.length - 1 && (
          <button role="menuitem" onClick={act(() => st.commit((p) => void p.floors.splice(idx, 2, p.floors[idx + 1], p.floors[idx])))}>
            <ArrowUp size={15} /> Move up
          </button>
        )}
        {idx > 0 && (
          <button role="menuitem" onClick={act(() => st.commit((p) => void p.floors.splice(idx - 1, 2, p.floors[idx], p.floors[idx - 1])))}>
            <ArrowDown size={15} /> Move down
          </button>
        )}
        <hr />
        <button
          role="menuitem"
          className="danger"
          disabled={floors.length === 1}
          onClick={act(() => {
            const next = floors[idx === 0 ? 1 : idx - 1]
            st.commit((p) => void p.floors.splice(idx, 1))
            st.setFloor(next.id)
            st.toastMsg(`${floor.name} removed`, true)
          })}
        >
          <Trash2 size={15} /> Delete floor
        </button>
      </div>
    </>
  )
}

// ── Library ────────────────────────────────────────────────────────────────

const OPENINGS: OpeningType[] = ['door', 'window', 'slider', 'opening']

function startPlacing(payload: Placement, e: React.PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  const st = useStore.getState()
  st.select(null)
  if (st.tool !== 'select') st.setTool('select')
  st.setPlacing({ payload, mode: 'drag', x: e.clientX, y: e.clientY, session: Date.now() + Math.random() })
}

function Library() {
  const [q, setQ] = useState('')
  const units = useStore((s) => s.project.units)
  const tool = useStore((s) => s.tool)
  const theme = useTheme()
  const listRef = useRef<HTMLDivElement>(null)
  const query = q.trim().toLowerCase()
  const match = (text: string) => !query || text.toLowerCase().includes(query)

  const rooms = ROOM_PRESETS.map((p, i) => ({ p, i })).filter(({ p }) => match(`${p.name} ${p.kind} room`))
  const openings = OPENINGS.filter((t) => match(`${OPENING_LABELS[t]} door window wall`))
  const byCat = useMemo(() => {
    const m = new Map<string, CatalogItem[]>()
    for (const c of CATALOG) {
      if (!match(`${c.name} ${c.keywords ?? ''} ${c.category}`)) continue
      m.set(c.category, [...(m.get(c.category) ?? []), c])
    }
    return m
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps

  const jump = (id: string) => listRef.current?.querySelector(`#lib-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const empty = !rooms.length && !openings.length && !byCat.size

  return (
    <section className="library">
      <div className="section-head">
        <h2>Add to your plan</h2>
      </div>
      <div className="search">
        <Search size={15} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search sofa, bed, window…"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQ('')
            e.stopPropagation()
          }}
          aria-label="Search the library"
        />
        {q && (
          <button className="icon-btn tiny" onClick={() => setQ('')} aria-label="Clear search">
            <X size={14} />
          </button>
        )}
      </div>
      {!query && (
        <div className="jump">
          {[['rooms', 'Rooms'], ['openings', 'Doors'], ...CATEGORIES.map((c) => [c.id, c.label.split(' ')[0]])].map(([id, label]) => (
            <button key={id} onClick={() => jump(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="lib-scroll" ref={listRef}>
        {empty && <p className="lib-empty">Nothing matches “{q}”.</p>}

        {(!query || rooms.length > 0) && (
          <div className="lib-group" id="lib-rooms">
            <h3>Rooms</h3>
            {!query && (
              <button className={`draw-btn ${tool === 'room' ? 'on' : ''}`} onClick={() => useStore.getState().setTool(tool === 'room' ? 'select' : 'room')}>
                <PenLine size={16} />
                <span>
                  <strong>Draw a room</strong>
                  <small>Any size or shape</small>
                </span>
                <kbd>R</kbd>
              </button>
            )}
            <div className="tiles">
              {rooms.map(({ p, i }) => {
                const [w, d] = presetSize(p, units)
                const info = kindInfo(p.kind)
                const k = 46 / Math.max(w, d)
                return (
                  <button key={i} className="tile" onPointerDown={(e) => startPlacing({ kind: 'room', preset: i }, e)} title={`Drag onto the plan, or click then click where it goes`}>
                    <span className="tile-art">
                      <svg width={52} height={52} viewBox="-26 -26 52 52">
                        <rect x={(-w * k) / 2} y={(-d * k) / 2} width={w * k} height={d * k} rx={1.5} fill={theme === 'dark' ? info.fillDark : info.fill} stroke="currentColor" strokeWidth={2.2} />
                      </svg>
                    </span>
                    <span className="tile-name">{p.name}</span>
                    <span className="tile-sub">
                      {formatLength(w, units)} × {formatLength(d, units)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {openings.length > 0 && (
          <div className="lib-group" id="lib-openings">
            <h3>Doors & windows</h3>
            <div className="tiles">
              {openings.map((t) => {
                const d = openingDefaults(t, units)
                return (
                  <button key={t} className="tile" onPointerDown={(e) => startPlacing({ kind: 'opening', type: t }, e)} title="Drop onto any wall">
                    <span className="tile-art">
                      <OpeningGlyph type={t} />
                    </span>
                    <span className="tile-name">{OPENING_LABELS[t]}</span>
                    <span className="tile-sub">{formatLength(d.width, units)} wide</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {CATEGORIES.filter((c) => byCat.has(c.id)).map((c) => (
          <div className="lib-group" id={`lib-${c.id}`} key={c.id}>
            <h3>{c.label}</h3>
            <div className="tiles">
              {byCat.get(c.id)!.map((item) => (
                <FurnitureTile key={item.type} item={item} units={units} />
              ))}
            </div>
          </div>
        ))}
        <p className="lib-foot">Drag anything onto the plan or the 3D view. Or click it, then click where it goes.</p>
      </div>
    </section>
  )
}

function FurnitureTile({ item, units }: { item: CatalogItem; units: 'imperial' | 'metric' }) {
  const s = 44 / Math.max(item.width, item.depth, 0.5)
  return (
    <button className="tile" onPointerDown={(e) => startPlacing({ kind: 'furniture', type: item.type }, e)} title={item.wall ? 'Snaps flush against walls' : 'Drag onto the plan'}>
      <span className="tile-art">
        <svg width={52} height={52} viewBox="-26 -26 52 52">
          <g transform={`scale(${s})`}>
            <FurnitureSymbol type={item.type} w={item.width} d={item.depth} color={item.color} h={3} />
          </g>
        </svg>
      </span>
      <span className="tile-name">{item.name}</span>
      <span className="tile-sub">
        {formatLength(item.width, units)} × {formatLength(item.depth, units)}
      </span>
    </button>
  )
}

function OpeningGlyph({ type }: { type: OpeningType }) {
  const wall = <path d="M-24,6 H-14 M14,6 H24" stroke="currentColor" strokeWidth={5} />
  return (
    <svg width={52} height={52} viewBox="-26 -26 52 52">
      {wall}
      {type === 'door' && (
        <>
          <path d="M-13,6 V-20" stroke="currentColor" strokeWidth={2} />
          <path d="M-13,-20 A26,26 0 0 1 13,6" fill="none" stroke="currentColor" strokeWidth={1.2} strokeDasharray="3 2" opacity={0.6} />
        </>
      )}
      {type === 'window' && (
        <>
          <path d="M-14,3.5 H14 M-14,6 H14 M-14,8.5 H14" stroke="#7FA7C4" strokeWidth={1.4} />
          <path d="M-14,1 V11 M14,1 V11" stroke="currentColor" strokeWidth={1.5} />
        </>
      )}
      {type === 'slider' && (
        <>
          <path d="M-14,4 H2 M-2,8 H14" stroke="#7FA7C4" strokeWidth={3} />
          <path d="M-14,1 V11 M14,1 V11" stroke="currentColor" strokeWidth={1.5} />
        </>
      )}
      {type === 'opening' && <path d="M-14,1 V11 M14,1 V11" stroke="currentColor" strokeWidth={1.5} />}
    </svg>
  )
}
