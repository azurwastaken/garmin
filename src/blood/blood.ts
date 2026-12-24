import { Array as Arr, Clock, Context, Effect, Layer, Option, Schema } from 'effect'
import type { SqlError } from 'effect/sql'

import { Assistant, askClaude } from '../assistant/assistant.ts'
import type { AssistantError } from '../assistant/claude-code.ts'
import { instantOf } from '../caffeine/intake.ts'
import { addDays, parisWall } from '../days.ts'
import { Database } from '../db.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import { Statuses } from '../morning/statuses.ts'
import { Nutrition } from '../nutrition/nutrition.ts'
import type { NutritionError } from '../nutrition/nutrition.ts'

import {
  BloodTestJson,
  contextOf,
  shownTest,
  testView,
  withoutTest,
  withReading,
  withTest,
} from './analysis.ts'
import type { BloodInput, BloodTest, BloodTestView, Session } from './analysis.ts'
import { explainQuestion } from './reading.ts'

// The blood tests (/bilans, the MCP's blood_tests, log_blood_test and delete_blood_test): one file,
// data/blood.json, and what the app's own data say around a draw (the sessions of the watch and of
// the strength logbook, the supplements, the illnesses). Claude explains a test when asked; its
// reading is kept beside it.

const FILE = 'blood.json'

// The days before a draw the notes read (see analysis.ts)
const CONTEXT_DAYS = 28

export class Blood extends Context.Service<
  Blood,
  {
    // The day asked, else the latest; null: no test yet
    readonly view: (
      asked: string | null
    ) => Effect.Effect<BloodTestView | null, Unreadable | NutritionError | SqlError.SqlError>
    // The test as saved, a second report of its day merged into it
    readonly save: (input: BloodInput) => Effect.Effect<BloodTest, ChangeRefused | Unreadable>
    // The test with Claude's reading
    readonly explain: (
      day: string
    ) => Effect.Effect<
      BloodTest,
      AssistantError | ChangeRefused | Unreadable | NutritionError | SqlError.SqlError
    >
    // The test removed
    readonly remove: (day: string) => Effect.Effect<BloodTest, ChangeRefused | Unreadable>
  }
>()('health/Blood') {
  static readonly layer = Layer.effect(
    Blood,
    Effect.gen(function* () {
      const files = yield* jsonFiles(Schema.Array(BloodTestJson))
      const { sql } = yield* Database
      const nutrition = yield* Nutrition
      const statuses = yield* Statuses
      const assistant = yield* Assistant

      // The watch's sessions and the logbook's, each of its sessions one, up to its last set
      const sessionsBefore = (day: string) => sql<Session>`
        SELECT day, sport,
          coalesce(CASE WHEN moving_s > 0 THEN moving_s END, elapsed_s, 0) / 60.0 AS minutes
        FROM activities WHERE day >= ${addDays(day, -CONTEXT_DAYS)} AND day < ${day}
        UNION ALL
        SELECT day, 'strength_training' AS sport,
          (julianday(max(finished)) - julianday(session_time)) * 1440 AS minutes
        FROM strength_log WHERE day >= ${addDays(day, -CONTEXT_DAYS)} AND day < ${day}
        GROUP BY session_time, day`

      const viewOf = Effect.fnUntraced(function* (
        test: BloodTest,
        tests: ReadonlyArray<BloodTest>
      ) {
        const today = parisWall(yield* Clock.currentTimeMillis).day
        const context = contextOf(test.day, {
          sessions: yield* sessionsBefore(test.day),
          supplements: (yield* nutrition.supplements).supplements,
          statuses: yield* statuses.list,
        })
        return testView(test, tests, context, today)
      })

      const view = Effect.fn('Blood.view')(function* (asked: string | null) {
        const tests = (yield* files.read(FILE)) ?? []
        const test = shownTest(tests, asked)
        return test === null ? null : yield* viewOf(test, tests)
      })

      const save = Effect.fn('Blood.save')(function* (input: BloodInput) {
        const at = yield* Clock.currentTimeMillis
        return yield* files.update(FILE, (current) => withTest(current, input, at))
      })

      // What Claude read is kept only if the test is still the one it explained
      const explain = Effect.fn('Blood.explain')(function* (day: string) {
        const tests = (yield* files.read(FILE)) ?? []
        const test = Arr.findFirst(tests, (other) => other.day === day)
        if (Option.isNone(test)) {
          return yield* new ChangeRefused({ message: 'Pas de bilan ce jour-là.' })
        }
        const shown = yield* viewOf(test.value, tests)
        const answer = yield* askClaude(explainQuestion(shown)).pipe(
          Effect.provideService(Assistant, assistant)
        )
        const at = yield* Clock.currentTimeMillis
        return yield* files.update(FILE, (current) =>
          withReading(current, test.value, { at: instantOf(at), ...answer })
        )
      })

      const remove = Effect.fn('Blood.remove')(function* (day: string) {
        return yield* files.update(FILE, (current) => withoutTest(current, day))
      })

      return Blood.of({ view, save, explain, remove })
    })
  )
}
