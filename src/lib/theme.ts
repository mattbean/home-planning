import { useSyncExternalStore } from 'react'

export type ThemePref = 'system' | 'light' | 'dark'
const KEY = 'homeplanner.theme'

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

let pref: ThemePref = readPref()
const listeners = new Set<() => void>()
const mq = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null
const root = typeof document !== 'undefined' ? document.documentElement : null
// A hosting shell may stamp its own theme on the root element; "system"
// then means following the host.
let hostTheme: string | undefined = root?.dataset.theme
let written: string | undefined = hostTheme

function resolved(): 'light' | 'dark' {
  if (pref !== 'system') return pref
  if (hostTheme === 'light' || hostTheme === 'dark') return hostTheme
  return mq?.matches ? 'dark' : 'light'
}

function apply() {
  if (!root) return
  const want = pref === 'system' ? hostTheme : pref
  written = want
  if (root.dataset.theme !== want) {
    if (want) root.dataset.theme = want
    else delete root.dataset.theme
  }
  listeners.forEach((l) => l())
}

mq?.addEventListener('change', () => listeners.forEach((l) => l()))
if (root && typeof MutationObserver !== 'undefined')
  new MutationObserver(() => {
    // Observer callbacks arrive later; ignore the values we wrote ourselves.
    if (root.dataset.theme === written) return
    hostTheme = root.dataset.theme
    if (pref !== 'system') apply()
    else listeners.forEach((l) => l())
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
apply()

export function setThemePref(p: ThemePref) {
  pref = p
  try {
    localStorage.setItem(KEY, p)
  } catch {
    // Not persisted; the choice still applies for this visit.
  }
  apply()
}

export function getThemePref() {
  return pref
}

export function useTheme(): 'light' | 'dark' {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    resolved,
    () => 'light',
  )
}

export interface Palette {
  paper: string
  gridMinor: string
  gridMajor: string
  wall: string
  ghost: string
  text: string
  muted: string
  accent: string
  accentSoft: string
  glass: string
  handle: string
  label: string
  labelText: string
}

export const PALETTES: Record<'light' | 'dark', Palette> = {
  light: {
    paper: '#FBFAF7',
    gridMinor: 'rgba(60,50,40,0.055)',
    gridMajor: 'rgba(60,50,40,0.11)',
    wall: '#2B2C2F',
    ghost: 'rgba(60,60,70,0.16)',
    text: '#1E1F22',
    muted: '#74777E',
    accent: '#E5573F',
    accentSoft: 'rgba(229,87,63,0.10)',
    glass: '#8DB4CF',
    handle: '#FFFFFF',
    label: '#FFFFFF',
    labelText: '#1E1F22',
  },
  dark: {
    paper: '#1A1B1E',
    gridMinor: 'rgba(255,255,255,0.035)',
    gridMajor: 'rgba(255,255,255,0.075)',
    wall: '#E7E5E0',
    ghost: 'rgba(230,230,240,0.14)',
    text: '#F1F0ED',
    muted: '#A0A3A9',
    accent: '#FF7A63',
    accentSoft: 'rgba(255,122,99,0.14)',
    glass: '#7FA9C6',
    handle: '#1A1B1E',
    label: '#2A2B2F',
    labelText: '#F1F0ED',
  },
}

export const usePalette = () => PALETTES[useTheme()]
