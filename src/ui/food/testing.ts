import { Array as Arr, Effect, Layer, Order, Result } from 'effect'
import type { Duration } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlPlay } from 'effect/ui/html/testing'
import { TestHost } from 'effect/ui/testing'
import type { Locator } from 'effect/ui/testing'

import { Refused } from '../../api/rpcs.ts'
import type { FoodDayView } from '../../api/views.ts'
import { isInstant } from '../../caffeine/intake.ts'
import {
  FOOD_GONE,
  foodOf,
  portionEaten,
  withCorrection,
  withFoods,
  withMeal,
  withoutFood,
} from '../../food/food.ts'
import type { DayFile, Helping } from '../../food/food.ts'
import type { Changed } from '../../json-files.ts'
import { eatenDays, eatenOn } from '../../nutrition/eaten.ts'
import type { FoodEntry } from '../../nutrition/eaten.ts'
import { dayIdeas } from '../../nutrition/ideas.ts'
import { supplementsOn } from '../../nutrition/supplements.ts'
import type { FoodItem } from '../../yazio/diary.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

// A made-up food diary for the pages' tests, on Thursday 10 December 2026, and the server that answers
// its reads and its writes with the core's own functions, as the real one does.

export const TODAY = '2026-12-10'
export const YESTERDAY = '2026-12-09'

export const SKYR: Helping = {
  name: 'Skyr',
  nutrients: { kcal: 63, carb_g: 4, protein_g: 11, fat_g: null },
  quantity: { amount: 150, per: 100, unit: 'g' },
}

// An entry of the app's own diary, its id an instant
export const entry = (given: Partial<FoodEntry> & Pick<FoodEntry, 'name'>): FoodEntry => {
  const { day = TODAY } = given
  return {
    day,
    id: `${day}T07:10:00.000Z`,
    time: `${day} 08:10:00`,
    meal: 'breakfast',
    amount: 100,
    unit: 'g',
    kcal: 100,
    carb_g: 10,
    protein_g: 10,
    fat_g: 2,
    ...given,
  }
}

// 380 kcal, 65, 12 and 8 g for 100 g
export const OATS = entry({
  name: 'Flocons d’avoine',
  amount: 50,
  kcal: 190,
  carb_g: 32.5,
  protein_g: 6,
  fat_g: 4,
})
// Yesterday's breakfast
export const YOGHURT = entry({
  day: YESTERDAY,
  id: `${YESTERDAY}T07:30:00.000Z`,
  time: `${YESTERDAY} 08:30:00`,
  name: 'Yaourt nature',
  amount: 125,
  kcal: 77.5,
  carb_g: 5.9,
  protein_g: 4.9,
  fat_g: null,
})
export const BANANA = entry({
  day: YESTERDAY,
  id: `${YESTERDAY}T07:30:00.001Z`,
  time: `${YESTERDAY} 08:30:00`,
  name: 'Banane',
  kcal: 89,
  carb_g: 20,
  protein_g: 1.1,
  fat_g: 0.3,
})

// A cut network
export const CUT = new RpcClientError.RpcClientError({
  reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
})

// An easy run still to do
const TARGET = {
  kcal: 1900,
  base_kcal: 1590,
  sessions: [{ sport: 'running', kcal: 310, estimated: true }],
  protein_g: 130,
  run_carbs_g_per_h: null,
}

type Calls = Parameters<typeof apiOf>[0]
type Sent<Tag extends keyof Calls> = Parameters<NonNullable<Calls[Tag]>>[0]

const itemOf = (row: FoodEntry): FoodItem => ({
  id: row.id,
  time: row.time,
  meal: row.meal,
  ...foodOf(row),
})
const rowOf = (day: string, { nutrients, ...item }: FoodItem): FoodEntry => ({
  day,
  ...item,
  kcal: nutrients?.kcal ?? null,
  carb_g: nutrients?.carb_g ?? null,
  protein_g: nutrients?.protein_g ?? null,
  fat_g: nutrients?.fat_g ?? null,
})

// Its rows, its today, the meal of its clock, how long a read and a write take, then the answer of a
// write on file, whether that answer is lost on its way, whether it reads at all and what it refuses a
// write with change as a test says, its writes counted; a call of the test's own takes the place of its
// answer
export const diaryOf = (
  initial: ReadonlyArray<FoodEntry>,
  view: Partial<FoodDayView> = {},
  calls: Calls = {}
) => {
  const logged: Array<Sent<'LogFood'>> = []
  const deleted: Array<string> = []
  const edited: Array<Sent<'EditFood'>> = []
  const repeated: Array<Sent<'RepeatMeal'>> = []
  const server: {
    rows: ReadonlyArray<FoodEntry>
    today: string
    meal: FoodDayView['meal']
    read: Duration.Input
    write: Duration.Input
    answer: Duration.Input
    isLost: boolean
    down: boolean
    refusal: string | null
    writes: number
  } = {
    rows: initial,
    today: TODAY,
    meal: 'lunch',
    read: 0,
    write: 0,
    answer: 0,
    isLost: false,
    down: false,
    refusal: null,
    writes: 0,
  }

  const isOwn = (row: FoodEntry, day: string) => row.day === day && isInstant(row.id)
  // A day's file changed by the core, at noon in Paris; Yazio's foods are in none
  const written = <A>(
    day: string,
    change: (file: DayFile) => Result.Result<Changed<DayFile, A>, string>
  ) => {
    server.writes += 1
    return Effect.suspend(() => {
      const items = Arr.map(
        Arr.filter(server.rows, (row) => isOwn(row, day)),
        itemOf
      )
      const result = server.refusal === null ? change({ day, items }) : Result.fail(server.refusal)
      if (Result.isFailure(result)) {
        return Effect.fail(new Refused({ status: 400, message: result.failure }))
      }
      const { next, answer } = result.success
      server.rows = [
        ...Arr.filter(server.rows, (row) => !isOwn(row, day)),
        ...Arr.map(next.items, (item) => rowOf(day, item)),
      ]
      return Effect.succeed(answer)
    }).pipe(
      Effect.delay(server.write),
      Effect.tap(() => Effect.sleep(server.answer)),
      Effect.tap(() => (server.isLost ? Effect.fail(CUT) : Effect.void))
    )
  }
  const noon = (day: string) => ({ clock: '12:00', at: Date.parse(`${day}T11:00:00.000Z`) })

  const layer = apiOf({
    Settings: () => Effect.succeed({ theme: 'paper' as const, features: ['nutrition' as const] }),
    FoodDay: ({ day: asked = server.today }) =>
      Effect.suspend(() => {
        if (server.down) {
          return Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' }))
        }
        const { rows, today } = server
        const day = asked > today ? today : asked
        const lastDay = (meal: FoodEntry['meal']) =>
          Arr.match(
            Arr.filter(rows, (row) => row.meal === meal && row.day < today),
            {
              onEmpty: () => null,
              onNonEmpty: (past) =>
                Arr.max(
                  Arr.map(past, (row) => row.day),
                  Order.String
                ),
            }
          )
        return Effect.succeed({
          today,
          day,
          meal: day === today ? server.meal : null,
          target: TARGET,
          type: 'easy' as const,
          eaten: eatenOn(rows, day),
          days: eatenDays(rows, day),
          recents: [SKYR],
          again: {
            breakfast: lastDay('breakfast'),
            lunch: lastDay('lunch'),
            snack: lastDay('snack'),
            dinner: lastDay('dinner'),
          },
          assistant: true,
          // Today's alone, none recorded unless a test says
          supplements: day === today ? supplementsOn([], day) : null,
          ideas: day === today ? dayIdeas(TARGET) : null,
          ...view,
        })
      }).pipe((read) => Effect.suspend(() => Effect.delay(read, server.read))),
    LogFood: (input) => {
      logged.push(input)
      if (input.id !== undefined && Arr.contains(deleted, input.id)) {
        return Effect.fail(new Refused({ status: 404, message: FOOD_GONE }))
      }
      const day = input.day ?? server.today
      const { clock, at } = noon(day)
      const when = { day, clock, meal: input.meal ?? 'lunch' }
      return Effect.map(
        written(day, (file) => Result.succeed(withFoods(file, { ...input, when, at }))),
        (foods) => ({ day, foods })
      )
    },
    EditFood: (input) => {
      edited.push(input)
      const { day, id, was, portion } = input
      return written(day, (file) => withCorrection(file, { id, was, to: portionEaten(portion) }))
    },
    RepeatMeal: (input) => {
      repeated.push(input)
      const { today } = server
      const { clock, at } = noon(today)
      const foods = Arr.map(
        Arr.filter(
          server.rows,
          (row) => row.day === input.day && row.meal === input.meal && row.day < today
        ),
        foodOf
      )
      const when = { day: today, clock, meal: input.meal }
      return Effect.map(
        written(today, (file) => withMeal(file, { when, at, foods })),
        (copied) => ({ day: today, foods: copied })
      )
    },
    DeleteFood: ({ day, id }) => {
      deleted.push(id)
      return written(day, (file) => withoutFood(file, id))
    },
    ...calls,
  })
  return {
    logged,
    deleted,
    edited,
    repeated,
    server,
    layer: layer.pipe(Layer.provideMerge(TestHost.layer())),
  }
}

// The whole app over a made-up server, at an address, its history to read; or over the history of one
// closed since, what its pages kept lost with it
export const appOver = <Server extends Pick<ReturnType<typeof diaryOf>, 'layer'>>(
  url: string,
  server: Server,
  history = Router.memoryHistory(url)
) => ({
  ...server,
  history,
  layer: Layer.merge(server.layer, Router.memory({ routes: AppRoute, history })),
})
// It waits for the writes on their way before it closes (kept of rpc.ts): a test ends by the minute the longest one
// may take
export const opened = Effect.tap(HtmlPlay.make(App, Router.props(AppRoute)), () =>
  Effect.addFinalizer(() => TestClock.adjust('1 minute'))
)

// A link pressed: where it leads, as the browser would
export const follow = (
  play: { readonly root: { readonly all: (at: Locator.Locator) => ReadonlyArray<Locator.Node> } },
  link: Locator.Locator
) =>
  Effect.gen(function* () {
    const href = play.root.all(link)[0]?.attrs?.['href']
    yield* (yield* Router.Router).navigate(href ?? `no ${link.description}`)
  })
