import { useEffect, useMemo, useState } from 'react'
import { AppWindow, Columns2, Copy, DoorOpen, FlipHorizontal2, FlipVertical2, Maximize2, PanelLeftOpen, RotateCcw, RotateCw, Trash2, X, Undo2 } from 'lucide-react'
import type { Floor, Furniture, Opening, OpeningType, Room, RoomKind } from '../store/types'
import { commitFloor, getFloor, uid, useFloor, useStore } from '../store/store'
import { area, bounds, isAxisRect } from '../lib/geometry'
import { formatArea, formatLength } from '../lib/units'
import { FINISHES, KIND_DEFAULT_NAME, ROOM_KINDS, WALL_COLORS, DEFAULT_WALL } from '../lib/rooms'
import { deleteRoom, reconcileOpenings, setRectSize } from '../lib/ops'
import { catalogItem, FURNITURE_COLORS, stairSteps } from '../lib/catalog'
import { normalizeRotation } from '../lib/furnitureSnap'
import { furnitureHeight, newOpening, OPENING_LABELS, openingDefaults } from '../lib/factory'
import { computeWalls, openingsOnWall, type Wall } from '../lib/walls'
import { placeOnWall } from '../lib/placement'
import { finishCanvas } from '../lib/finishCanvas'
import { DegreesInput, LengthInput, Segmented, Swatches, TextInput } from './ui/inputs'
import { KindIcon } from './ui/icons'

export function Inspector() {
  const selection = useStore((s) => s.selection)
  const floor = useFloor()
  if (!selection) return null
  const close = () => useStore.getState().select(null)
  if (selection.kind === 'room') {
    const room = floor.rooms.find((r) => r.id === selection.id)
    return room ? <RoomPanel room={room} floor={floor} onClose={close} /> : null
  }
  if (selection.kind === 'furniture') {
    const item = floor.furniture.find((r) => r.id === selection.id)
    return item ? <FurniturePanel item={item} floor={floor} onClose={close} /> : null
  }
  if (selection.kind === 'wall') return <WallPanel wallKey={selection.id} floor={floor} onClose={close} />
  const o = floor.openings.find((r) => r.id === selection.id)
  return o ? <OpeningPanel o={o} onClose={close} /> : null
}

function WallPanel({ wallKey, floor, onClose }: { wallKey: string; floor: Floor; onClose: () => void }) {
  const units = useStore((s) => s.project.units)
  const walls = useMemo(() => computeWalls(floor), [floor])
  const w = walls.find((x) => x.key === wallKey)
  if (!w) return null
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
  const names = [w.left?.name, w.right?.name].filter(Boolean) as string[]
  const where = w.exterior ? `Outside wall of ${names[0] ?? 'this room'}` : `Between ${names[0]} and ${names[1]}`
  const hasFullOpening = openingsOnWall(w, floor.openings).some((o) => o.opening.type === 'opening' && o.s1 - o.s0 > L - 0.2)
  return (
    <Panel title="Wall" onClose={onClose}>
      <div className="wall-title">
        <h3>{formatLength(L, units)} wall</h3>
        <p className="fine">
          {where} · {formatLength(w.thickness, units)} thick
        </p>
      </div>
      <div className="wall-actions">
        <button className="action" onClick={() => addToWall(w, 'door')}>
          <DoorOpen size={18} />
          <span>
            <strong>Add a door</strong>
            <small>Centered — drag it anywhere along the wall</small>
          </span>
        </button>
        <button className="action" onClick={() => addToWall(w, w.exterior ? 'window' : 'opening')}>
          {w.exterior ? <AppWindow size={18} /> : <PanelLeftOpen size={18} />}
          <span>
            <strong>{w.exterior ? 'Add a window' : 'Add a doorway'}</strong>
            <small>{w.exterior ? 'Standard height, above a sill' : 'An opening with no door'}</small>
          </span>
        </button>
        {!w.exterior && !hasFullOpening && (
          <button className="action" onClick={() => openUpWall(w)}>
            <Maximize2 size={18} />
            <span>
              <strong>Open it up</strong>
              <small>Remove this wall — the rooms stay separate spaces</small>
            </span>
          </button>
        )}
        {w.exterior && (
          <button className="action" onClick={() => addToWall(w, 'slider')}>
            <Columns2 size={18} />
            <span>
              <strong>Add a sliding door</strong>
              <small>Great onto a deck or patio</small>
            </span>
          </button>
        )}
      </div>
      <p className="fine">Walls follow the rooms around them. Drag a wall to resize both rooms at once.</p>
    </Panel>
  )
}

function addToWall(w: Wall, type: OpeningType) {
  const st = useStore.getState()
  const units = st.project.units
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
  const o = newOpening(type, units, 0, 0, 0)
  placeOnWall(o, w, 0.5, units)
  if (o.width > L - 0.1) o.width = Math.max(0.3, L - 0.1)
  commitFloor((f) => void f.openings.push(o))
  st.select({ kind: 'opening', id: o.id })
}

export function openUpWall(w: Wall) {
  const st = useStore.getState()
  const units = st.project.units
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
  const o = newOpening('opening', units, 0, 0, 0)
  placeOnWall(o, w, 0.5, units)
  o.width = L
  o.height = w.height
  o.x = (w.a.x + w.b.x) / 2
  o.y = (w.a.y + w.b.y) / 2
  commitFloor((f) => void f.openings.push(o))
  st.select(null)
  st.toastMsg('Wall opened up', true)
}

function Panel({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <aside className="inspector" aria-label={`${title} settings`}>
      <header className="insp-head">
        <span className="insp-kind">{title}</span>
        <button className="icon-btn" onClick={onClose} aria-label="Close" title="Done (Esc)">
          <X size={16} />
        </button>
      </header>
      <div className="insp-body">{children}</div>
    </aside>
  )
}

function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="insp-row">
      <div className="insp-label">
        {label}
        {hint && <span className="insp-hint">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

const updateRoom = (id: string, fn: (r: Room) => void) =>
  commitFloor((f) => {
    const r = f.rooms.find((x) => x.id === id)
    if (r) fn(r)
  })

function RoomPanel({ room, floor, onClose }: { room: Room; floor: Floor; onClose: () => void }) {
  const units = useStore((s) => s.project.units)
  const [renameSignal, setRenameSignal] = useState(0)
  useEffect(() => {
    const h = () => setRenameSignal((n) => n + 1)
    window.addEventListener('hp:rename', h)
    return () => window.removeEventListener('hp:rename', h)
  }, [])
  const rect = isAxisRect(room.points)
  const b = bounds(room.points)
  const sqm = area(room.points)
  const outdoor = room.kind === 'outdoor'
  const setKind = (k: RoomKind) =>
    commitFloor((f) => {
      const r = f.rooms.find((x) => x.id === room.id)
      if (!r) return
      const wasDefault = Object.values(KIND_DEFAULT_NAME).includes(r.name) || /^Room( \d+)?$/.test(r.name)
      r.kind = k
      if (wasDefault) r.name = KIND_DEFAULT_NAME[k]
      r.finish = ROOM_KINDS.find((x) => x.kind === k)?.finish ?? r.finish
      // Decks have no walls of their own, so their doors may need to go.
      reconcileOpenings(f)
    })

  return (
    <Panel title="Room" onClose={onClose}>
      <TextInput className="title-input" value={room.name} onChange={(v) => updateRoom(room.id, (r) => void (r.name = v))} autoFocusSignal={renameSignal} />
      <div className="insp-stat">
        {formatArea(sqm, units)}
        {rect && (
          <span>
            {' '}
            · {formatLength(b.maxX - b.minX, units)} × {formatLength(b.maxY - b.minY, units)}
          </span>
        )}
      </div>

      <Row label="What kind of room?">
        <div className={`kind-grid ${room.kind === 'other' ? 'ask' : ''}`}>
          {ROOM_KINDS.filter((k) => k.kind !== 'other').map((k) => (
            <button key={k.kind} className={`kind ${room.kind === k.kind ? 'on' : ''}`} onClick={() => setKind(k.kind)} title={k.label}>
              <span className="kind-dot" style={{ background: k.fill }}>
                <KindIcon kind={k.kind} size={14} />
              </span>
              <span>{k.label}</span>
            </button>
          ))}
        </div>
      </Row>

      {rect ? (
        <Row label="Size" hint="or drag the walls">
          <div className="pair">
            <LengthInput label="Width" value={b.maxX - b.minX} units={units} min={0.3} onChange={(m) => commitFloor((f) => setRectSize(f, room.id, 'x', m))} />
            <span className="times">×</span>
            <LengthInput label="Length" value={b.maxY - b.minY} units={units} min={0.3} onChange={(m) => commitFloor((f) => setRectSize(f, room.id, 'y', m))} />
          </div>
        </Row>
      ) : (
        <Row label="Size">
          <p className="fine">Custom shape. Drag corners and walls on the plan, or click a measurement to type it.</p>
        </Row>
      )}

      {!outdoor && (
        <Row label="Ceiling height" hint={room.ceilingHeight != null ? undefined : 'same as floor'}>
          <div className="with-action">
            <LengthInput value={room.ceilingHeight} placeholder={formatLength(floor.ceilingHeight, units)} units={units} min={1.8} onChange={(m) => updateRoom(room.id, (r) => void (r.ceilingHeight = m))} aria-label="Ceiling height" />
            {room.ceilingHeight != null && (
              <button className="link" onClick={() => updateRoom(room.id, (r) => void delete r.ceilingHeight)} title="Use the floor's ceiling height">
                <Undo2 size={13} /> Reset
              </button>
            )}
          </div>
          {room.ceilingHeight != null && room.ceilingHeight > floor.ceilingHeight + 0.35 && <p className="fine">Taller than the floor — it'll rise into the floor above, like a double-height room.</p>}
        </Row>
      )}

      <Row label="Floor">
        <div className="finishes">
          {FINISHES.map((f) => (
            <button key={f.id} className={`finish ${room.finish === f.id ? 'on' : ''}`} onClick={() => updateRoom(room.id, (r) => void (r.finish = f.id))} title={f.label}>
              <FinishSwatch id={f.id} />
              <span>{f.label}</span>
            </button>
          ))}
        </div>
      </Row>

      {!outdoor && (
        <Row label="Wall color">
          <Swatches colors={WALL_COLORS.map((c) => c.color)} labels={WALL_COLORS.map((c) => c.label)} value={room.wallColor ?? DEFAULT_WALL} onChange={(c) => updateRoom(room.id, (r) => void (r.wallColor = c))} />
        </Row>
      )}

      <div className="insp-actions">
        <button
          className="btn"
          onClick={() => {
            const copy: Room = { ...structuredClone(room), id: uid(), name: `${room.name} copy` }
            const shift = b.maxX - b.minX
            copy.points = copy.points.map((p) => ({ x: p.x + shift, y: p.y }))
            commitFloor((f) => void f.rooms.push(copy))
            useStore.getState().select({ kind: 'room', id: copy.id })
          }}
        >
          <Copy size={15} /> Duplicate
        </button>
        <button className="btn danger" onClick={() => removeSelection()}>
          <Trash2 size={15} /> Delete
        </button>
      </div>
    </Panel>
  )
}

function FinishSwatch({ id }: { id: string }) {
  const [url, setUrl] = useState<string>('')
  useEffect(() => {
    setUrl(finishCanvas(id).canvas.toDataURL('image/jpeg', 0.7))
  }, [id])
  return <span className="finish-swatch" style={{ backgroundImage: url ? `url(${url})` : undefined, backgroundSize: '160%' }} />
}

const updateItem = (id: string, fn: (r: Furniture) => void) =>
  commitFloor((f) => {
    const r = f.furniture.find((x) => x.id === id)
    if (r) fn(r)
  })

function FurniturePanel({ item, floor, onClose }: { item: Furniture; floor: Floor; onClose: () => void }) {
  const units = useStore((s) => s.project.units)
  const cat = catalogItem(item.type)
  const stairs = item.type === 'stairs'
  const colors = FURNITURE_COLORS.includes(item.color ?? '') || !item.color ? FURNITURE_COLORS : [item.color, ...FURNITURE_COLORS.slice(0, -1)]
  const h = furnitureHeight(item, floor)
  return (
    <Panel title={cat?.name ?? 'Item'} onClose={onClose}>
      <TextInput className="title-input" value={item.name} onChange={(v) => updateItem(item.id, (r) => void (r.name = v))} />
      <Row label="Size">
        <div className="triple">
          <LengthInput label="Width" value={item.width} units={units} onChange={(m) => updateItem(item.id, (r) => void (r.width = m))} />
          <LengthInput label="Depth" value={item.depth} units={units} onChange={(m) => updateItem(item.id, (r) => void (r.depth = m))} />
          {!stairs && <LengthInput label="Height" value={item.height} units={units} min={0.005} onChange={(m) => updateItem(item.id, (r) => void (r.height = m))} />}
        </div>
        {stairs && <p className="fine">Climbs exactly one floor: {stairSteps(h).n} steps of {formatLength(stairSteps(h).rise, units)}.</p>}
        {cat && (item.width !== cat.width || item.depth !== cat.depth || (!stairs && item.height !== cat.height)) && (
          <button className="link" onClick={() => updateItem(item.id, (r) => Object.assign(r, { width: cat.width, depth: cat.depth, height: stairs ? r.height : cat.height }))}>
            <Undo2 size={13} /> Standard size
          </button>
        )}
      </Row>
      <Row label="Rotation" hint="Q / E">
        <div className="rotate-row">
          <button className="btn icon" onClick={() => updateItem(item.id, (r) => void (r.rotation = normalizeRotation(r.rotation - 90)))} title="Rotate left (Q)">
            <RotateCcw size={16} />
          </button>
          <DegreesInput value={item.rotation} onChange={(d) => updateItem(item.id, (r) => void (r.rotation = normalizeRotation(d)))} />
          <button className="btn icon" onClick={() => updateItem(item.id, (r) => void (r.rotation = normalizeRotation(r.rotation + 90)))} title="Rotate right (E)">
            <RotateCw size={16} />
          </button>
        </div>
      </Row>
      <Row label={item.type.startsWith('bed') ? 'Bedding' : 'Color'}>
        <Swatches colors={colors} value={item.color} onChange={(c) => updateItem(item.id, (r) => void (r.color = c))} />
        <label className="custom-color">
          <input type="color" value={item.color ?? '#999999'} onChange={(e) => updateItem(item.id, (r) => void (r.color = e.target.value))} />
          <span>Custom color…</span>
        </label>
      </Row>
      <div className="insp-actions">
        <button className="btn" onClick={() => duplicateSelection()}>
          <Copy size={15} /> Duplicate
        </button>
        <button className="btn danger" onClick={() => removeSelection()}>
          <Trash2 size={15} /> Delete
        </button>
      </div>
    </Panel>
  )
}

const updateOpening = (id: string, fn: (r: Opening) => void) =>
  commitFloor((f) => {
    const r = f.openings.find((x) => x.id === id)
    if (r) fn(r)
  })

function OpeningPanel({ o, onClose }: { o: Opening; onClose: () => void }) {
  const units = useStore((s) => s.project.units)
  return (
    <Panel title={OPENING_LABELS[o.type]} onClose={onClose}>
      <Row label="Type">
        <Segmented<OpeningType>
          small
          value={o.type}
          onChange={(t) =>
            updateOpening(o.id, (r) => {
              // Switching type starts from that type's standard size.
              const d = openingDefaults(t, units)
              r.type = t
              r.width = d.width
              r.height = d.height
              r.sill = d.sill
            })
          }
          options={[
            { value: 'door', label: 'Door' },
            { value: 'window', label: 'Window' },
            { value: 'slider', label: 'Slider' },
            { value: 'opening', label: 'Opening' },
          ]}
        />
      </Row>
      <Row label="Size">
        <div className="triple">
          <LengthInput label="Width" value={o.width} units={units} min={0.2} onChange={(m) => updateOpening(o.id, (r) => void (r.width = m))} />
          <LengthInput label="Height" value={o.height} units={units} min={0.2} onChange={(m) => updateOpening(o.id, (r) => void (r.height = m))} />
          {o.type === 'window' && <LengthInput label="Sill" value={o.sill} units={units} min={0} onChange={(m) => updateOpening(o.id, (r) => void (r.sill = m))} />}
        </div>
      </Row>
      {(o.type === 'door' || o.type === 'slider') && (
        <Row label="Swing" hint="or double-click it">
          <div className="pair-btns">
            <button className="btn" onClick={() => updateOpening(o.id, (r) => void (r.flip = !r.flip))}>
              <FlipVertical2 size={15} /> Flip side
            </button>
            <button className="btn" onClick={() => updateOpening(o.id, (r) => void (r.hinge = !r.hinge))}>
              <FlipHorizontal2 size={15} /> Flip hinge
            </button>
          </div>
        </Row>
      )}
      <div className="insp-actions">
        <button className="btn danger wide" onClick={() => removeSelection()}>
          <Trash2 size={15} /> Delete
        </button>
      </div>
    </Panel>
  )
}

// ── Shared actions (used by keyboard shortcuts too) ────────────────────────

export function removeSelection() {
  const st = useStore.getState()
  const sel = st.selection
  if (!sel) return
  const f = getFloor()
  if (sel.kind === 'wall') {
    const w = computeWalls(f).find((x) => x.key === sel.id)
    if (!w) return
    if (w.exterior) st.toastMsg('Outside walls come from the room shape — drag them to resize, or delete the room')
    else openUpWall(w)
    return
  }
  let label = ''
  commitFloor((fl) => {
    if (sel.kind === 'room') {
      label = fl.rooms.find((r) => r.id === sel.id)?.name ?? 'Room'
      deleteRoom(fl, sel.id)
    } else if (sel.kind === 'furniture') {
      label = fl.furniture.find((r) => r.id === sel.id)?.name ?? 'Item'
      fl.furniture = fl.furniture.filter((x) => x.id !== sel.id)
    } else if (sel.kind === 'opening') {
      label = OPENING_LABELS[fl.openings.find((r) => r.id === sel.id)?.type ?? 'door']
      fl.openings = fl.openings.filter((x) => x.id !== sel.id)
    }
  })
  void f
  st.select(null)
  st.toastMsg(`${label} removed`, true)
}

export function duplicateSelection() {
  const st = useStore.getState()
  const sel = st.selection
  if (sel?.kind === 'furniture') {
    const it = getFloor().furniture.find((x) => x.id === sel.id)
    if (!it) return
    const copy: Furniture = { ...it, id: uid(), x: it.x + 0.3, y: it.y + 0.3 }
    commitFloor((f) => void f.furniture.push(copy))
    st.select({ kind: 'furniture', id: copy.id })
  } else if (sel?.kind === 'room') {
    const room = getFloor().rooms.find((x) => x.id === sel.id)
    if (!room) return
    const b = bounds(room.points)
    const copy: Room = { ...structuredClone(room), id: uid(), name: `${room.name} copy`, points: room.points.map((p) => ({ x: p.x + (b.maxX - b.minX), y: p.y })) }
    commitFloor((f) => void f.rooms.push(copy))
    st.select({ kind: 'room', id: copy.id })
  }
}
