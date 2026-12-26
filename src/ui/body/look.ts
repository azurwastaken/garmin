import { Array as Arr, Number as Num, Option, Order, Record as Rec, String as Str } from 'effect'

import { painLevel, structureOf } from '../../anatomy/catalog.ts'
import type { BodyPoint, Catalog, ScenePalette, Tissue } from '../../anatomy/catalog.ts'

// What the body map's scene decides without three.js: each structure's look, what a pointer's
// hits mean, where the label goes.

// One material's look: its colour, its strength (how much it covers what is behind), its fill
// (how much the faces seen straight on are tinted, against the contour's full strength) and, in the
// hologram, whether it is laid over the model's light, which adds up: what hurts or is pointed at,
// so its hue stays its own and reads at once
export interface HoloLook {
  readonly color: string
  readonly opacity: number
  readonly fill: number
  readonly laidOver: boolean
}

// How much each tissue shows when nothing is pinned on it: bones the brightest core
const TISSUE_GLOW: Record<Tissue, number> = {
  bone: 0.6,
  muscle: 0.4,
  tendon: 0.55,
  ligament: 0.55,
  fascia: 0.3,
  cartilage: 0.5,
  bursa: 0.35,
  fat_pad: 0.35,
}

export interface LookState {
  readonly catalog: Catalog
  readonly selected: string | null
  readonly hovered: string | null
  readonly heat: Readonly<Record<string, number>>
  readonly worked?: Readonly<Record<string, 'primary' | 'secondary'>> | undefined
  readonly palette: ScenePalette
}

// A record's own entry (never an inherited key like `constructor`)
const own = <A>(record: Readonly<Record<string, A>> | undefined, id: string): A | undefined =>
  record !== undefined && Rec.has(record, id) ? record[id] : undefined

// What is pointed at, hurts or is worked is filled too, to read as a volume among the contours
export const lookOf = (id: string, state: LookState): HoloLook => {
  const { palette } = state
  if (id === state.selected || id === state.hovered) {
    return { color: palette.highlight, opacity: 1, fill: 0.3, laidOver: true }
  }
  const pain = own(state.heat, id)
  if (pain !== undefined) {
    return { color: palette.pain[painLevel(pain)], opacity: 0.9, fill: 0.35, laidOver: true }
  }
  const role = own(state.worked, id)
  if (role !== undefined) {
    // Many at once and stacked: a lighter fill than a single structure's
    return {
      color: palette.worked[role],
      opacity: role === 'primary' ? 0.85 : 0.55,
      fill: 0.12,
      laidOver: false,
    }
  }
  const kind = structureOf(state.catalog, id)?.kind
  return {
    color: palette.base,
    opacity: kind === undefined ? 0.4 : TISSUE_GLOW[kind],
    fill: 0.04,
    laidOver: false,
  }
}

// One material per look
export const lookKey = (look: HoloLook) =>
  `${look.color}|${look.opacity}|${look.fill}|${look.laidOver ? 'over' : 'added'}`

// The hologram's arrival: once, a line of light goes up the model, from its lowest point to its
// highest, in this many milliseconds
export const SCAN_MS = 1600

// The scan line's height, `elapsed` milliseconds after it started, slow at both ends; null once
// it has passed the top
export const scanHeight = (
  elapsed: number,
  model: { readonly bottom: number; readonly top: number }
): number | null => {
  if (elapsed >= SCAN_MS) {
    return null
  }
  const t = Num.max(elapsed / SCAN_MS, 0)
  return model.bottom + (model.top - model.bottom) * t * t * (3 - 2 * t)
}

const round = (value: number) => Num.round(value, 3)

// A hit point as a note stores it: millimetres
export const pointOf = (point: {
  readonly x: number
  readonly y: number
  readonly z: number
}): BodyPoint => [round(point.x), round(point.y), round(point.z)]

// A pin's mesh name: never a structure's (their ids are [a-z0-9_])
export const PIN = 'pin:'

// What a ray went through, by its mesh's name
export interface Hit {
  readonly name: string
  readonly point: BodyPoint
}

// The structure pointed at: the nearest one, a pin in front or not. `hits` nearest first.
export const hoverOf = (hits: ReadonlyArray<Hit>): { id: string; point: BodyPoint } | null => {
  const hit = Option.getOrUndefined(
    Arr.findFirst(hits, (candidate) => !Str.startsWith(candidate.name, PIN))
  )
  return hit === undefined ? null : { id: hit.name, point: hit.point }
}

export type Click =
  | { readonly tag: 'pin'; readonly time: string }
  | { readonly tag: 'pick'; readonly id: string; readonly point: BodyPoint }
  // On nothing: what was pointed at no longer is
  | { readonly tag: 'missed' }

// What a click means, from its hits (nearest first), what the press before it went through and
// how far the pointer moved since, in pixels. Only what was pressed can be clicked. A pin is drawn
// over the model: the click is the pin's, even with a structure in front. A drag turns the model,
// it does not pick.
export const clickOf = (
  hits: ReadonlyArray<Hit>,
  pressed: ReadonlyArray<Hit>,
  moved: number
): Click | null => {
  if (hits.length === 0) {
    return moved <= 2 ? { tag: 'missed' } : null
  }
  const pin = Option.getOrUndefined(
    Arr.findFirst(
      hits,
      (hit) =>
        Str.startsWith(hit.name, PIN) &&
        Arr.some(pressed, (candidate) => candidate.name === hit.name)
    )
  )
  if (pin !== undefined) {
    return { tag: 'pin', time: Str.slice(pin.name, PIN.length) }
  }
  if (Arr.some(hits, (hit) => Str.startsWith(hit.name, PIN))) {
    return null
  }
  const [nearest] = hits
  return nearest !== undefined && moved <= 4 && hoverOf(pressed) !== null
    ? { tag: 'pick', id: nearest.name, point: nearest.point }
    : null
}

// A pin's target, drawn at least this many CSS pixels across (hologram.ts), and what a finger
// reaches around a pin's middle at least: a finger is wider than a mouse
export const TARGET_ACROSS = 18
export const TOUCH_REACH = 22

// How far around its middle a pin's target is drawn, in CSS pixels: `size` its diameter in metres,
// `perPixel` the metres a CSS pixel spans where it is
export const targetRadius = (size: number, perPixel: number) =>
  Num.max(size / perPixel, TARGET_ACROSS) / 2

// A pin on the screen: its hit, where its middle is and how far around it its target is drawn, in
// CSS pixels
export interface PinOnScreen {
  readonly hit: Hit
  readonly x: number
  readonly y: number
  readonly radius: number
}

// The pin a pointer at `at` lands on: the nearest of those whose target holds it, a touch reaching
// TOUCH_REACH around each middle at least
export const pinAt = (
  pins: ReadonlyArray<PinOnScreen>,
  at: { readonly x: number; readonly y: number },
  touch: boolean
): Hit | null => {
  const away = (pin: PinOnScreen) => Math.hypot(pin.x - at.x, pin.y - at.y)
  const near = Arr.filter(
    pins,
    (pin) => away(pin) <= (touch ? Num.max(pin.radius, TOUCH_REACH) : pin.radius)
  )
  return Arr.isReadonlyArrayNonEmpty(near)
    ? Arr.min(near, Order.mapInput(Num.Order, away)).hit
    : null
}

// Where the label of a point goes on a canvas of this size, in CSS pixels, from the point in
// normalized device coordinates
export const screenOf = (
  ndc: { readonly x: number; readonly y: number },
  size: { readonly width: number; readonly height: number }
): readonly [x: number, y: number] => [
  (ndc.x * size.width) / 2 + size.width / 2,
  -(ndc.y * size.height) / 2 + size.height / 2,
]

// A pain opened from the list: the camera goes round the model's vertical axis to face it, in
// this many milliseconds
export const TURN_MS = 280

// The camera's angle round the vertical axis that faces a point, 0 in front (the model faces +z),
// from the point's offset off that axis; null for a point on it, which faces no side
export const facing = (point: BodyPoint): number | null => {
  const [x, , z] = point
  return Math.hypot(x, z) < 0.02 ? null : Math.atan2(x, z)
}

// The angle the camera is at `elapsed` milliseconds into its turn from `from` to `to`, the short
// way round, slow at both ends; null once it is there
export const turnAngle = (from: number, to: number, elapsed: number): number | null => {
  if (elapsed >= TURN_MS) {
    return null
  }
  const half = Math.PI
  const delta = ((((to - from + half) % (2 * half)) + 2 * half) % (2 * half)) - half
  const t = Num.max(elapsed / TURN_MS, 0)
  return from + delta * t * t * (3 - 2 * t)
}
