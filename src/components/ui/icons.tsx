import { Bath, BedDouble, Car, CookingPot, DoorOpen, Laptop, Shirt, Sofa, Square, Trees, UtensilsCrossed, WashingMachine } from 'lucide-react'
import type { RoomKind } from '../../store/types'

const ICONS = {
  living: Sofa,
  kitchen: CookingPot,
  dining: UtensilsCrossed,
  bedroom: BedDouble,
  bath: Bath,
  office: Laptop,
  hall: DoorOpen,
  closet: Shirt,
  laundry: WashingMachine,
  garage: Car,
  outdoor: Trees,
  other: Square,
} satisfies Record<RoomKind, unknown>

export function KindIcon({ kind, size = 16 }: { kind: RoomKind; size?: number }) {
  const I = ICONS[kind]
  return <I size={size} strokeWidth={1.8} />
}

/** The app mark: a little house outline. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" role="img" aria-label="Roomy">
      <title>Roomy</title>
      <path d="M3.5 10.2 12 3.5l8.5 6.7V20a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5v-9.8Z" fill="var(--accent)" />
      <path d="M9 20.5v-5.5h6v5.5" stroke="#fff" strokeWidth={1.8} strokeLinejoin="round" />
    </svg>
  )
}
