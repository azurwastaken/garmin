import {
  Array as Arr,
  Clock,
  Context,
  Effect,
  HashSet,
  Layer,
  Record as Rec,
  Ref,
  Result,
  Schema,
} from 'effect'
import type { SqlError } from 'effect/sql'

import type { Instant } from '../caffeine/intake.ts'
import { addDays, parisToday, parisWall } from '../days.ts'
import { Database } from '../db.ts'
import { Ingest } from '../ingest.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import type { MealKind } from '../meals/meal.ts'
import type { FoodRow } from '../tables.ts'
import type { FoodItem } from '../yazio/diary.ts'

import {
  DayFileJson,
  diaryPath,
  FOOD_GONE,
  foodOf,
  momentOf,
  portionEaten,
  recentHelpings,
  withCorrection,
  withFoods,
  withMeal,
  withoutFood,
} from './food.ts'
import type { Corrected, Held, Helping, Portion } from './food.ts'

// The app's own food diary's writer (/repas, the MCP's log_food and delete_food): the foods of a
// meal written to their day's file in data/food/, then ingested into the food table, as Yazio's
// days are. The recents and a meal copied read the whole table, Yazio's foods too.

// The recents: the foods of these last days, this many of them
const RECENT_DAYS = 60
const RECENT_COUNT = 8

// A meal of foods: today by default, its meal by the clock. id: its one food's, drawn by the form
// that sends it
interface LogInput {
  readonly day?: string | undefined
  readonly meal?: MealKind | undefined
  readonly id?: Instant | undefined
  readonly foods: Arr.NonEmptyReadonlyArray<Helping>
}

// A food of the diary: its day, its id
interface FoodKey {
  readonly day: string
  readonly id: Instant
}

// A meal of a day
interface MealKey {
  readonly day: string
  readonly meal: MealKind
}

// The foods as written, and their day
interface Logged {
  readonly day: string
  readonly foods: ReadonlyArray<FoodItem>
}

// Sent again by its form, removed since
export class FoodRemoved extends Schema.TaggedError<FoodRemoved>()('FoodRemoved', {
  message: Schema.String,
}) {}

// No meal noted yet
const NEVER = { breakfast: null, lunch: null, snack: null, dinner: null }

export class Diary extends Context.Service<
  Diary,
  {
    // A food its form sends again is put right where it is; removed since, it does not come back
    readonly log: (
      input: LogInput
    ) => Effect.Effect<Logged, ChangeRefused | FoodRemoved | Unreadable | SqlError.SqlError>
    // A food's amount and figures put right. was: what the page had of it, compared under the file's
    // lock
    readonly edit: (
      key: FoodKey,
      change: { readonly was: Held; readonly portion: Portion }
    ) => Effect.Effect<Corrected, ChangeRefused | Unreadable>
    // The foods of a past meal, Yazio's too, into today's same meal, now
    readonly repeat: (
      from: MealKey
    ) => Effect.Effect<Logged, ChangeRefused | Unreadable | SqlError.SqlError>
    // The food removed; one of Yazio's is in no file of this diary
    readonly remove: (key: FoodKey) => Effect.Effect<FoodItem, ChangeRefused | Unreadable>
    readonly recents: Effect.Effect<ReadonlyArray<Helping>, SqlError.SqlError>
    // The last day before today each meal was noted
    readonly lastDays: Effect.Effect<Readonly<Record<MealKind, string | null>>, SqlError.SqlError>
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

      // The ids removed, of which the files keep nothing
      // shortcut: a restart forgets them, after which a form sent again brings its food back unsaid;
      // keep them in a file if that is ever met
      const removed = yield* Ref.make(HashSet.empty<Instant>())

      // Where the food of a form is when it was sent before, were it days ago
      const sentBefore = Effect.fnUntraced(function* (id: Instant, name: string) {
        if (HashSet.has(yield* Ref.get(removed), id)) {
          return yield* new FoodRemoved({ message: FOOD_GONE })
        }
        const [before] = yield* sql<MealKey>`
          SELECT day, meal FROM food WHERE id = ${id} AND name = ${name}`
        return before
      })

      const log = Effect.fn('Diary.log')(function* (input: LogInput) {
        const at = yield* Clock.currentTimeMillis
        const before =
          input.id === undefined ? {} : yield* sentBefore(input.id, input.foods[0].name)
        const when = momentOf({ ...before, ...input }, at)
        if (Result.isFailure(when)) {
          return yield* new ChangeRefused({ message: when.failure })
        }
        const foods = yield* files.update(diaryPath(when.success.day), (current) =>
          Result.succeed(withFoods(current, { ...input, when: when.success, at }))
        )
        yield* reingest
        return { day: when.success.day, foods }
      })

      const edit = Effect.fn('Diary.edit')(function* (
        { day, id }: FoodKey,
        { was, portion }: { readonly was: Held; readonly portion: Portion }
      ) {
        const answer = yield* files.update(diaryPath(day), (current) =>
          withCorrection(current, { id, was, to: portionEaten(portion) })
        )
        yield* reingest
        return answer
      })

      const repeat = Effect.fn('Diary.repeat')(function* ({ day, meal }: MealKey) {
        const at = yield* Clock.currentTimeMillis
        const now = parisWall(at)
        // None from today on: today's own meal would be copied onto itself
        const rows = yield* sql<FoodRow>`
          SELECT day, id, time, meal, name, amount, unit, kcal, carb_g, protein_g, fat_g FROM food
          WHERE day = ${day} AND meal = ${meal} AND day < ${now.day} ORDER BY time, id`
        const foods = yield* files.update(diaryPath(now.day), (current) =>
          withMeal(current, { when: { ...now, meal }, at, foods: Arr.map(rows, foodOf) })
        )
        yield* reingest
        return { day: now.day, foods }
      })

      const remove = Effect.fn('Diary.remove')(function* (key: FoodKey) {
        const food = yield* files.update(diaryPath(key.day), (current) =>
          withoutFood(current, key.id)
        )
        yield* Ref.update(removed, HashSet.add(key.id))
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

      const lastDays = Effect.gen(function* () {
        const today = yield* parisToday
        const rows = yield* sql<MealKey>`
          SELECT meal, max(day) AS day FROM food WHERE day < ${today} GROUP BY meal`
        return { ...NEVER, ...Rec.fromEntries(Arr.map(rows, ({ meal, day }) => [meal, day])) }
      })

      return Diary.of({ log, edit, repeat, remove, recents, lastDays })
    })
  )
}
