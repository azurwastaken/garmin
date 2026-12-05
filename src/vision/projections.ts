import { sql, type SQL } from 'drizzle-orm'
import { Effect } from 'effect'

import { addDays, parisToday } from '../days.ts'
import { Database } from '../db.ts'
import type { RaceSummary } from '../races/race.ts'
import type { ListedRace } from '../races/races.ts'

import { CHRONIC_DAYS, type LoadPoint, loadSeries } from './load.ts'
import { FIT_WEEKS, project, type Projection, type Reading } from './trend.ts'

// The /projections page: where the last weeks lead by the next race (Garmin's predicted time for
// its distance, the weight) and where the planned sessions take the training load

// Garmin's predictions: their column and distance
const DISTANCES = [
  { column: 'race_5k_s', km: 5, label: '5 km' },
  { column: 'race_10k_s', km: 10, label: '10 km' },
  { column: 'race_half_s', km: 21.0975, label: 'semi-marathon' },
  { column: 'race_marathon_s', km: 42.195, label: 'marathon' },
] as const
const MARATHON = DISTANCES[3]

// A race whose effort is within 10 % of its distance is a road race: Garmin's flat predictions hold
const ROAD = 1.1
// The load is carried over the planned sessions of the next 4 weeks, to the last one estimated:
// past it, more sessions will come, and a ratio falling to 0 would say nothing
const LOAD_AHEAD_DAYS = 28

export type TargetRace = Pick<
  RaceSummary,
  'slug' | 'name' | 'date' | 'km' | 'km_effort' | 'predicted_s'
>

export interface PlannedLoad {
  readonly day: string
  readonly name: string
  readonly sport: string | null
  // The duration planned times the load per second of that sport's recent sessions; null when
  // there are none or no duration
  readonly load: number | null
}

export interface ProjectionsView {
  readonly today: string
  // The next race: the projections' target. Null: none ahead
  readonly race: TargetRace | null
  // Garmin's prediction for the distance nearest the race's (the marathon without a race); null
  // when the next race is not on the road
  readonly time: {
    readonly label: string
    readonly last: Reading | null
    readonly projection: Projection
  } | null
  readonly weight: { readonly last: Reading | null; readonly projection: Projection }
  readonly load: {
    readonly points: ReadonlyArray<LoadPoint>
    readonly planned: ReadonlyArray<PlannedLoad>
  }
}

// Seconds of an activity: Garmin gives no moving time to some sports
const TIME = `coalesce(CASE WHEN moving_s > 0 THEN moving_s END, elapsed_s, 0)`

// The load per second of the sport's sessions over the `days` days to today
const loadRate = (today: string, days: number) => sql`
  (SELECT sum(training_load) * 1.0 / sum(${sql.raw(TIME)}) FROM activities
    WHERE training_load IS NOT NULL AND ${sql.raw(TIME)} > 0
      AND day BETWEEN ${addDays(today, -(days - 1))} AND ${today}
      AND sport LIKE '%' || p.sport || '%')`

export const projections = Effect.fn('Vision.projections')(function* (
  races: ReadonlyArray<ListedRace>
) {
  const { use } = yield* Database
  const all = <A extends object>(query: SQL) => use((db) => db.all<A>(query))
  const today = yield* parisToday
  const since = addDays(today, -(7 * FIT_WEEKS - 1))

  const next = races
    .flatMap((race) => (race._tag === 'Race' && race.date > today ? [race] : []))
    .toSorted((a, b) => a.date.localeCompare(b.date))[0]
  const race: TargetRace | null =
    next === undefined
      ? null
      : {
          slug: next.slug,
          name: next.name,
          date: next.date,
          km: next.km,
          km_effort: next.km_effort,
          predicted_s: next.predicted_s,
        }
  const road = race === null || race.km_effort <= race.km * ROAD
  const distance =
    race === null
      ? MARATHON
      : DISTANCES.reduce((a, b) => (Math.abs(b.km - race.km) < Math.abs(a.km - race.km) ? b : a))

  const times = road
    ? yield* all<Reading>(sql`
        SELECT day, ${sql.raw(distance.column)} AS value FROM daily
        WHERE ${sql.raw(distance.column)} IS NOT NULL AND day >= ${since} ORDER BY day`)
    : []
  const weights = yield* all<Reading>(sql`
    SELECT day, weight_kg AS value FROM body
    WHERE weight_kg IS NOT NULL AND day >= ${since} ORDER BY day`)

  const planned = yield* all<PlannedLoad>(sql`
    SELECT p.day, p.name, p.sport,
      p.estimated_duration_s * coalesce(${loadRate(today, CHRONIC_DAYS)}, ${loadRate(today, 90)}) AS load
    FROM planned_workouts p
    WHERE p.day > ${today} AND p.day <= ${addDays(today, LOAD_AHEAD_DAYS)}
    ORDER BY p.day, p.id`)
  const done = yield* all<{ day: string; load: number }>(sql`
    SELECT day, sum(training_load) AS load FROM activities
    WHERE training_load IS NOT NULL AND day BETWEEN ${addDays(since, -(CHRONIC_DAYS - 1))} AND ${today}
    GROUP BY day`)
  const [known] = yield* all<{ first: string | null }>(
    sql`SELECT min(day) AS first FROM activities`
  )
  const lastEstimated = planned.findLast((session) => session.load !== null)?.day ?? today
  const loads = new Map(done.map((row) => [row.day, row.load]))
  for (const session of planned) {
    if (session.load !== null) loads.set(session.day, (loads.get(session.day) ?? 0) + session.load)
  }

  return {
    today,
    race,
    time: road
      ? {
          label: distance.label,
          last: times.at(-1) ?? null,
          projection: project(times, today, race?.date ?? null),
        }
      : null,
    weight: {
      last: weights.at(-1) ?? null,
      projection: project(weights, today, race?.date ?? null),
    },
    load: {
      points:
        known?.first === null || known?.first === undefined
          ? []
          : loadSeries(loads, {
              first: known.first,
              from: since,
              to: lastEstimated,
              today,
            }),
      planned,
    },
  } satisfies ProjectionsView
})
