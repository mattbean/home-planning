import { useEffect, useRef, useState } from 'react'
import { Box, Camera, ChevronDown, Copy, Trash2, Check, Columns2, Download, FilePlus2, FolderOpen, Image as ImageIcon, Keyboard, Laptop, Map as MapIcon, MessageSquare, Menu, Moon, Redo2, RefreshCw, Sparkles, Sun, SunMoon, TriangleAlert, Undo2 } from 'lucide-react'
import type { ViewMode } from '../store/types'
import { newProject, useStore } from '../store/store'
import { listPlans, loadPlan, slug, timeAgo, validate } from '../lib/storage'
import { host, saveFile } from '../lib/host'
import { checkForUpdates, installUpdate } from '../lib/updates'
import { isTauri } from '@tauri-apps/api/core'
import { area } from '../lib/geometry'
import { formatArea } from '../lib/units'
import { getThemePref, setThemePref, useTheme, type ThemePref } from '../lib/theme'
import { Logo } from './ui/icons'
import { Segmented, TextInput } from './ui/inputs'
import { NARROW, useMedia } from '../lib/useMedia'

export function TopBar() {
  const name = useStore((s) => s.project.name)
  const view = useStore((s) => s.view)
  const units = useStore((s) => s.project.units)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const [menu, setMenu] = useState(false)
  const [plans, setPlans] = useState(false)
  const narrow = useMedia(NARROW)
  const st = useStore.getState()

  return (
    <header className="topbar">
      <div className="tb-left">
        <Logo />
        <TextInput className="project-name" value={name} onChange={(v) => st.commit((p) => void (p.name = v))} />
        <button className={`icon-btn plans-btn ${plans ? 'on' : ''}`} onClick={() => setPlans(!plans)} title="Your plans" aria-label="Your plans">
          <ChevronDown size={16} />
        </button>
        {plans && <PlansMenu onClose={() => setPlans(false)} />}
        <SavedBadge />
      </div>

      <div className="tb-center">
        <Segmented<ViewMode>
          value={narrow && view === 'split' ? 'plan' : view}
          onChange={(v) => st.setView(v)}
          options={[
            { value: 'plan', label: <><MapIcon size={15} /> Plan</>, title: 'Floor plan only (1)' },
            ...(narrow ? [] : [{ value: 'split' as const, label: <><Columns2 size={15} /> Split</>, title: 'Plan and 3D side by side (2)' }]),
            { value: '3d', label: <><Box size={15} /> 3D</>, title: '3D only (3)' },
          ]}
        />
      </div>

      <div className="tb-right">
        <button className="icon-btn" disabled={!canUndo} onClick={() => st.undo()} title="Undo (⌘Z)" aria-label="Undo">
          <Undo2 size={17} />
        </button>
        {!narrow && (
          <>
            <button className="icon-btn" disabled={!canRedo} onClick={() => st.redo()} title="Redo (⇧⌘Z)" aria-label="Redo">
              <Redo2 size={17} />
            </button>
            <span className="tb-sep" />
            <Segmented
              small
              value={units}
              onChange={(u) => st.setUnits(u)}
              options={[
                { value: 'imperial', label: 'ft', title: 'Feet & inches' },
                { value: 'metric', label: 'm', title: 'Meters' },
              ]}
            />
          </>
        )}
        <UpdateButton />
        <button className={`icon-btn ${menu ? 'on' : ''}`} onClick={() => setMenu(!menu)} aria-label="Menu" title="Menu">
          <Menu size={18} />
        </button>
        {menu && <MainMenu onClose={() => setMenu(false)} />}
      </div>
    </header>
  )
}

function SavedBadge() {
  const past = useStore((s) => s.past.length)
  const error = useStore((s) => s.saveError)
  if (error)
    return (
      <span className="saved failed" title={`${error}\nRoomy tries again with your next change.`}>
        <TriangleAlert size={13} /> Not saved
      </span>
    )
  if (!past) return null
  return (
    <span className="saved" title={isTauri() ? 'Saved on this Mac automatically, in ~/Library/Application Support/com.mattbean.roomy/Plans' : 'Your plan is saved in this browser automatically'}>
      <Check size={13} /> Saved
    </span>
  )
}

/** In the Mac app: offers a newer version once the website has one. */
function UpdateButton() {
  const update = useStore((s) => s.update)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!isTauri()) return
    // Checked shortly after launch, so it never slows opening the app.
    const t = setTimeout(() => void checkForUpdates({ quiet: true }), 3000)
    return () => clearTimeout(t)
  }, [])
  if (!update) return null
  return (
    <button
      className="btn primary small update-btn"
      disabled={busy}
      title={update.body ? `What's new: ${update.body}` : 'Installs the update and restarts Roomy. Your plans are saved first.'}
      onClick={async () => {
        setBusy(true)
        try {
          await installUpdate(update)
        } catch (e) {
          console.error(e)
          setBusy(false)
          useStore.getState().toastMsg("Couldn't install the update. Try again later.")
        }
      }}
    >
      <RefreshCw size={14} className={busy ? 'spin' : ''} /> {busy ? 'Updating…' : `Update to ${update.version}`}
    </button>
  )
}

/** The website offers the Mac app; the app itself, a file opened from disk, or an embedding host don't. */
const offersMacApp = () => !isTauri() && location.protocol.startsWith('http') && !host()

function MainMenu({ onClose }: { onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const view = useStore((s) => s.view)
  useTheme()
  const theme = getThemePref()
  const st = useStore.getState()
  const act = (fn: () => void) => () => {
    fn()
    onClose()
  }
  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div className="menu main-menu" role="menu">
        <button role="menuitem" onClick={act(() => st.replaceProject(newProject(st.project.units), 'Started a new plan — your others are under the name menu'))}>
          <FilePlus2 size={16} /> New plan
        </button>
        <button role="menuitem" onClick={act(() => st.duplicatePlan())}>
          <Copy size={16} /> Duplicate this plan
        </button>
        <button role="menuitem" onClick={act(() => st.openSample())}>
          <Sparkles size={16} /> Open sample home
        </button>
        <button role="menuitem" onClick={() => fileRef.current?.click()}>
          <FolderOpen size={16} /> Open file…
        </button>
        <button
          role="menuitem"
          onClick={act(async () => {
            const res = await saveFile(`${slug(st.project.name)}.home.json`, new Blob([JSON.stringify(useStore.getState().project, null, 2)], { type: 'application/json' }))
            if (res === 'failed') st.toastMsg("Couldn't save the file here")
          })}
        >
          <Download size={16} /> Save to file
        </button>
        <hr />
        <button
          role="menuitem"
          onClick={act(() => {
            const s = useStore.getState()
            const floor = s.project.floors.find((f) => f.id === s.floorId)!
            import('./exportPlan')
              .then((m) => m.exportPlanPNG(s.project, floor))
              .catch(() => s.toastMsg("Couldn't export the image"))
          })}
        >
          <ImageIcon size={16} /> Download floor plan image
        </button>
        <button role="menuitem" disabled={view === 'plan'} onClick={act(() => import('./exportPlan').then((m) => m.export3DPNG(useStore.getState().project)))}>
          <Camera size={16} /> Download 3D snapshot
        </button>
        <hr />
        <div className="menu-row narrow-only">
          <span>Units</span>
          <Segmented
            small
            value={useStore.getState().project.units}
            onChange={(u) => st.setUnits(u)}
            options={[
              { value: 'imperial', label: 'Feet', title: 'Feet & inches' },
              { value: 'metric', label: 'Meters', title: 'Meters' },
            ]}
          />
        </div>
        <div className="menu-row">
          <span>Theme</span>
          <Segmented<ThemePref>
            small
            value={theme}
            onChange={(t) => setThemePref(t)}
            options={[
              { value: 'system', label: <SunMoon size={14} />, title: 'Match system' },
              { value: 'light', label: <Sun size={14} />, title: 'Light' },
              { value: 'dark', label: <Moon size={14} />, title: 'Dark' },
            ]}
          />
        </div>
        <button role="menuitem" onClick={act(() => st.set({ shortcutsOpen: true }))}>
          <Keyboard size={16} /> Keyboard shortcuts
        </button>
        {isTauri() && (
          <>
            <button role="menuitem" onClick={act(() => st.set({ connectOpen: true }))}>
              <MessageSquare size={16} /> Connect to Claude…
            </button>
            <button role="menuitem" onClick={act(() => void checkForUpdates({ quiet: false }))}>
              <RefreshCw size={16} /> Check for updates…
            </button>
          </>
        )}
        {offersMacApp() && (
          <button role="menuitem" onClick={act(() => location.assign('/download'))}>
            <Laptop size={16} /> Get the Mac app
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            try {
              const p = validate(JSON.parse(await file.text()))
              if (!p) throw new Error('bad')
              st.replaceProject(p, `Opened ${p.name}`)
            } catch {
              st.toastMsg("That file doesn't look like a home plan")
            }
            onClose()
          }}
        />
      </div>
    </>
  )
}

function PlansMenu({ onClose }: { onClose: () => void }) {
  const planId = useStore((s) => s.planId)
  const units = useStore((s) => s.project.units)
  const [list, setList] = useState(() => listPlans())
  const [confirm, setConfirm] = useState<string | null>(null)
  const st = useStore.getState()
  // Make sure the open plan is listed even before its first autosave.
  const current = useStore((s) => s.project)
  const items = list.some((p) => p.id === planId) ? list : [{ id: planId, name: current.name, updated: Date.now() }, ...list]
  const areaOf = (id: string) => {
    const p = id === planId ? current : loadPlan(id)
    if (!p) return ''
    const sqm = p.floors.reduce((a, f) => a + f.rooms.filter((r) => r.kind !== 'outdoor').reduce((b, r) => b + area(r.points), 0), 0)
    const floors = p.floors.length
    return `${sqm > 0 ? formatArea(sqm, units) : 'Empty'} · ${floors} floor${floors > 1 ? 's' : ''}`
  }
  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div className="menu plans-menu" role="menu">
        <div className="menu-title">Your plans</div>
        <div className="plans-list">
          {items.map((p) => (
            <div key={p.id} className={`plan-row ${p.id === planId ? 'current' : ''}`}>
              <button
                className="plan-open"
                onClick={() => {
                  if (p.id !== planId) st.openPlan(p.id)
                  onClose()
                }}
              >
                <span className="plan-name">{p.id === planId ? current.name : p.name}</span>
                <span className="plan-meta">
                  {areaOf(p.id)} · {p.id === planId ? 'open now' : timeAgo(p.updated)}
                </span>
              </button>
              {confirm === p.id ? (
                <button
                  className="plan-del confirm"
                  onClick={() => {
                    st.deletePlan(p.id)
                    setConfirm(null)
                    setList(listPlans())
                  }}
                >
                  Delete?
                </button>
              ) : (
                <button className="icon-btn plan-del" onClick={() => setConfirm(p.id)} title="Delete this plan" aria-label={`Delete ${p.name}`}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
        <hr />
        <button role="menuitem" onClick={() => (st.duplicatePlan(), onClose())}>
          <Copy size={16} /> Duplicate to try a variation
        </button>
        <button role="menuitem" onClick={() => (st.replaceProject(newProject(st.project.units), 'Started a new plan'), onClose())}>
          <FilePlus2 size={16} /> New blank plan
        </button>
      </div>
    </>
  )
}
