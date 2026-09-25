// All lengths are stored in meters. Angles are stored in degrees.

export type Vec2 = { x: number; y: number }

export type Units = 'imperial' | 'metric'

export type RoomKind =
  | 'living'
  | 'kitchen'
  | 'dining'
  | 'bedroom'
  | 'bath'
  | 'office'
  | 'hall'
  | 'closet'
  | 'laundry'
  | 'garage'
  | 'outdoor'
  | 'other'

export interface Room {
  id: string
  name: string
  kind: RoomKind
  points: Vec2[]
  /** Overrides the floor's ceiling height when set. */
  ceilingHeight?: number
  /** Floor finish id, see lib/rooms.ts. */
  finish?: string
  wallColor?: string
}

export type OpeningType = 'door' | 'window' | 'opening' | 'slider'

export interface Opening {
  id: string
  type: OpeningType
  /** Center point, lying on a wall line. */
  x: number
  y: number
  /** Direction of the wall, in degrees. */
  angle: number
  width: number
  height: number
  /** Height of the bottom edge above the floor (windows). */
  sill: number
  /** Door swings to the other side of the wall. */
  flip?: boolean
  /** Hinge on the other end of the door. */
  hinge?: boolean
}

export interface Furniture {
  id: string
  /** Catalog id, e.g. "bed-queen". */
  type: string
  name: string
  x: number
  y: number
  rotation: number
  width: number
  depth: number
  height: number
  color?: string
}

export interface Floor {
  id: string
  name: string
  ceilingHeight: number
  rooms: Room[]
  openings: Opening[]
  furniture: Furniture[]
}

export interface Project {
  version: 1
  name: string
  units: Units
  /** Ordered bottom to top. */
  floors: Floor[]
}

export type Selection =
  | { kind: 'room'; id: string }
  | { kind: 'opening'; id: string }
  /** Walls are derived from rooms, so they're identified by their endpoints. */
  | { kind: 'wall'; id: string }
  | { kind: 'furniture'; id: string }
  | null

export type ViewMode = 'plan' | 'split' | '3d'

export type Tool = 'select' | 'room'
