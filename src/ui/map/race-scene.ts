import { Array as Arr, Number as Num } from 'effect'

import type { Bounds } from '../../races/terrarium.ts'

import type { TrackPoint } from './track.ts'

// The race map's ground and camera, without a map: the relief's colors and their stops over the
// course's altitudes, which ground is drawn, the flight's and the orbit's cameras, and what a press
// of their buttons does.

export type Center = readonly [lon: number, lat: number]

// The ground, low to high, and its shading: CSS token and fallback (ui/themes.test.ts holds every
// one at 3:1 under the course's marks, and each fallback to the sheet's value)
export const RELIEF = [
  ['--relief-1', '#f2f1ec'],
  ['--relief-2', '#e9e6dd'],
  ['--relief-3', '#e0dcd1'],
  ['--relief-4', '#d8d3c6'],
  ['--relief-5', '#d1cbbe'],
] as const
export const SHADING = {
  shade: ['--relief-shade', '#cdc7ba'],
  light: ['--relief-light', '#ffffff'],
} as const

// The ground under the course: the aerial photos draped on the relief, or the relief tinted by
// altitude and shaded
export type Ground = 'satellite' | 'relief'

// The ground drawn: the visitor's last choice (as stored, anything), the photos by default; the
// relief when the course has no photos
export const groundOf = (stored: string | null, photos: boolean): Ground =>
  photos && stored !== 'relief' ? 'satellite' : 'relief'

// A flat course still counts 20 m of relief (a 30 m ramp)
const MIN_SPAN = 20
// The orbit: its centre reaches the course's in 1 s, then a full turn in 90 s
export const GLIDE_MS = 1000
const ORBIT_DEG_PER_MS = 360 / 90_000

// [altitude, color, altitude, color…] for a color-relief: the colors evenly over the course's middle
// altitude ± 3/4 of its span (at least MIN_SPAN), a quarter of the span past each end; one color,
// one stop; no altitudes, around 0 m. A fold, not a spread: a big GPX has too many points for Math.min.
export const reliefStops = (altitudes: ReadonlyArray<number>, colors: ReadonlyArray<string>) => {
  const [low, high] = Arr.reduce(
    altitudes,
    [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
    ([min, max], altitude) => [Math.min(min, altitude), Math.max(max, altitude)]
  )
  const middle = altitudes.length === 0 ? 0 : (low + high) / 2
  const half = 0.75 * Math.max(altitudes.length === 0 ? 0 : high - low, MIN_SPAN)
  const last = Math.max(1, colors.length - 1)
  return Arr.flatMap(colors, (color, k) => [middle - half + (2 * half * k) / last, color])
}

const bearing = (from: TrackPoint, to: TrackPoint) => {
  const lat1 = (from[1] * Math.PI) / 180
  const lat2 = (to[1] * Math.PI) / 180
  const dLon = ((to[0] - from[0]) * Math.PI) / 180
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  return (Math.atan2(y, x) * 180) / Math.PI
}

// The flight's camera at course point i: there, behind the runner, heading 12 points on (at the
// finish, along the last step); null past the end or on a course of one point
export const followCamera = (track: ReadonlyArray<TrackPoint>, i: number) => {
  const j = Math.min(i, track.length - 2)
  const here = track[i]
  const from = track[j]
  const ahead = track[Math.min(track.length - 1, j + 12)]
  if (here === undefined || from === undefined || ahead === undefined) {
    return null
  }
  const center: [number, number] = [here[0], here[1]]
  return { center, bearing: bearing(from, ahead), pitch: 72, zoom: 14.2 }
}

// The orbit's camera `elapsed` ms in: the centre gliding from `from` to `to`, the bearing turning
export const orbitCamera = (from: Center, to: Center, start: number, elapsed: number) => {
  const t = Math.min(1, Math.max(0, elapsed / GLIDE_MS))
  const center: [number, number] = [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
  ]
  return { center, bearing: start + elapsed * ORBIT_DEG_PER_MS }
}

export type Motion = 'still' | 'flight' | 'orbit'
export type Mode = Exclude<Motion, 'still'>

// A press of a mode's button. It stops a running motion: always its own, and any under reduced
// motion. From still: one step under reduced motion, else that mode.
export const pressed = (motion: Motion, mode: Mode, reduced: boolean): Motion | 'step' => {
  if (motion === mode || (reduced && motion !== 'still')) {
    return 'still'
  }
  return reduced ? 'step' : mode
}

// Whether the visitor's hand moves the map, so stops a flight or an orbit. Under cooperative
// gestures (touch screens) one finger scrolls the page and a plain wheel too: the map takes two
// fingers, and Ctrl or the platform's bypass key with the wheel.
export const touchMovesMap = (cooperative: boolean, touches: number) => !cooperative || touches > 1
export const wheelMovesMap = (cooperative: boolean, ctrl: boolean, bypassed: boolean) =>
  !cooperative || ctrl || bypassed

// A box on the screen (px)
export interface Frame {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
const middleOf = (frame: Frame) => ({
  x: (frame.left + frame.right) / 2,
  y: (frame.top + frame.bottom) / 2,
})
export const frameOf = (points: ReadonlyArray<{ readonly x: number; readonly y: number }>) =>
  Arr.reduce(
    points,
    {
      left: Number.POSITIVE_INFINITY,
      top: Number.POSITIVE_INFINITY,
      right: Number.NEGATIVE_INFINITY,
      bottom: Number.NEGATIVE_INFINITY,
    },
    (frame, { x, y }): Frame => ({
      left: Math.min(frame.left, x),
      top: Math.min(frame.top, y),
      right: Math.max(frame.right, x),
      bottom: Math.max(frame.bottom, y),
    })
  )
// Closer than this, the relief has no more to show
const MAX_CLOSER = 2
// MapLibre fits bounds as if seen from above: tilted, a course is small in the middle of the map.
// How much closer (zoom levels) a course drawn in `drawn` fills `room`, and the point of the screen
// to look at from there, on a screen whose middle is `at`; null when it fills it already.
export const closer = (
  drawn: Frame,
  room: Frame,
  at: { readonly x: number; readonly y: number }
) => {
  const fits = Math.min(
    (room.right - room.left) / Math.max(1, drawn.right - drawn.left),
    (room.bottom - room.top) / Math.max(1, drawn.bottom - drawn.top)
  )
  const scale = Math.min(fits, 2 ** MAX_CLOSER)
  const course = middleOf(drawn)
  const middleOfRoom = middleOf(room)
  return scale > 1
    ? {
        zoom: Math.log2(scale),
        x: course.x - (middleOfRoom.x - at.x) / scale,
        y: course.y - (middleOfRoom.y - at.y) / scale,
      }
    : null
}

// A name on the map: the point it stands on, and its size (px)
export interface NameBox {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
// What stays between two names, and between a name and the map's edge (px)
const NAME_GAP = 4

// How far a name moves to be whole on a map `room` px wide, its point on it
export const inwards = ({ x, width }: Pick<NameBox, 'x' | 'width'>, room: number) => {
  const least = width / 2 + NAME_GAP
  return x < 0 || x > room || least > room / 2
    ? 0
    : Num.clamp(x, { minimum: least, maximum: room - least }) - x
}

const touching = (a: NameBox, b: NameBox) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 + NAME_GAP &&
  a.y - a.height < b.y + NAME_GAP &&
  b.y - b.height < a.y + NAME_GAP

// Which names are written, the first the most important: one that would touch a name already
// written, or what the map keeps for itself (its controls), is not
export const uncrowded = (
  names: ReadonlyArray<NameBox>,
  taken: ReadonlyArray<NameBox> = []
): ReadonlyArray<boolean> =>
  Arr.mapAccum(names, taken, (written, name) =>
    Arr.some(written, (other) => touching(other, name))
      ? [written, false]
      : [[...written, name], true]
  )[1]

export const middle = (bounds: Bounds): Center => [
  (bounds[0] + bounds[2]) / 2,
  (bounds[1] + bounds[3]) / 2,
]
