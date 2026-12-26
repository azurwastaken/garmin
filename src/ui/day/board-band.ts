import { Array as Arr, Number as Num, pipe } from 'effect'

import type { Moment, MomentPlace } from '../../day/day.ts'

import { lastingOf, lastNightOf, spanOf, tonightOf } from './dial.ts'
import type { Nights, Stop } from './dial.ts'

// The day as a band of 24 hours, without I/O: the dial (dial.ts) unrolled from midnight to midnight,
// in one row when there is room, folded in two rows of 12 hours on a phone. The night and what lasts
// are stretches of the track, every other moment a pin on it, now a line across it. From the day's
// stops to shapes in pixels (board-day.ts draws them).

const DAY = 24 * 60
// Where the day starts, as its moments do (day/moments.ts)
const DAWN = 5 * 60
// Under this width the band folds in two
export const FOLD_WIDTH = 600
// Room on each side for the end pins and the hours
const INSET = 14
// A row: the clock of now over the track, the hours under it
export const ROW = { now: 22, track: 26, hours: 20 } as const
export const ROW_HEIGHT = ROW.now + ROW.track + ROW.hours
const ROW_GAP = 12
// What a pin takes: done, a dot; else its drawing in a disc
export const PIN = { big: 13, small: 5 } as const

const px = (value: number) => Num.round(value, 1)

export interface Frame {
  readonly rows: 1 | 2
  // Minutes in a row
  readonly per: number
  // The track's length in a row, in pixels
  readonly length: number
  readonly height: number
}

export const frameOf = (width: number): Frame => {
  const rows = width < FOLD_WIDTH ? 2 : 1
  return {
    rows,
    per: DAY / rows,
    length: Math.max(1, width - 2 * INSET),
    height: rows * ROW_HEIGHT + (rows - 1) * ROW_GAP,
  }
}

// Where a time of the day is: its row, and how far along it
export const placeOf = (frame: Frame, minutes: number) => {
  const clamped = Num.clamp(minutes, { minimum: 0, maximum: DAY })
  const row = Math.min(frame.rows - 1, Math.floor(clamped / frame.per))
  return { row, x: px(INSET + ((clamped - row * frame.per) / frame.per) * frame.length) }
}

// The top of a row's track
export const trackTop = (row: number) => row * (ROW_HEIGHT + ROW_GAP) + ROW.now

// The stretch from one time to a later one, cut where a row ends: a part a row it crosses
export const stretchesOf = (frame: Frame, from: number, to: number) =>
  Arr.flatMap(
    Arr.makeBy(frame.rows, (row) => row),
    (row) => {
      const start = Math.max(from, row * frame.per)
      const end = Math.min(to, (row + 1) * frame.per)
      const along = (minutes: number) =>
        INSET + ((minutes - row * frame.per) / frame.per) * frame.length
      return end <= start
        ? []
        : [{ row, x: px(along(start)), width: px(along(end) - along(start)) }]
    }
  )

export interface Piece {
  // The moment it shows; 'wake' for the night slept, 'bed' for the one to come
  readonly id: string
  readonly place: MomentPlace
  readonly done: boolean
  readonly label: string
  readonly row: number
  readonly x: number
  readonly width: number
}

// What lasts, as stretches: last night from midnight (its evening was yesterday's), the night to come
// once the evening is there, a session at its hour, one past midnight cut there
export const piecesOf = (
  frame: Frame,
  nights: Nights,
  stops: ReadonlyArray<Stop>
): ReadonlyArray<Piece> =>
  Arr.flatMap([...lastNightOf(nights), ...tonightOf(nights), ...lastingOf(stops)], (arc) => {
    const to = arc.from + spanOf(arc.from, arc.to)
    const [from, end] =
      arc.id === 'wake' && to > DAY ? [0, to - DAY] : [arc.from, Math.min(to, DAY)]
    return Arr.map(stretchesOf(frame, from, end), (stretch) => ({
      id: arc.id,
      place: arc.place,
      done: arc.done,
      label: arc.label,
      ...stretch,
    }))
  })

// Where a stop sits on the day: one past midnight that is still to come (a bedtime) ends the band
export const minuteOnBand = ({ moment, at }: Stop) =>
  at < DAWN && moment.state !== 'done' ? DAY : at

const radiusOf = (moment: Moment) => (moment.state === 'done' ? PIN.small : PIN.big)

export interface Pin {
  readonly moment: Moment
  readonly row: number
  readonly x: number
  readonly r: number
}

// The pins, on the band unrolled end to end: each pushed on from the one before so that none
// touches, then, from the end, pulled back so that none passes it
export const pinsOnBand = (
  frame: Frame,
  stops: ReadonlyArray<Stop>,
  // Those drawn as stretches
  pieces: ReadonlyArray<Pick<Piece, 'id'>>
): ReadonlyArray<Pin> => {
  const span = frame.rows * frame.length
  const shown = pipe(
    stops,
    Arr.filter(({ moment }) => !Arr.some(pieces, (piece) => piece.id === moment.id)),
    Arr.map((stop) => ({
      moment: stop.moment,
      r: radiusOf(stop.moment),
      at: (Num.clamp(minuteOnBand(stop), { minimum: 0, maximum: DAY }) / DAY) * span,
    }))
  )
  const pushed = Arr.mapAccum(shown, { at: -Infinity, r: 0 }, (last, pin) => {
    const at = Math.max(pin.at, last.at + last.r + pin.r + 2)
    return [
      { at, r: pin.r },
      { ...pin, at },
    ] as const
  })[1]
  const pulled = Arr.reverse(
    Arr.mapAccum(Arr.reverse(pushed), { at: Infinity, r: 0 }, (next, pin) => {
      const at = Math.min(pin.at, span, next.at - next.r - pin.r - 2)
      return [
        { at, r: pin.r },
        { ...pin, at },
      ] as const
    })[1]
  )
  return Arr.map(pulled, ({ moment, r, at }) => {
    const row = Num.clamp(Math.floor(at / frame.length), { minimum: 0, maximum: frame.rows - 1 })
    return { moment, r, row, x: px(INSET + at - row * frame.length) }
  })
}

// The hours written under the track, every three, midnight again at the end
export const hoursOf = (frame: Frame) =>
  Arr.makeBy(DAY / 180 + 1, (index) => ({
    hour: (index * 3) % 24,
    ...placeOf(frame, index * 180),
  }))
