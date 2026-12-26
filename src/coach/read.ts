import { Array as Arr, Effect, Option, Schema } from 'effect'

import { addDays } from '../days.ts'
import { Database } from '../db.ts'
import type { BodyNote } from '../journal/history.ts'
import { NoteBodyJson } from '../journal/note.ts'

import { REFERENCE_WEEKS, VOLUME_WEEKS } from './week.ts'
import type { WeekActivity, WeekInputs, WeekPlanned } from './week.ts'

// What the week's page reads of the database: the calendar's entries of the week, the activities
// of the twelve weeks ending with it, the nights of the four weeks before and the week, the pains
// pinned, the protein of the food diary, and where the history begins and the calendar ends

const decodeBody = Schema.decodeUnknownOption(Schema.fromJsonString(NoteBodyJson))

export const readWeek = Effect.fnUntraced(function* (week: string) {
  const { sql } = yield* Database
  const sunday = addDays(week, 6)
  const activities = yield* sql<WeekActivity>`
    SELECT id, day, sport, name,
      coalesce(CASE WHEN moving_s > 0 THEN moving_s END, elapsed_s, 0) / 60.0 AS minutes,
      distance_m / 1000.0 AS km, training_load AS load, ascent_m,
      (coalesce(hr_z4_s, 0) + coalesce(hr_z5_s, 0)) / 60.0 AS z45_minutes
    FROM activities WHERE day BETWEEN ${addDays(week, -7 * (VOLUME_WEEKS - 1))} AND ${sunday}
    ORDER BY start_time`
  const planned = yield* sql<WeekPlanned>`
    SELECT id, day, name, description, sport, steps, estimated_duration_s / 60.0 AS minutes,
      estimated_distance_m / 1000.0 AS km
    FROM planned_workouts WHERE day BETWEEN ${week} AND ${sunday} ORDER BY day, id`
  const nights = yield* sql<WeekInputs['nights'][number]>`
    SELECT day, sleep_s FROM daily
    WHERE sleep_s > 0 AND day BETWEEN ${addDays(week, -7 * REFERENCE_WEEKS)} AND ${sunday}
    ORDER BY day`
  const [bounds] = yield* sql<{ first_day: string | null; last_planned: string | null }>`
    SELECT (SELECT min(day) FROM activities) AS first_day,
      (SELECT max(day) FROM planned_workouts) AS last_planned`
  // A pinned pain is its JSON in the row; one the schema no longer reads is left out
  const pains = Arr.flatMap(
    yield* sql<{ time: string; day: string; text: string; body: string }>`
      SELECT time, day, text, body FROM journal
      WHERE body IS NOT NULL AND day BETWEEN ${week} AND ${sunday} ORDER BY day, time`,
    (note): Array<BodyNote> =>
      Option.match(decodeBody(note.body), {
        onNone: () => [],
        onSome: (body) => [{ ...note, body }],
      })
  )
  const protein = yield* sql<{ day: string; protein_g: number }>`
    SELECT day, sum(protein_g) AS protein_g FROM food
    WHERE day BETWEEN ${week} AND ${sunday} GROUP BY day ORDER BY day`
  return {
    activities,
    planned,
    nights,
    first_day: bounds?.first_day ?? null,
    last_planned: bounds?.last_planned ?? null,
    pains,
    protein,
  }
})

// The calendar's entries on a day: a move there is refused while it holds one
export const plannedOn = Effect.fnUntraced(function* (day: string) {
  const { sql } = yield* Database
  const [row] = yield* sql<{ count: number }>`
    SELECT count(*) AS count FROM planned_workouts WHERE day = ${day}`
  return row?.count ?? 0
})
