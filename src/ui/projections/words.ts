import { Array as Arr, Option, String as Str, pipe } from 'effect'

import { addDays, daysBetween } from '../../days.ts'
import { duration, fmt, hours, longDay } from '../../format.ts'
import { SAFE_HIGH, SAFE_LOW, SPIKE } from '../../vision/load.ts'
import type { LoadPoint } from '../../vision/load.ts'
import type { TargetRace } from '../../vision/projections.ts'
import { MIN_WEEKS } from '../../vision/trend.ts'
import type { Projection, Reading, WeekPoint } from '../../vision/trend.ts'

// What /projections says in words: the time the race is worth today and how it moved, where the
// trend leads, and what the load says of the weeks to come. A trend, never a promise.

// A race's time: under an hour as a watch writes it, 19:42; else 1 h 31
export const raceTime = (seconds: number) => (seconds < 3600 ? duration(seconds) : hours(seconds))

// The same never broken across two lines: 3 h 05
const time = (seconds: number) => Str.replaceAll(raceTime(seconds), ' ', '\u00A0')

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

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const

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
    return `qu’en ${MONTHS[Number(Str.slice(from, 5, 7)) - 1] ?? ''}`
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

// The page's sentence: the race's distance today and how it moved, then where it leads. Null
// without any prediction yet.
export const timeLead = (read: Time | null, race: TargetRace | null) => {
  if (read === null) {
    return `${race?.name ?? 'La prochaine course'} est un trail. Les prédictions de Garmin, sur route, ne s’y appliquent pas.`
  }
  const { last, projection } = read
  if (last === null) {
    return null
  }
  const now = `${distanceName(read.label)}, ${time(last.value)} aujourd’hui`
  if (projection.kind === 'too-few') {
    const left = MIN_WEEKS - projection.weeks
    return `${now}. Encore ${left} semaine${left > 1 ? 's' : ''} de prédictions pour voir où ça mène.`
  }
  const change = changeOf(projection)
  const first = change === null ? `${now}.` : `${now}, ${change.gain} ${change.since}.`
  const ahead = raceDay(projection)
  return race === null || ahead === null
    ? first
    : // A race's name takes no article: « au Ronde des Cratères » is wrong, « au Marathon » too
      `${first} Si ça continue, ${race.name} en ${time(ahead.value)} le ${longDay(race.date)}.`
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

const NOW_WORDS: Readonly<Record<Zone, (ratio: string) => string>> = {
  under: (ratio) =>
    `Ta charge retombe, ${ratio} de ta moyenne. Des semaines régulières te feraient progresser.`,
  in: (ratio) => `Ta charge est dans la zone où la forme se construit, ${ratio} de ta moyenne.`,
  over: (ratio) =>
    `Ta charge monte vite, ${ratio} de ta moyenne. Au-dessus de ${fmt(SAFE_HIGH, 1)}, le risque de blessure grandit.`,
  spike: (ratio) => `Ta charge fait un pic, ${ratio} de ta moyenne. Lève le pied quelques jours.`,
}

const AHEAD_WORDS: Readonly<Record<Zone, string>> = {
  under: 'sous la zone. Une séance de plus la garderait dedans.',
  in: 'dans la zone. Garde ce plan.',
  over: 'au-dessus de la zone. Allège une séance.',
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
      text: `Avec les séances prévues, elle sera à ${ratioSaid(ahead.ratio)} le ${longDay(ahead.day)}, ${AHEAD_WORDS[zoneOf(ahead.ratio)]}`,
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
