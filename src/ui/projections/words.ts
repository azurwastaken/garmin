import { Array as Arr, Option, String as Str, pipe } from 'effect'

import { addDays, daysBetween } from '../../days.ts'
import { duration, fmt, hours, longDay, monthName, unbroken } from '../../format.ts'
import { SAFE_HIGH, SAFE_LOW, SPIKE } from '../../vision/load.ts'
import type { LoadPoint } from '../../vision/load.ts'
import type { TargetRace } from '../../vision/projections.ts'
import { MIN_WEEKS } from '../../vision/trend.ts'
import type { Projection, Reading, WeekPoint } from '../../vision/trend.ts'

// What /projections says in words: the time the race is worth today and how it moved, where the
// trend leads, and what the load says of the weeks to come. A trend, never a promise.

// A race's time: under an hour as a watch writes it, 19:42; else 1 h 31
export const raceTime = (seconds: number) => (seconds < 3600 ? duration(seconds) : hours(seconds))

type Trend = Extract<Projection, { readonly kind: 'trend' }>

export interface Time {
  readonly label: string
  readonly last: Reading | null
  readonly projection: Projection
}

// Marathon, Semi-marathon, 10 km
export const distanceName = Str.capitalize

// A gap between two times: 40 s under a minute and a half, else whole minutes
export const gapSaid = (seconds: number) => {
  const size = Math.abs(seconds)
  return size < 90 ? `${Math.round(size)} s` : `${Math.round(size / 60)} min`
}

// The week four weeks before the last one read, or the first one read when there is none that old
const monthAgo = (weeks: ReadonlyArray<WeekPoint>, last: WeekPoint) =>
  pipe(
    Arr.findLast(weeks, (week) => week.day <= addDays(last.day, -28)),
    Option.orElse(() => Arr.head(weeks)),
    Option.getOrElse(() => last)
  )

// « qu'en novembre », or « qu'il y a 3 semaines » within the same month
const sinceSaid = (from: string, to: string) => {
  if (Str.slice(from, 0, 7) !== Str.slice(to, 0, 7)) {
    return `qu’en ${monthName(from)}`
  }
  const weeks = Math.round(daysBetween(from, to) / 7)
  return weeks === 1 ? 'qu’il y a une semaine' : `qu’il y a ${weeks} semaines`
}

// How the time moved over the last four weeks: « 4 min de mieux », « qu'en novembre ». Null without
// two weeks apart.
export interface Change {
  readonly seconds: number
  readonly gain: string
  readonly since: string
}
export const changeOf = (trend: Trend): Change | null => {
  const last = Option.getOrUndefined(Arr.last(trend.weeks))
  if (last === undefined) {
    return null
  }
  const from = monthAgo(trend.weeks, last)
  if (from.day === last.day) {
    return null
  }
  const seconds = last.value - from.value
  const since = sinceSaid(from.day, last.day)
  if (Math.abs(seconds) < 30) {
    return { seconds, gain: 'autant', since }
  }
  return { seconds, gain: `${gapSaid(seconds)} ${seconds < 0 ? 'de mieux' : 'de plus'}`, since }
}

// Where the trend leads on race day, when it reaches it
export const raceDay = (projection: Projection) =>
  projection.kind === 'trend' ? Option.getOrNull(Arr.last(projection.ahead)) : null

// How the time moved, as the card writes it under the figure: « 3 min de mieux qu'en novembre. »
// Null without a trend over two weeks apart.
export const changeSaid = (projection: Projection) => {
  const change = projection.kind === 'trend' ? changeOf(projection) : null
  return change === null ? null : unbroken(`${Str.capitalize(change.gain)} ${change.since}.`)
}

// Garmin's flat time today, then where its trend leads by race day when it reaches it
const flatSaid = (last: Reading, projection: Projection, race: TargetRace | null) => {
  const now = `Sur route plate, ${raceTime(last.value)} aujourd’hui`
  if (projection.kind === 'too-few') {
    const left = MIN_WEEKS - projection.weeks
    return `${now}. Encore ${left} semaine${left > 1 ? 's' : ''} de prédictions pour voir où ça mène.`
  }
  const ahead = raceDay(projection)
  return race === null || ahead === null
    ? `${now}.`
    : `${now} et ${raceTime(ahead.value)} le ${longDay(race.date)} si ça continue.`
}

// The page's sentence: Garmin's flat time, then the course's own, two truths of two different
// things, each said of which (the home and Courses say the course's). Null without any prediction.
export const timeLead = (read: Time | null, race: TargetRace | null) => {
  if (read === null) {
    return `${race?.name ?? 'La prochaine course'} est un trail. Les prédictions de Garmin, sur route, ne s’y appliquent pas.`
  }
  if (read.last === null) {
    return null
  }
  const course =
    race?.predicted_s === null || race?.predicted_s === undefined
      ? ''
      : ` Sur le parcours de ta course, compte ${hours(race.predicted_s)}.`
  return unbroken(`${flatSaid(read.last, read.projection, race)}${course}`)
}

// Where a ratio of the load stands against the zone where form builds safely
export type Zone = 'under' | 'in' | 'over' | 'spike'
export const zoneOf = (ratio: number): Zone => {
  if (ratio < SAFE_LOW) {
    return 'under'
  }
  if (ratio <= SAFE_HIGH) {
    return 'in'
  }
  return ratio <= SPIKE ? 'over' : 'spike'
}

const ratioSaid = (ratio: number) => fmt(ratio, 2)

// The ratio said as the drawing names it: the 7 days' load against the habit, 1 as usual
const NOW_WORDS: Readonly<Record<Zone, (ratio: string) => string>> = {
  under: (ratio) =>
    `Ta charge retombe, ${ratio} fois ton habitude. Des semaines régulières te feraient progresser.`,
  in: (ratio) => `Ta charge est à ${ratio} fois ton habitude, là où la forme se construit.`,
  over: (ratio) =>
    `Ta charge monte trop vite, ${ratio} fois ton habitude. Au-dessus de ${fmt(SAFE_HIGH, 1)}, le risque de blessure grandit.`,
  spike: (ratio) =>
    `Ta charge fait un pic, ${ratio} fois ton habitude. Lève le pied quelques jours.`,
}

const AHEAD_WORDS: Readonly<Record<Zone, string>> = {
  under: 'sous la zone où la forme se construit. Une séance de plus l’y garderait.',
  in: 'là où la forme se construit. Garde ce plan.',
  over: 'ça monte trop vite. Allège une séance.',
  spike: 'en plein pic. Allège une séance.',
}

export type Lever = { readonly icon: 'gauge' | 'calendar'; readonly text: string }

// What would make the time move, from the load: today's, then where the planned sessions take it
export const leversOf = (load: {
  readonly points: ReadonlyArray<LoadPoint>
  readonly planned: ReadonlyArray<unknown>
}): ReadonlyArray<Lever> => {
  const today = Option.getOrUndefined(Arr.findLast(load.points, (point) => !point.projected))
  const end = Option.getOrUndefined(Arr.last(load.points))
  const ahead = end?.projected === true ? end : undefined
  const now: Lever =
    today?.ratio === null || today?.ratio === undefined
      ? {
          icon: 'gauge',
          text: 'Pas encore 28 jours de séances. Ta charge se lira ensuite.',
        }
      : { icon: 'gauge', text: NOW_WORDS[zoneOf(today.ratio)](ratioSaid(today.ratio)) }
  if (load.planned.length === 0) {
    return [
      now,
      {
        icon: 'calendar',
        text: 'Rien n’est prévu au calendrier Garmin dans les quatre semaines. Un plan donnerait la suite.',
      },
    ]
  }
  if (ahead?.ratio === null || ahead?.ratio === undefined) {
    return [
      now,
      {
        icon: 'calendar',
        text: 'Aucune séance prévue ne s’estime encore. Il faut une séance récente du même sport.',
      },
    ]
  }
  return [
    now,
    {
      icon: 'calendar',
      text: `Avec les séances prévues, elle sera à ${ratioSaid(ahead.ratio)} fois ton habitude le ${longDay(ahead.day)}, ${AHEAD_WORDS[zoneOf(ahead.ratio)]}`,
    },
  ]
}

// The weight's sentence: the last weigh-in, then where the trend leads by the race
export const weightSaid = (
  weight: { readonly last: Reading | null; readonly projection: Projection },
  race: TargetRace | null
) => {
  const { last, projection } = weight
  if (last === null) {
    return null
  }
  const now = `${fmt(last.value, 1)} kg à ta dernière pesée, ${longDay(last.day)}.`
  const ahead = raceDay(projection)
  return race === null || ahead === null
    ? now
    : `${now} Si ça continue, ${fmt(ahead.value, 1)} kg le ${longDay(race.date)}, entre ${fmt(ahead.low, 1)} et ${fmt(ahead.high, 1)}.`
}
