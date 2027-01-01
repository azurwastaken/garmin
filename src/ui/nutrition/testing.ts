import { Array as Arr, Effect, Layer, Result } from 'effect'
import type { Duration } from 'effect'
import { TestHost } from 'effect/ui/testing'

import { Refused } from '../../api/rpcs.ts'
import { addDays } from '../../days.ts'
import type { Changed } from '../../json-files.ts'
import type { FoodEntry } from '../../nutrition/eaten.ts'
import { leverWindows } from '../../nutrition/levers.ts'
import { measurementsView, withMeasures, withoutMeasures } from '../../nutrition/measure.ts'
import type { Entry } from '../../nutrition/measure.ts'
import { nutritionView } from '../../nutrition/nutrition.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { DEFAULT_PLAN, withGain } from '../../nutrition/plan.ts'
import type { Gain, NutritionPlan } from '../../nutrition/plan.ts'
import { TURNING } from '../../nutrition/testing.ts'
import { dailyWeighIns } from '../../nutrition/trend.ts'
import { apiOf } from '../testing.ts'

// A made-up weight for the pages' tests, and the server that answers its reads and its writes with the
// core's own functions, as the real one does: in a gain, on Monday 28 December 2026

export const TODAY = '2026-12-28'

// A weigh-in every other day for five weeks, up to a day and its weight, at a pace in kg a week
export const weighed = (until: string, kg: number, perWeek: number) =>
  dailyWeighIns(
    Arr.makeBy(18, (index) => {
      const day = addDays(until, -2 * index)
      return {
        time: `${day}T06:00:00.000Z`,
        day,
        weight_kg: kg - (perWeek / 7) * 2 * index,
        body_fat_pct: 18,
        muscle_mass_kg: 55,
        source: 'WITHINGS',
      }
    })
  )

// What the page reads of a day, a deficit's unless told
export const viewOn = (
  today: string,
  change: Partial<Parameters<typeof nutritionView>[0]> = {}
): NutritionView =>
  nutritionView({
    plan: DEFAULT_PLAN,
    today,
    span: 90,
    weighIns: weighed(today, 70.4, -0.4),
    over: false,
    done: [],
    planned: [],
    burn: { before: [], resting: [] },
    z4FloorBpm: null,
    supplements: [],
    facts: {
      active_days: 20,
      strength_sessions: 4,
      running_km: 240,
      steps: Arr.makeBy(28, () => 6000),
      nights: [],
    },
    windows: leverWindows(today),
    food: [],
    ...change,
  })

// As many whole days of food before one, 28 at most, each with these proteins
export const eatenBefore = (today: string, days: number, protein_g: number) =>
  Arr.map(Arr.take(Arr.range(1, 28), days), (ago): FoodEntry => {
    const day = addDays(today, -ago)
    return {
      day,
      id: `${day}T11:00:00.000Z`,
      time: `${day} 12:00:00`,
      meal: 'lunch',
      name: 'Lentilles',
      amount: 500,
      unit: 'g',
      kcal: 2000,
      carb_g: 250,
      protein_g,
      fat_g: 50,
    }
  })

// Three sheets, every part taken
export const LATEST: Entry = {
  day: TODAY,
  waist: 77,
  chest: 93,
  shoulders: 111,
  left_arm: 30.5,
  right_arm: 31,
  left_thigh: 53.5,
  right_thigh: 54.5,
  hips: 94,
}
export const BEFORE: Entry = {
  day: '2026-12-14',
  waist: 78,
  chest: 92,
  shoulders: 111,
  left_arm: 30,
  right_arm: 31,
  left_thigh: 53,
  right_thigh: 54,
  hips: 94,
}
export const OLDEST: Entry = {
  day: '2026-11-30',
  waist: 77.5,
  chest: 91.5,
  shoulders: 110.5,
  left_arm: 29.5,
  right_arm: 30.5,
  left_thigh: 52.5,
  right_thigh: 53.5,
  hips: 93.5,
}

type Calls = Parameters<typeof apiOf>[0]
type Sent<Tag extends keyof Calls> = Parameters<NonNullable<Calls[Tag]>>[0]

// Its sheets, its plan, its food, its today, how long a read and a write take, whether it reads at all and what
// it refuses a write with change as a test says, its writes counted; a call of the test's own takes the place of
// its answer
export const weightOf = (
  initial: {
    readonly sheets?: ReadonlyArray<Entry>
    readonly plan?: NutritionPlan
    readonly food?: ReadonlyArray<FoodEntry>
  } = {},
  calls: Calls = {}
) => {
  const saved: Array<Sent<'SaveMeasurements'>> = []
  const erased: Array<Entry> = []
  const gains: Array<Gain> = []
  const server: {
    sheets: ReadonlyArray<Entry>
    plan: NutritionPlan
    food: ReadonlyArray<FoodEntry>
    today: string
    read: Duration.Input
    write: Duration.Input
    down: boolean
    refusal: string | null
    writes: number
  } = {
    sheets: [],
    plan: TURNING,
    food: [],
    today: TODAY,
    read: 0,
    write: 0,
    down: false,
    refusal: null,
    writes: 0,
    ...initial,
  }

  const answered = <A>(read: () => A) =>
    Effect.suspend(() =>
      server.down
        ? Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' }))
        : Effect.delay(Effect.sync(read), server.read)
    )
  const written = <A>(change: () => Result.Result<A, string>) => {
    server.writes += 1
    return Effect.suspend(() =>
      Result.match(server.refusal === null ? change() : Result.fail(server.refusal), {
        onFailure: (message) => Effect.fail(new Refused({ status: 400, message })),
        onSuccess: Effect.succeed,
      })
    ).pipe(Effect.delay(server.write))
  }
  // The sheets' file changed by the core
  const filed = <A>({ next, answer }: Changed<ReadonlyArray<Entry>, A>) => {
    server.sheets = next
    return answer
  }

  const layer = apiOf({
    Settings: () => Effect.succeed({ theme: 'paper' as const, features: ['nutrition' as const] }),
    Nutrition: ({ span }) =>
      answered(() =>
        viewOn(server.today, {
          plan: server.plan,
          span,
          weighIns: weighed(server.today, 68.2, 0.2),
          food: server.food,
        })
      ),
    Measurements: () => answered(() => measurementsView(server.sheets, server.today)),
    SetGain: ({ gain }) => {
      gains.push(gain)
      return written(() =>
        Result.map(withGain(server.plan, gain, server.today), (plan) => {
          server.plan = plan
          return plan
        })
      )
    },
    SaveMeasurements: (input) => {
      saved.push(input)
      return written(() =>
        Result.map(withMeasures(server.sheets, { ...input, today: server.today }), filed)
      )
    },
    EraseMeasurements: ({ was }) => {
      erased.push(was)
      return written(() => Result.succeed(filed(withoutMeasures(server.sheets, was))))
    },
    ...calls,
  })
  return { saved, erased, gains, server, layer: layer.pipe(Layer.provideMerge(TestHost.layer())) }
}
