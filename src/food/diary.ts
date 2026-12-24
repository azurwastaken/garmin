import { Clock, Context, Effect, Layer, Result } from 'effect'
import type { Array as Arr } from 'effect'
import type { SqlError } from 'effect/sql'

import type { Instant } from '../caffeine/intake.ts'
import { addDays, parisToday } from '../days.ts'
import { Database } from '../db.ts'
import { Ingest } from '../ingest.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import type { MealKind } from '../meals/meal.ts'
import type { FoodRow } from '../tables.ts'
import type { FoodItem } from '../yazio/diary.ts'

import { DayFileJson, diaryPath, momentOf, recentHelpings, withFoods, withoutFood } from './food.ts'
import type { Helping } from './food.ts'

// The app's own food diary's writer (/repas, the MCP's log_food and delete_food): the foods of a
// meal written to their day's file in data/food/, then ingested into the food table, as Yazio's
// days are. The recents read the whole table, Yazio's foods too.

// The recents: the foods of these last days, this many of them
const RECENT_DAYS = 60
const RECENT_COUNT = 8

// A meal of foods: today by default, its meal by the clock
interface LogInput {
  readonly day?: string | undefined
  readonly meal?: MealKind | undefined
  readonly foods: Arr.NonEmptyReadonlyArray<Helping>
}

// A food of the diary: its day, its id
interface FoodKey {
  readonly day: string
  readonly id: Instant
}

export class Diary extends Context.Service<
  Diary,
  {
    // The foods as written, and their day
    readonly log: (
      input: LogInput
    ) => Effect.Effect<
      { readonly day: string; readonly foods: ReadonlyArray<FoodItem> },
      ChangeRefused | Unreadable
    >
    // The food removed; one of Yazio's is in no file of this diary
    readonly remove: (key: FoodKey) => Effect.Effect<FoodItem, ChangeRefused | Unreadable>
    readonly recents: Effect.Effect<ReadonlyArray<Helping>, SqlError.SqlError>
  }
>()('health/Diary') {
  static readonly layer = Layer.effect(
    Diary,
    Effect.gen(function* () {
      const files = yield* jsonFiles(DayFileJson)
      const ingest = yield* Ingest
      const { sql } = yield* Database

      // On disk, it is done: the ingest every 5 minutes files it if this one fails
      const reingest = ingest.run().pipe(
        Effect.asVoid,
        Effect.catchTag('SqlError', (error) =>
          Effect.logWarning('food: file written, its ingest deferred', error)
        )
      )

      const log = Effect.fn('Diary.log')(function* (input: LogInput) {
        const at = yield* Clock.currentTimeMillis
        const when = momentOf(input, at)
        if (Result.isFailure(when)) {
          return yield* new ChangeRefused({ message: when.failure })
        }
        const foods = yield* files.update(diaryPath(when.success.day), (current) =>
          Result.succeed(withFoods(current, { when: when.success, at, foods: input.foods }))
        )
        yield* reingest
        return { day: when.success.day, foods }
      })

      const remove = Effect.fn('Diary.remove')(function* (key: FoodKey) {
        const food = yield* files.update(diaryPath(key.day), (current) =>
          withoutFood(current, key.id)
        )
        yield* reingest
        return food
      })

      const recents = Effect.gen(function* () {
        const today = yield* parisToday
        const rows = yield* sql<FoodRow>`
          SELECT day, id, time, meal, name, amount, unit, kcal, carb_g, protein_g, fat_g FROM food
          WHERE day > ${addDays(today, -RECENT_DAYS)} ORDER BY day, time, id`
        return recentHelpings(rows, RECENT_COUNT)
      })

      return Diary.of({ log, remove, recents })
    })
  )
}
