import { Array as Arr, Number as Num, Option, Order, String as Str, pipe } from 'effect'

import type { DayView, Moment } from '../../day/day.ts'
import { DAY, dayOrder } from '../../day/words.ts'
import { minuteOf, parisInstant } from '../../days.ts'

// The day as a 24-hour dial, without I/O: noon at the top, midnight at the bottom, so that the mark
// of now goes round as the sun does. From the day's moments to the shapes drawn (day-dial.ts).

// A square of 400: the rim, the hours, the ring the day's arcs lie on, the well of the centre
export const SIZE = 400
const CENTRE = SIZE / 2
export const RIM = 196
export const RING = 142
export const WELL = 118

const round = (value: number) => Num.round(value, 1)

// Where a time of the day falls, at a distance from the centre
export const pointAt = (minutes: number, radius: number) => {
  const angle = ((minutes - DAY / 2) / DAY) * 2 * Math.PI
  return {
    x: round(CENTRE + radius * Math.sin(angle)),
    y: round(CENTRE - radius * Math.cos(angle)),
  }
}

// How long from one time to the next, past midnight when it comes to that
export const spanOf = (from: number, to: number) => (((to - from) % DAY) + DAY) % DAY

// The arc from one time to the next, forward; `back` draws the same one the other way, for the words
// written along the lower half
export const arcOf = (from: number, to: number, radius: number, back = false) => {
  const large = spanOf(from, to) > DAY / 2 ? 1 : 0
  const [start, end] = back ? [to, from] : [from, to]
  const [a, b] = [pointAt(start, radius), pointAt(end, radius)]
  return `M${a.x} ${a.y}A${radius} ${radius} 0 ${large} ${back ? 0 : 1} ${b.x} ${b.y}`
}

// The slice of the face from one time to the next: the lit part of the day
export const sectorOf = (from: number, to: number, radius: number) => {
  const a = pointAt(from, radius)
  return `${arcOf(from, to, radius)}L${CENTRE} ${CENTRE}L${a.x} ${a.y}Z`
}

interface Tick {
  readonly minutes: number
  readonly size: 'quarter' | 'hour' | 'major'
}

// A tick every quarter of an hour, a longer one an hour, the longest at noon, midnight, 6 and 18
export const TICKS: ReadonlyArray<Tick> = Arr.makeBy(96, (index) => {
  if (index % 24 === 0) {
    return { minutes: index * 15, size: 'major' }
  }
  return { minutes: index * 15, size: index % 4 === 0 ? 'hour' : 'quarter' }
})

// The hours written: every three, those of the quarters in bold
export const HOURS: ReadonlyArray<number> = Arr.makeBy(8, (index) => index * 3)

// Paris's wall clock ahead of UTC on a day, in minutes: 60 in winter, 120 in summer
const offsetOf = (day: string) =>
  Option.match(parisInstant(day, '12:00'), {
    onNone: () => 60,
    onSome: (noon) => DAY / 2 - ((noon / 60_000) % DAY),
  })

// The sun of a day in Paris, to a few minutes (NOAA's short form): the lit part of the face
export const sunOf = (day: string) => {
  const [year, month = 1, date = 1] = Arr.map(Str.split(day, '-'), Number)
  const before =
    Math.floor((275 * month) / 9) - Math.floor((month + 9) / 12) * (year % 4 === 0 ? 1 : 2)
  const gamma = ((2 * Math.PI) / 365) * (before + date - 30 - 1)
  const LATITUDE = (48.86 * Math.PI) / 180
  const LONGITUDE = 2.35
  const equation =
    229.18 *
    (0.000_075 +
      0.001_868 * Math.cos(gamma) -
      0.032_077 * Math.sin(gamma) -
      0.014_615 * Math.cos(2 * gamma) -
      0.040_849 * Math.sin(2 * gamma))
  const declination =
    0.006_918 -
    0.399_912 * Math.cos(gamma) +
    0.070_257 * Math.sin(gamma) -
    0.006_758 * Math.cos(2 * gamma) +
    0.000_907 * Math.sin(2 * gamma)
  const half =
    (Math.acos(
      Math.cos((90.833 * Math.PI) / 180) / (Math.cos(LATITUDE) * Math.cos(declination)) -
        Math.tan(LATITUDE) * Math.tan(declination)
    ) *
      180) /
    Math.PI
  const noon = 720 - 4 * LONGITUDE - equation + offsetOf(day)
  return { rise: Math.round(noon - 4 * half), set: Math.round(noon + 4 * half) }
}

// A stretch of the day drawn on the ring: the night, a session
export interface Arc {
  // The moment it shows
  readonly id: string
  readonly place: Moment['place']
  readonly from: number
  readonly to: number
  // Written along it; empty when it is too short for its name
  readonly label: string
  // Done; one still ahead is drawn lighter
  readonly done: boolean
}

// Under twenty minutes a session is a pin; under an hour and a quarter its arc has no room for its
// name
const SHORTEST_ARC = 20
const SHORTEST_LABEL = 75

const longEnough = (moment: Moment) => moment.minutes !== null && moment.minutes >= SHORTEST_ARC

// The day's moments as the dial goes through them: those with an hour, and the one that is now when
// it has none (a session planned for the day), at now
export interface Stop {
  readonly moment: Moment
  readonly at: number
}

const nearestFirst = (far: (at: number) => number) =>
  Order.mapInput(Order.Number, (stop: Stop) => far(stop.at))

// The day's order (words.ts): a bedtime past midnight is its last, a wake at 04:30 its first
const onDayAxis = ({ moment, at }: Stop) => dayOrder(at, moment.state)
const byDayOrder = Order.mapInput(Order.Number, onDayAxis)

export const stopsOf = (
  moments: ReadonlyArray<Moment>,
  anytime: ReadonlyArray<Moment>,
  now: number
): ReadonlyArray<Stop> => {
  const timed = Arr.flatMap(moments, (moment) =>
    moment.clock === null ? [] : [{ moment, at: minuteOf(moment.clock) }]
  )
  const free = pipe(
    anytime,
    Arr.filter((moment) => moment.state === 'now'),
    Arr.map((moment) => ({ moment, at: now }))
  )
  return Arr.sort([...timed, ...free], byDayOrder)
}

// What the two nights of a day are read from: the one slept, the one to come
export type Nights = Pick<DayView, 'part' | 'tonight'> & {
  readonly night: Pick<NonNullable<DayView['night']>, 'from' | 'to'> | null
}

export const lastNightOf = ({ night }: Nights): ReadonlyArray<Arc> => {
  const { from, to } = night ?? { from: null, to: null }
  return from === null || to === null
    ? []
    : [
        {
          id: 'wake',
          place: 'health',
          from: minuteOf(from),
          to: minuteOf(to),
          label: 'Nuit',
          done: true,
        },
      ]
}

// The night to come, as it is planned: from the evening on, before it only its bedtime shows
export const tonightOf = ({ part, tonight }: Nights): ReadonlyArray<Arc> =>
  tonight === null || (part !== 'evening' && part !== 'night')
    ? []
    : [
        {
          id: 'bed',
          place: 'health',
          from: minuteOf(tonight.from),
          to: minuteOf(tonight.to),
          label: 'Cette nuit',
          done: false,
        },
      ]

// What lasts, at its hour
export const lastingOf = (stops: ReadonlyArray<Stop>): ReadonlyArray<Arc> =>
  pipe(
    stops,
    Arr.filter(({ moment }) => longEnough(moment)),
    Arr.map(({ moment, at }) => ({
      id: moment.id,
      place: moment.place,
      from: at,
      to: at + (moment.minutes ?? 0),
      label: (moment.minutes ?? 0) >= SHORTEST_LABEL ? moment.title : '',
      done: moment.state === 'done',
    }))
  )

// The dial's arcs: a night, then what lasts. A face of 24 hours has room for one night: once the
// next is near, last night's hours would read as its own
export const arcsOf = (nights: Nights, stops: ReadonlyArray<Stop>): ReadonlyArray<Arc> => {
  const tonight = tonightOf(nights)
  return [...(tonight.length > 0 ? tonight : lastNightOf(nights)), ...lastingOf(stops)]
}

// How far from the centre of a pin to its edge: what is done is a dot, the rest shows its drawing
export const BIG = 15
const SMALL = 7
export const pinSize = (moment: Moment) => (moment.state === 'done' ? SMALL : BIG)

// Minutes between two pins that do not touch
const apart = (one: number, other: number) => ((one + other + 2) / RING) * (DAY / (2 * Math.PI))

// The pins: every stop that is not an arc; one that would lie on the one before is moved on
export const pinsOf = (stops: ReadonlyArray<Stop>): ReadonlyArray<Stop> =>
  Arr.mapAccum(
    Arr.filter(stops, ({ moment }) => !longEnough(moment)),
    { at: -DAY, size: 0 },
    (last, stop) => {
      const size = pinSize(stop.moment)
      // On the day's own axis, so that the first after midnight is not sent back to the start
      const placed = Math.max(onDayAxis(stop), last.at + apart(last.size, size))
      return [
        { at: placed, size },
        { moment: stop.moment, at: placed % DAY },
      ] as const
    }
  )[1]

// The stop shown at the centre: the one chosen, else what is now, else what comes next, else the
// last one
export const shownOf = (stops: ReadonlyArray<Stop>, chosen: string | null): Stop | null =>
  pipe(
    Arr.findFirst(stops, ({ moment }) => moment.id === chosen),
    Option.orElse(() => Arr.findFirst(stops, ({ moment }) => moment.state === 'now')),
    Option.orElse(() => Arr.findFirst(stops, ({ moment }) => moment.state === 'ahead')),
    Option.orElse(() => Arr.last(stops)),
    Option.getOrNull
  )

// The stop the finger is on: the arc it is over, else the nearest pin round the dial
export const underFinger = (
  arcs: ReadonlyArray<Arc>,
  pins: ReadonlyArray<Stop>,
  minutes: number
): string | null => {
  const far = (at: number) => Math.min(spanOf(at, minutes), spanOf(minutes, at))
  const nearest = Option.getOrUndefined(Arr.head(Arr.sort(pins, nearestFirst(far))))
  if (nearest !== undefined && far(nearest.at) <= apart(BIG, 0)) {
    return nearest.moment.id
  }
  const over = Arr.findFirst(arcs, ({ from, to }) => spanOf(from, minutes) <= spanOf(from, to))
  return Option.match(over, {
    onNone: () => nearest?.moment.id ?? null,
    onSome: ({ id }) => id,
  })
}

// Where a point of the dial's square is on the day, in minutes; null at its very centre
export const minutesAt = (x: number, y: number) => {
  const [right, up] = [x - CENTRE, CENTRE - y]
  if (Math.hypot(right, up) < 1) {
    return null
  }
  const turn = Math.atan2(right, up) / (2 * Math.PI)
  return Math.round(turn * DAY + DAY / 2 + DAY) % DAY
}
