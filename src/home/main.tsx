// The website's home page. The words are plain HTML in home.html; React draws
// the pictures with Roomy's own plan code, so they always match the app.
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Project } from '../store/types'
import { PALETTES, useTheme } from '../lib/theme'
import { listPlans } from '../lib/storage'
import { Hero } from './Hero'
import { Measure } from './Measure'
import { Stencil } from './Stencil'
import { Model } from './Model'
import { Fitted } from './Fitted'
import ranchData from './ranch.json'
import './home.css'

// Claude designed this from one sentence in the MCP evals (mcp/eval.ts, brief 2).
const ranch = ranchData as Project

function Ranch() {
  const theme = useTheme()
  return (
    <Fitted>
      <Model project={ranch} floor={ranch.floors[0]} zoom={40} pad={16} pal={PALETTES[theme]} dark={theme === 'dark'} ground={false} />
    </Fitted>
  )
}

function mount(id: string, node: ReactNode) {
  const el = document.getElementById(id)
  if (el) createRoot(el).render(<StrictMode>{node}</StrictMode>)
}

mount('hero-model', <Hero />)
mount('measure', <Measure />)
mount('stencil', <Stencil />)
mount('ranch', <Ranch />)

// People who already have plans in this browser go straight back to them.
const plans = listPlans().length
if (plans) {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-open-main]')) a.textContent = 'Open your plans'
  const note = document.getElementById('open-note')
  if (note) note.textContent = plans === 1 ? 'Your plan is saved in this browser.' : `Your ${plans} plans are saved in this browser.`
}

// The current Mac release, from the same feed the app updates from.
fetch('/updates/latest.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((m: { version: string; pub_date: string } | null) => {
    const meta = document.getElementById('mac-meta')
    if (!m || !meta) return
    const date = new Date(m.pub_date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
    meta.firstChild!.textContent = `Version ${m.version}, released ${date}. For Macs with Apple silicon, on macOS 13 or later. The first time you open it, macOS asks you to allow it. `
  })
  .catch(() => {})
