import { Array as Arr, Effect, Option } from 'effect'

import { SHORT_NIGHT_H } from '../caffeine/kinetics.ts'
import { parisMinutesFromNoon } from '../days.ts'
import { Database } from '../db.ts'
import type { Feature } from '../features.ts'
import { isActiveOn, restingOn } from '../morning/status.ts'
import type { StatusPeriod } from '../morning/status.ts'
import { dayType } from '../nutrition/day-type.ts'
import type { DatedSession } from '../nutrition/nutrition.ts'
import type { DailyRow } from '../tables.ts'

import { daysIn } from './adherence.ts'
import type { Away, Span } from './adherence.ts'
import { METRICS } from './goal.ts'
import type { Metric } from './goal.ts'

// What the app's data say of an action's metric, day by day: Garmin's day (steps, the night ending
// that morning, the active minutes) and the food diary with the meal log. A day without data is
// absent, never 0, but for the meals: not noting them is the miss.

// A metric's value by day; `bedtime` in minutes from noon
export type Facts = ReadonlyMap<Metric, ReadonlyMap<string, number>>

export interface FactRows {
  readonly daily: ReadonlyArray<
    Pick<
      DailyRow,
      | 'day'
      | 'steps'
      | 'sleep_s'
      | 'sleep_start'
      | 'intensity_moderate_min'
      | 'intensity_vigorous_min'
    >
  >
  // The day's distinct meals noted; protein null: no food noted, or one without its protein
  readonly meals: ReadonlyArray<{
    readonly day: string
    readonly meals: number
    readonly protein_g: number | null
  }>
}

type DailyFacts = FactRows['daily'][number]

// What a day of the watch says: no step at all is a watch not worn, its steps and active minutes
// unknown; no sleep is no night
const watchFacts = (row: DailyFacts) => {
  const steps = row.steps !== null && row.steps > 0 ? row.steps : null
  const { intensity_moderate_min: moderate, intensity_vigorous_min: vigorous } = row
  return {
    day: row.day,
    steps,
    active_min:
      steps === null || (moderate === null && vigorous === null)
        ? null
        : (moderate ?? 0) + (vigorous ?? 0),
    sleep_h: row.sleep_s !== null && row.sleep_s > 0 ? row.sleep_s / 3600 : null,
    bedtime: parisMinutesFromNoon(row.sleep_start),
  }
}

// The days a value is there
const valuesBy = <R extends { readonly day: string }>(
  rows: ReadonlyArray<R>,
  value: (row: R) => number | null
): ReadonlyMap<string, number> =>
  new Map(
    Arr.flatMap(rows, (row) => {
      const found = value(row)
      return found === null ? [] : [[row.day, found] as const]
    })
  )

const within = (span: Span) => (row: { readonly day: string }) =>
  span.from <= row.day && row.day <= span.to

// Only the metrics of the parts on: a meal metric while nutrition is off says nothing of any day
export const factsOf = (rows: FactRows, span: Span, metrics: ReadonlyArray<Metric>): Facts => {
  const watch = Arr.map(Arr.filter(rows.daily, within(span)), watchFacts)
  const meals = Arr.filter(rows.meals, within(span))
  const noted = valuesBy(meals, (row) => row.meals)
  const all: ReadonlyArray<readonly [Metric, ReadonlyMap<string, number>]> = [
    ['steps', valuesBy(watch, (day) => day.steps)],
    ['sleep_h', valuesBy(watch, (day) => day.sleep_h)],
    ['bedtime', valuesBy(watch, (day) => day.bedtime)],
    ['active_min', valuesBy(watch, (day) => day.active_min)],
    ['meals_logged', new Map(Arr.map(daysIn(span), (day) => [day, noted.get(day) ?? 0]))],
    ['protein_g', valuesBy(meals, (row) => row.protein_g)],
  ]
  return new Map(Arr.filter(all, ([metric]) => metrics.includes(metric)))
}

const MEAL_METRICS: ReadonlySet<Metric> = new Set(['meals_logged', 'protein_g'])

// The metrics a plan may use: none of the meals while nutrition is off
export const metricsOf = (features: ReadonlyArray<Feature>): ReadonlyArray<Metric> =>
  features.includes('nutrition')
    ? METRICS
    : Arr.filter(METRICS, (metric) => !MEAL_METRICS.has(metric))

// The days of an illness, and those of an injury for a goal that needs the body
export const restingDays = (
  statuses: ReadonlyArray<StatusPeriod>,
  span: Span,
  needsBody: boolean
): ReadonlySet<string> =>
  new Set(
    Arr.filter(daysIn(span), (day) => {
      const resting = restingOn(statuses, day)
      return resting !== null && (needsBody || resting.kind === 'ill')
    })
  )

// The days of a trip or a holiday, whatever else covers them
export const awayDays = (
  statuses: ReadonlyArray<StatusPeriod>,
  span: Span
): ReadonlyMap<string, Away> => {
  const trips = Arr.flatMap(statuses, ({ kind, ...period }) =>
    kind === 'travel' || kind === 'holiday' ? [{ ...period, kind }] : []
  )
  return new Map(
    Arr.flatMap(daysIn(span), (day) =>
      Option.match(
        Arr.findFirst(trips, (trip) => isActiveOn(trip, day)),
        { onNone: () => [], onSome: ({ kind }) => [[day, kind] as const] }
      )
    )
  )
}

// Whether each day was a hard one: after a night under SHORT_NIGHT_H, or with a hard or a long session.
// A day whose night nobody knows is hard by its sessions, or absent
export const hardDays = (
  nights: ReadonlyMap<string, number>,
  sessions: ReadonlyArray<DatedSession>,
  span: Span
): ReadonlyMap<string, boolean> => {
  const done = Arr.groupBy(sessions, (session) => session.day)
  return new Map(
    Arr.flatMap(daysIn(span), (day) => {
      const night = nights.get(day)
      const { type } = dayType(done[day] ?? [], [], null)
      const isHard = type === 'long' || type === 'quality'
      return isHard || night !== undefined
        ? [[day, isHard || (night !== undefined && night < SHORT_NIGHT_H)] as const]
        : []
    })
  )
}

export const factsBetween = Effect.fnUntraced(function* (
  span: Span,
  metrics: ReadonlyArray<Metric>
) {
  const { sql } = yield* Database
  const daily = yield* sql<DailyFacts>`
    SELECT day, steps, sleep_s, sleep_start, intensity_moderate_min, intensity_vigorous_min
    FROM daily WHERE day BETWEEN ${span.from} AND ${span.to}`
  // The meals of the food diary and of the meal log, a kind once; the day's protein when every
  // food of it gives its own
  const meals = yield* sql<FactRows['meals'][number]>`
    WITH noted AS (
      SELECT day FROM food WHERE day BETWEEN ${span.from} AND ${span.to}
      UNION SELECT day FROM meals WHERE day BETWEEN ${span.from} AND ${span.to}
    )
    SELECT noted.day,
      (SELECT count(DISTINCT kind) FROM (
        SELECT meal AS kind FROM food WHERE food.day = noted.day
        UNION ALL SELECT kind FROM meals WHERE meals.day = noted.day
      )) AS meals,
      (SELECT CASE WHEN count(protein_g) = count(*) THEN sum(protein_g) END
        FROM food WHERE food.day = noted.day) AS protein_g
    FROM noted`
  return factsOf({ daily, meals }, span, metrics)
})
