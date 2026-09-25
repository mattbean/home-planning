import { useRef, useState } from 'react'
import { Box, Camera, Check, Columns2, Download, FilePlus2, FolderOpen, Image as ImageIcon, Keyboard, Map as MapIcon, Menu, Moon, Redo2, Sparkles, Sun, SunMoon, Undo2 } from 'lucide-react'
import type { ViewMode } from '../store/types'
import { newProject, useStore } from '../store/store'
import { sampleProject } from '../store/sample'
import { downloadFile, slug, validate } from '../lib/storage'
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
  const narrow = useMedia(NARROW)
  const st = useStore.getState()

  return (
    <header className="topbar">
      <div className="tb-left">
        <Logo />
        <TextInput className="project-name" value={name} onChange={(v) => st.commit((p) => void (p.name = v))} />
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
  if (!past) return null
  return (
    <span className="saved" title="Your plan is saved in this browser automatically">
      <Check size={13} /> Saved
    </span>
  )
}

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
        <button role="menuitem" onClick={act(() => st.replaceProject(newProject(st.project.units), 'Started a fresh plan'))}>
          <FilePlus2 size={16} /> New home
        </button>
        <button role="menuitem" onClick={act(() => st.replaceProject(sampleProject(), 'Opened the sample home — make it yours'))}>
          <Sparkles size={16} /> Open sample home
        </button>
        <button role="menuitem" onClick={() => fileRef.current?.click()}>
          <FolderOpen size={16} /> Open file…
        </button>
        <button
          role="menuitem"
          onClick={act(() => downloadFile(`${slug(st.project.name)}.home.json`, new Blob([JSON.stringify(useStore.getState().project, null, 2)], { type: 'application/json' })))}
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
        <div className="menu-row">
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
