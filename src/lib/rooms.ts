import type { RoomKind, Units } from '../store/types'
import { FT } from './units'

export interface RoomKindInfo {
  kind: RoomKind
  label: string
  /** Soft plan fill, light and dark theme. */
  fill: string
  fillDark: string
  finish: string
}

export const ROOM_KINDS: RoomKindInfo[] = [
  { kind: 'living', label: 'Living', fill: '#F6EFE4', fillDark: '#3A342C', finish: 'oak' },
  { kind: 'kitchen', label: 'Kitchen', fill: '#EEF0E6', fillDark: '#33362C', finish: 'stone' },
  { kind: 'dining', label: 'Dining', fill: '#F7EDE6', fillDark: '#3B322D', finish: 'oak' },
  { kind: 'bedroom', label: 'Bedroom', fill: '#ECEFF6', fillDark: '#2F333D', finish: 'oak' },
  { kind: 'bath', label: 'Bath', fill: '#E6F1F2', fillDark: '#2B3739', finish: 'tile' },
  { kind: 'office', label: 'Office', fill: '#F2EEF6', fillDark: '#36313D', finish: 'walnut' },
  { kind: 'hall', label: 'Hall', fill: '#F3F2EF', fillDark: '#34332F', finish: 'oak' },
  { kind: 'closet', label: 'Closet', fill: '#F1EFEA', fillDark: '#33312C', finish: 'carpet' },
  { kind: 'laundry', label: 'Laundry', fill: '#EAF1EE', fillDark: '#2D3632', finish: 'tile' },
  { kind: 'garage', label: 'Garage', fill: '#EDEDEB', fillDark: '#323230', finish: 'concrete' },
  { kind: 'outdoor', label: 'Deck', fill: '#EAF0E2', fillDark: '#2E3528', finish: 'deck' },
  { kind: 'other', label: 'Room', fill: '#F2F1EE', fillDark: '#33322F', finish: 'oak' },
]

export const kindInfo = (k: RoomKind) => ROOM_KINDS.find((r) => r.kind === k) ?? ROOM_KINDS[ROOM_KINDS.length - 1]

export interface Finish {
  id: string
  label: string
  color: string
  pattern: 'planks' | 'tiles' | 'noise' | 'boards'
}

export const FINISHES: Finish[] = [
  { id: 'oak', label: 'Oak', color: '#C9A67E', pattern: 'planks' },
  { id: 'walnut', label: 'Walnut', color: '#8B6448', pattern: 'planks' },
  { id: 'ash', label: 'Pale wood', color: '#DCC7A8', pattern: 'planks' },
  { id: 'tile', label: 'Tile', color: '#E4E4E0', pattern: 'tiles' },
  { id: 'stone', label: 'Stone', color: '#CFC9BE', pattern: 'tiles' },
  { id: 'carpet', label: 'Carpet', color: '#CFC6BA', pattern: 'noise' },
  { id: 'concrete', label: 'Concrete', color: '#B5B4AF', pattern: 'noise' },
  { id: 'deck', label: 'Decking', color: '#A98463', pattern: 'boards' },
]

export const finishInfo = (id?: string) => FINISHES.find((f) => f.id === id) ?? FINISHES[0]

export const WALL_COLORS = [
  { color: '#F7F5F0', label: 'Warm white' },
  { color: '#FFFFFF', label: 'Bright white' },
  { color: '#E8E2D6', label: 'Greige' },
  { color: '#DCE3D5', label: 'Sage' },
  { color: '#D7E1EA', label: 'Mist blue' },
  { color: '#EBD9CE', label: 'Blush' },
  { color: '#F1E4C6', label: 'Butter' },
  { color: '#5B6770', label: 'Slate' },
  { color: '#2F3A34', label: 'Forest' },
]

export const DEFAULT_WALL = '#F7F5F0'
export const EXTERIOR_COLOR = '#EFECE6'

export interface RoomPreset {
  kind: RoomKind
  name: string
  imperial: [number, number]
  metric: [number, number]
}

export const ROOM_PRESETS: RoomPreset[] = [
  { kind: 'living', name: 'Living Room', imperial: [16, 18], metric: [5, 5.5] },
  { kind: 'kitchen', name: 'Kitchen', imperial: [12, 14], metric: [3.6, 4.2] },
  { kind: 'dining', name: 'Dining Room', imperial: [12, 12], metric: [3.6, 3.6] },
  { kind: 'bedroom', name: 'Bedroom', imperial: [12, 12], metric: [3.6, 3.6] },
  { kind: 'bedroom', name: 'Primary Bedroom', imperial: [14, 16], metric: [4.2, 4.8] },
  { kind: 'bath', name: 'Bathroom', imperial: [8, 6], metric: [2.4, 1.8] },
  { kind: 'bath', name: 'Powder Room', imperial: [5, 5], metric: [1.5, 1.5] },
  { kind: 'office', name: 'Office', imperial: [10, 10], metric: [3, 3] },
  { kind: 'closet', name: 'Closet', imperial: [6, 5], metric: [1.8, 1.5] },
  { kind: 'laundry', name: 'Laundry', imperial: [6, 8], metric: [1.8, 2.4] },
  { kind: 'hall', name: 'Hallway', imperial: [4, 12], metric: [1.2, 3.6] },
  { kind: 'garage', name: 'Garage', imperial: [20, 20], metric: [6, 6] },
  { kind: 'outdoor', name: 'Deck', imperial: [12, 16], metric: [3.6, 4.8] },
]

export function presetSize(p: RoomPreset, units: Units): [number, number] {
  return units === 'imperial' ? [p.imperial[0] * FT, p.imperial[1] * FT] : p.metric
}

/** Name suggestions per kind, used when a room is re-typed. */
export const KIND_DEFAULT_NAME: Record<RoomKind, string> = {
  living: 'Living Room',
  kitchen: 'Kitchen',
  dining: 'Dining Room',
  bedroom: 'Bedroom',
  bath: 'Bathroom',
  office: 'Office',
  hall: 'Hallway',
  closet: 'Closet',
  laundry: 'Laundry',
  garage: 'Garage',
  outdoor: 'Deck',
  other: 'Room',
}
