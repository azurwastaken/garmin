import { expect, layer } from '@effect/vitest'
import { DateTime, Effect, Layer, String as Str, Array as Arr, Option } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, test } from 'vitest'

import { fitRun, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { addDays, monthEnd, parisToday } from '../days.ts'
import { Ingest, Storage } from '../ingest.ts'
import { foodPath } from '../yazio/diary.ts'

import { eatenDays, eatenOn } from './eaten.ts'
import type { FoodEntry } from './eaten.ts'
import { leverWindows } from './levers.ts'
import {
  burnFactsOn,
  leverFactsOn,
  Nutrition,
  nutritionView,
  sessionsBetween,
  sessionsOn,
} from './nutrition.ts'
import { DEFAULT_PLAN, PLAN_PATH } from './plan.ts'
import { SUPPLEMENTS_PATH } from './supplements.ts'
import { GAIN, TURNING } from './testing.ts'
import { dailyWeighIns } from './trend.ts'

const TestLayer = testLayer(Nutrition.layer.pipe(Layer.provideMerge(Storage)))

// Garmin weigh-ins, in Connect's shape: a file a month
const putWeighIns = (weighIns: ReadonlyArray<readonly [string, number]>) =>
  Effect.forEach(
    Map.groupBy(weighIns, ([day]) => Str.slice(day, 0, 7)),
    ([month, inMonth]) =>
      put(`connect/body/${month}.json`, {
        startDate: `${month}-01`,
        endDate: monthEnd(`${month}-01`),
        dateWeightList: Arr.map(inMonth, ([day, kg]) => ({
          calendarDate: day,
          timestampGMT: Date.parse(`${day}T06:00:00Z`),
          weight: kg * 1000,
          sourceType: 'INDEX_SCALE',
        })),
      }),
    { discard: true }
  )

// A day of the deficit with nothing read
const QUIET: Parameters<typeof nutritionView>[0] = {
  plan: DEFAULT_PLAN,
  today: '2026-11-24',
  span: 90,
  weighIns: dailyWeighIns([]),
  over: false,
  done: [],
  planned: [],
  burn: { before: [], resting: [] },
  z4FloorBpm: null,
  supplements: [],
  facts: { active_days: 0, strength_sessions: 0, running_km: 0, steps: [], nights: [] },
  windows: leverWindows('2026-11-24'),
  food: [],
}

// An entry of the diary: 10.4 g of protein, 30 of carbs and 5 of fat, but for what is given
const entry = (
  fields: Pick<FoodEntry, 'day' | 'time' | 'meal' | 'kcal'> & Partial<FoodEntry>
): FoodEntry => ({
  id: `e-${fields.time}`,
  name: 'Riz',
  amount: 100,
  unit: 'g',
  carb_g: 30,
  protein_g: 10.4,
  fat_g: 5,
  ...fields,
})

describe('nutritionView', () => {
  test('judges the trend in the phase today falls in, from that phase’s start', () => {
    const view = nutritionView({
      ...QUIET,
      weighIns: dailyWeighIns(
        Arr.map(['2026-11-13', '2026-11-16', '2026-11-18', '2026-11-24'], (day) => ({
          time: `${day}T06:00:00.000Z`,
          day,
          weight_kg: 71,
          body_fat_pct: null,
          muscle_mass_kg: null,
          source: null,
        }))
      ),
    })
    expect(view).toMatchObject({
      day: { type: 'rest' },
      target: { kcal: 1900 },
      phase: { kind: 'deficit', from: '2026-11-19' },
      trend: { kind: 'too-few', from: '2026-11-19', weigh_ins: 1 },
      status: 'too-few',
      latest: { day: '2026-11-24' },
    })
    expect(view.days).toHaveLength(90)
    // Four weigh-ins in the last 14 days, none with a fat %: the target, not the peak
    expect(view.peak).toMatchObject({
      kind: 'too-few',
      weight_kg: 71,
      weigh_ins: { all: 4, with_fat: 0 },
    })
    // Protein per kg of their 14 days
    expect(
      Option.getOrUndefined(Arr.findFirst(view.levers, (lever) => lever.key === 'protein'))
    ).toMatchObject({
      measured: { from: '2026-11-11', to: '2026-11-24' },
    })
    expect(view.supplements).toStrictEqual({
      today: '2026-11-24',
      moments: [],
      items: [],
      totals: { from: '2026-11-24', nutrients: [] },
    })
    // A rest day's ideas, at its 1 900 kcal
    expect(view.ideas).toMatchObject({ kind: 'day', meals: { length: 4 } })
  })

  test('weighs protein against the latest weigh-in when none is in the last 14 days', () => {
    const view = nutritionView({
      ...QUIET,
      weighIns: dailyWeighIns([
        {
          time: '2026-10-01T06:00:00.000Z',
          day: '2026-10-01',
          weight_kg: 72,
          body_fat_pct: null,
          muscle_mass_kg: null,
          source: null,
        },
      ]),
    })
    expect(view.peak.kind).toBe('no-weigh-in')
    expect(
      Option.getOrUndefined(Arr.findFirst(view.levers, (lever) => lever.key === 'protein'))
    ).toMatchObject({
      measured: { from: '2026-10-01', to: '2026-10-01' },
    })
  })
})

describe('the day’s target', () => {
  const run = { sport: 'running', minutes: 48, km: 8, z45_minutes: 0, calories: 360 }
  const plannedRun = {
    name: 'Footing',
    description: null,
    sport: 'running',
    steps: null,
    minutes: 40,
    km: null,
  }
  const weights = { ...plannedRun, name: 'Renfo', sport: 'strength_training' }

  test('is the phase’s base and what each session burns beyond rest, those of the levers too', () => {
    // 1 800 kcal of rest a day, 1.25 a minute: the run's 48 minutes burned 60 of them
    const burn = {
      before: Arr.makeBy(3, () => ({
        sport: 'strength_training',
        minutes: 40,
        km: null,
        calories: 210,
      })),
      resting: [1750, 1800, 4800],
    }
    const day = { ...QUIET, burn, done: [run], planned: [plannedRun, weights] }
    expect(nutritionView(day).target).toMatchObject({
      kcal: 2360,
      base_kcal: 1900,
      sessions: [
        { sport: 'running', kcal: 300, estimated: false },
        { sport: 'strength_training', kcal: 160, estimated: true },
      ],
    })
    // The marathon's own weeks, then after them
    expect(nutritionView({ ...day, today: '2027-02-01' }).target.kcal).toBe(2630)
    const later = nutritionView({ ...QUIET, today: '2027-05-01' })
    expect(later).toMatchObject({ phase: null, target: { kcal: 2170, sessions: [] } })
    expect(
      Option.getOrUndefined(Arr.findFirst(later.levers, (lever) => lever.key === 'rest-days'))?.text
    ).toContain('2 170 kcal')
  })

  test.for([
    // The eve, the first day and the last, then the maintenance after
    ['2026-12-19', 2170],
    ['2026-12-20', 2390],
    ['2027-04-30', 2390],
    ['2027-05-01', 2170],
  ] as const)('on %s starts from %i kcal: a gain has its own', ([today, base]) => {
    const view = nutritionView({ ...QUIET, plan: TURNING, today, done: [run] })
    expect(view.target).toMatchObject({ base_kcal: base, sessions: { length: 1 } })
    expect(view.target.kcal).toBeGreaterThan(base)
  })

  test('takes a day of the base as the rest of one no watch measured', () => {
    // 48 minutes of 1 900 kcal: 63
    expect(nutritionView({ ...QUIET, done: [run] }).target.kcal).toBe(2200)
  })

  test('counts only what was done of a day gone', () => {
    const missed = { ...QUIET, planned: [plannedRun, weights] }
    expect(nutritionView(missed).day).toMatchObject({ type: 'easy', from: 'planned' })
    expect(nutritionView({ ...missed, over: true })).toMatchObject({
      day: { type: 'rest', from: 'nothing', reason: 'rien de fait' },
      target: { kcal: 1900, sessions: [] },
    })
    expect(nutritionView({ ...missed, over: true, done: [run] })).toMatchObject({
      day: { type: 'easy', from: 'done' },
      target: { kcal: 2200, sessions: { length: 1 } },
    })
  })
})

describe('the proteins eaten', () => {
  // A deficit of 1,900 kcal since before the 28 days
  const losing = { kind: 'deficit', from: '2026-10-01', to: '2027-01-31' } as const
  const LOSING = { ...QUIET, plan: { ...DEFAULT_PLAN, phases: [losing] } }
  // A meal of 20 g of protein on each of the seven days before 24 November, and on the day itself
  const meals = (kcal: number) =>
    Arr.makeBy(8, (index) => {
      const day = addDays('2026-11-17', index)
      return entry({ day, time: `${day} 12:40:00`, meal: 'lunch', kcal, protein_g: 20 })
    })

  test('are read over the 28 days before, and the lever with them', () => {
    const view = nutritionView({
      ...LOSING,
      food: meals(1000),
      weighIns: dailyWeighIns([
        {
          time: '2026-11-24T06:00:00.000Z',
          day: '2026-11-24',
          weight_kg: 70,
          body_fat_pct: null,
          muscle_mass_kg: null,
          source: null,
        },
      ]),
    })
    expect(view.protein).toStrictEqual({
      from: '2026-10-27',
      to: '2026-11-23',
      noted: 7,
      mean_g: 20,
    })
    expect(
      Option.getOrUndefined(Arr.findFirst(view.levers, (lever) => lever.key === 'protein'))?.text
    ).toMatch(/^Tu manges 20 g de protéines par jour en moyenne \(7 jours notés\)/u)
  })

  test('count a day from half of its base, whatever was run since', () => {
    const run = { sport: 'running', minutes: 48, km: 8, z45_minutes: 0, calories: 660 }
    // 950 of 1,900: the day's whole target would ask 1,250
    expect(nutritionView({ ...LOSING, food: meals(950), done: [run] }).protein.noted).toBe(7)
    expect(nutritionView({ ...LOSING, food: meals(949) }).protein.noted).toBe(0)
    // On the gain's own base, 2,390, from the 20th on: the three days before it alone
    const gaining = { ...GAIN, from: '2026-11-20' }
    const turned = { ...LOSING.plan, phases: [{ ...losing, to: '2026-11-19' }, gaining] }
    expect(nutritionView({ ...LOSING, plan: turned, food: meals(1000) }).protein.noted).toBe(3)
  })
})

describe('eatenOn, eatenDays', () => {
  const food = [
    entry({ day: '2026-11-22', time: '2026-11-22 19:30:00', meal: 'dinner', kcal: 900 }),
    entry({ day: '2026-11-24', time: '2026-11-24 08:05:00', meal: 'breakfast', kcal: 410.4 }),
    // Yazio no longer knows it
    entry({
      day: '2026-11-24',
      time: '2026-11-24 08:10:00',
      meal: 'breakfast',
      kcal: null,
      carb_g: null,
      protein_g: null,
      fat_g: null,
    }),
    entry({ day: '2026-11-24', time: '2026-11-24 12:40:00', meal: 'lunch', kcal: 620.3 }),
  ]

  test('sums a day by meal, an entry without nutrients for nothing', () => {
    expect(eatenOn(food, '2026-11-24')).toStrictEqual({
      day: '2026-11-24',
      logged: true,
      kcal: 1031,
      carb_g: 60,
      protein_g: 21,
      fat_g: 10,
      partial: ['kcal', 'carb_g', 'protein_g', 'fat_g'],
      meals: [
        {
          meal: 'breakfast',
          kcal: 410,
          carb_g: 30,
          protein_g: 10,
          fat_g: 5,
          partial: ['kcal', 'carb_g', 'protein_g', 'fat_g'],
          entries: food.slice(1, 3),
        },
        {
          meal: 'lunch',
          kcal: 620,
          carb_g: 30,
          protein_g: 10,
          fat_g: 5,
          partial: [],
          entries: food.slice(3),
        },
      ],
    })
  })

  // A food typed by hand with its kcal alone, or one Yazio gives without a macro
  test.for([
    { missing: { protein_g: null }, partial: ['protein_g'], protein: 10 },
    {
      missing: { carb_g: null, protein_g: null, fat_g: null },
      partial: ['carb_g', 'protein_g', 'fat_g'],
      protein: 10,
    },
    { missing: { kcal: null }, partial: ['kcal'], protein: 21 },
    { missing: {}, partial: [], protein: 21 },
  ] as const)(
    'says which totals are at least what they show: $partial',
    ({ missing, partial, protein }) => {
      const day = [
        entry({ day: '2026-11-24', time: '2026-11-24 08:05:00', meal: 'breakfast', kcal: 400 }),
        entry({
          day: '2026-11-24',
          time: '2026-11-24 12:40:00',
          meal: 'lunch',
          kcal: 600,
          ...missing,
        }),
      ]
      expect(eatenOn(day, '2026-11-24')).toMatchObject({ partial, protein_g: protein })
      expect(eatenDays(day, '2026-11-24')[6]).toMatchObject({ partial })
    }
  )

  test('tells a day not logged from one eaten, over the week up to today', () => {
    expect(
      Arr.map(eatenDays(food, '2026-11-24'), ({ day, logged, kcal }) => [day, logged, kcal])
    ).toStrictEqual([
      ['2026-11-18', false, 0],
      ['2026-11-19', false, 0],
      ['2026-11-20', false, 0],
      ['2026-11-21', false, 0],
      ['2026-11-22', true, 900],
      ['2026-11-23', false, 0],
      ['2026-11-24', true, 1031],
    ])
    expect(eatenOn([], '2026-11-24')).toMatchObject({ logged: false, meals: [] })
  })
})

// The real clock: the page's days end today
layer(TestLayer, { excludeTestServices: true })('Nutrition', (test) => {
  test.effect(
    'reads the zone-4 floor of the latest run, the day’s plan, and the weigh-ins the corridor needs',
    () =>
      Effect.gen(function* () {
        const today = yield* parisToday
        // Yesterday's run: its zone tops [100, 120, 140, 155, 170, 185], zone 4 from 155
        yield* put(
          'fit/2026/42.fit',
          fitRun({
            start: DateTime.toDateUtc(DateTime.makeUnsafe(`${addDays(today, -1)}T06:00:00Z`)),
          })
        )
        // Today's plan: an HR target up to 160, into zone 4 (zone 5's 170 would make it easy)
        yield* put(`connect/calendar/${Str.slice(today, 0, 7)}.json`, {
          calendarItems: [
            { id: 1, itemType: 'workout', title: 'Footing', date: today, workoutId: 9 },
          ],
        })
        yield* put('connect/workouts/9.json', {
          workoutId: 9,
          workoutName: 'Footing',
          sportType: { sportTypeKey: 'running' },
          estimatedDurationInSecs: 2400,
          workoutSegments: [
            {
              workoutSteps: [
                {
                  type: 'ExecutableStepDTO',
                  stepType: { stepTypeKey: 'interval' },
                  endCondition: { conditionTypeKey: 'time' },
                  endConditionValue: 1200,
                  targetType: { workoutTargetTypeKey: 'heart.rate.zone' },
                  targetValueOne: 150,
                  targetValueTwo: 160,
                },
              ],
            },
          ],
        })
        // A deficit begun 120 days ago, older than the 90 days shown: its corridor starts from the
        // mean of the week before it
        const start = addDays(today, -120)
        yield* put('nutrition/plan.json', {
          ...DEFAULT_PLAN,
          phases: [{ kind: 'deficit', from: start, to: addDays(today, 30) }],
        })
        yield* putWeighIns([
          [addDays(start, -3), 72],
          [start, 71],
          [today, 69.5],
        ])
        yield* Ingest.use((ingest) => ingest.run())

        const view = yield* Nutrition.use((nutrition) => nutrition.view(90))
        // The floor is $[3]: 140 or easy would be another index
        expect(view.day).toStrictEqual({
          type: 'quality',
          from: 'planned',
          reason: 'cible FC 150-160 au-dessus de 155 (zone 4)',
        })
        // Yesterday's run alone tells no rate yet: 40 minutes at a run's METs, over the base
        expect(view.target).toMatchObject({
          kcal: 2240,
          base_kcal: 1900,
          sessions: [{ sport: 'running', kcal: 340, estimated: true }],
        })
        expect(view.days).toHaveLength(90)
        // 71.5 on the deficit's first day, 120 days (17 weeks and 1 day) of 0.3 to 0.5 kg a week
        const weeks = 120 / 7
        expect(view.days.at(-1)).toMatchObject({
          day: today,
          weight_kg: 69.5,
          lo: Number((71.5 - 0.5 * weeks).toFixed(2)),
          hi: Number((71.5 - 0.3 * weeks).toFixed(2)),
        })
        expect(view.latest).toMatchObject({ day: today, weight_kg: 69.5, source: 'INDEX_SCALE' })
      })
  )

  test.effect('answers as of another day: its sessions, the weigh-ins up to it', () =>
    Effect.gen(function* () {
      const today = yield* parisToday
      const nutrition = yield* Nutrition
      yield* rows(sql`INSERT INTO planned_workouts (id, day, name, sport, estimated_duration_s)
        VALUES (2, ${addDays(today, -1)}, 'Renfo', 'strength_training', 2700),
          (3, ${addDays(today, 1)}, 'Footing', 'running', 2400)`)
      // At rest, 3 kcal a minute the day before yesterday, 4 yesterday, 6 so far today
      yield* rows(sql`INSERT INTO daily (day, total_kcal, active_kcal) VALUES
        (${addDays(today, -2)}, 4320, 0), (${addDays(today, -1)}, 5760, 0), (${today}, 8640, 0)`)
      // Yesterday: the 20-minute run done, the watch's 300 kcal less 60 of rest, the weights planned
      // and missed, the weigh-ins before today's
      const yesterday = yield* nutrition.view(90, addDays(today, -1))
      expect(yesterday).toMatchObject({
        today: addDays(today, -1),
        day: { type: 'easy', from: 'done' },
        target: { kcal: 2140, sessions: [{ sport: 'running', kcal: 240, estimated: false }] },
        latest: { weight_kg: 71 },
      })
      // Tomorrow: the run planned, at the rest of the whole days, today's weigh-in the latest
      const tomorrow = yield* nutrition.view(90, addDays(today, 1))
      expect(tomorrow).toMatchObject({
        today: addDays(today, 1),
        day: { type: 'easy', from: 'planned' },
        target: { sessions: [{ sport: 'running', kcal: 910, estimated: true }] },
        latest: { day: today, weight_kg: 69.5 },
      })
    })
  )

  test.effect('reads the diary of the week up to today, by the day files', () =>
    Effect.gen(function* () {
      const today = yield* parisToday
      const putDay = (day: string, kcal: number) =>
        put(foodPath(day), {
          day,
          totals: { kcal, carb_g: 30, protein_g: 10, fat_g: 5 },
          items: [
            {
              id: 'e1',
              time: `${day} 12:40:00`,
              meal: 'lunch',
              name: 'Riz',
              amount: 100,
              unit: 'g',
              nutrients: { kcal, carb_g: 30, protein_g: 10, fat_g: 5 },
            },
          ],
          fetched_at: `${day}T12:00:00.000Z`,
        })
      yield* putDay(today, 350)
      yield* putDay(addDays(today, -6), 500)
      yield* putDay(addDays(today, -7), 700)
      // The 28 days of the proteins, enough to count each: the first of them, the one before it
      yield* putDay(addDays(today, -28), 2000)
      yield* putDay(addDays(today, -29), 2000)
      yield* Ingest.use((ingest) => ingest.run())
      const view = yield* Nutrition.use((nutrition) => nutrition.view(90))
      expect(view.protein).toStrictEqual({
        from: addDays(today, -28),
        to: addDays(today, -1),
        noted: 1,
        mean_g: null,
      })
      expect(view.eaten).toMatchObject({
        day: today,
        logged: true,
        kcal: 350,
        meals: [{ meal: 'lunch', entries: [{ name: 'Riz', amount: 100, unit: 'g' }] }],
      })
      expect(Arr.map(view.eaten_days, (day) => day.kcal)).toStrictEqual([500, 0, 0, 0, 0, 0, 350])
    })
  )
})

layer(TestLayer)('the levers’ facts and the supplements’ file', (test) => {
  test.effect(
    'counts activity days, strength and running, leaves out unworn days, keeps every night',
    () =>
      Effect.gen(function* () {
        const windows = leverWindows('2026-11-24')
        // Nothing yet: zeros, never nulls
        expect(yield* leverFactsOn(windows)).toStrictEqual({
          active_days: 0,
          strength_sessions: 0,
          running_km: 0,
          steps: [],
          nights: [],
        })
        const activity = (id: number, day: string, sport: string, metres: number | null) =>
          rows(sql`INSERT INTO activities (id, sport, start_time, start_local, day, distance_m)
          VALUES (${id}, ${sport}, ${`${day}T06:00:00.000Z`}, ${`${day}T07:00:00`}, ${day}, ${metres})`)
        yield* activity(1, '2026-11-20', 'treadmill_running', 5000)
        yield* activity(2, '2026-11-20', 'strength_training', null)
        yield* activity(3, '2026-11-10', 'running', 10_500)
        // Breathing makes no active day
        yield* activity(5, '2026-11-12', 'breathwork', null)
        // This week's run is outside the 8 full weeks; today is outside the 28 days
        yield* activity(4, '2026-11-24', 'running', 8000)
        const day = (on: string, steps: number | null, sleep: number | null) =>
          rows(sql`INSERT INTO daily (day, steps, sleep_s, sleep_start)
          VALUES (${on}, ${steps}, ${sleep}, ${sleep === null ? null : `${on}T00:10:00.000Z`})`)
        yield* day('2026-11-21', 9000, 25_000)
        yield* day('2026-11-22', null, null)
        yield* day('2026-11-23', 0, 24_000)
        yield* day('2026-11-24', 4000, 23_000)
        expect(yield* leverFactsOn(windows)).toStrictEqual({
          active_days: 2,
          strength_sessions: 1,
          running_km: 15.5,
          steps: [9000],
          nights: [
            { sleep_s: 25_000, sleep_start: '2026-11-21T00:10:00.000Z' },
            { sleep_s: null, sleep_start: null },
            { sleep_s: 24_000, sleep_start: '2026-11-23T00:10:00.000Z' },
            { sleep_s: 23_000, sleep_start: '2026-11-24T00:10:00.000Z' },
          ],
        })
      })
  )

  test.effect('reads the sessions of a day, and what they are priced from', () =>
    Effect.gen(function* () {
      const put = (
        id: number,
        at: string,
        sport: string,
        [calories, moving, elapsed]: readonly [number | null, number | null, number | null],
        subSport: string | null = null
      ) =>
        rows(sql`INSERT INTO activities
          (id, sport, fit_sub_sport, start_time, start_local, day, distance_m, calories, moving_s, elapsed_s)
          VALUES (${id}, ${sport}, ${subSport}, ${`${at}T06:00:00.000Z`}, ${`${at}T07:00:00`}, ${at},
            6000, ${calories}, ${moving}, ${elapsed})`)
      yield* put(10, '2026-10-01', 'running', [400, 2400, 2500])
      // Garmin gives weights no moving time
      yield* put(11, '2026-10-02', 'strength_training', [200, 0, 3000])
      yield* put(12, '2026-10-03', 'breathwork', [30, 600, 600])
      yield* put(13, '2026-10-03', 'training', [30, 600, 600], 'breathing')
      yield* put(14, '2026-10-03', 'meditation', [30, 600, 600])
      // A manual entry's 0, and one without a time
      yield* put(15, '2026-10-04', 'running', [0, 1800, 1800])
      yield* put(16, '2026-10-05', 'running', [300, null, null])
      yield* put(17, '2026-10-06', 'running', [500, 3000, 3000])
      const facts = yield* burnFactsOn('2026-10-06')
      expect(facts.before).toStrictEqual([
        { sport: 'strength_training', minutes: 50, km: 6, calories: 200 },
        { sport: 'running', minutes: 40, km: 6, calories: 400 },
      ])
      // 90 days before, no more
      expect((yield* burnFactsOn('2026-12-31')).before).toHaveLength(2)
      expect((yield* burnFactsOn('2027-01-01')).before).toHaveLength(1)

      expect((yield* sessionsOn('2026-10-03')).done).toStrictEqual([])
      expect((yield* sessionsOn('2026-10-04')).done).toMatchObject([
        { sport: 'running', minutes: 30, calories: null },
      ])

      const day = (on: string, total: number | null, active: number | null) =>
        rows(
          sql`INSERT INTO daily (day, total_kcal, active_kcal) VALUES (${on}, ${total}, ${active})`
        )
      yield* day('2026-09-07', 9000, 0)
      yield* day('2026-09-08', 2400, 600)
      yield* day('2026-10-05', 2500, 690)
      yield* day('2026-10-04', null, null)
      // The day itself, unfinished
      yield* day('2026-10-06', 700, 100)
      expect((yield* burnFactsOn('2026-10-06')).resting).toStrictEqual([1800, 1810])
    })
  )

  test.effect(
    'reads a plan written with kcal by type of day, and says what one in no shape misses',
    () =>
      Effect.gen(function* () {
        const nutrition = yield* Nutrition
        const { base_kcal: _, ...former } = DEFAULT_PLAN
        yield* put(PLAN_PATH, {
          ...former,
          kcal: { rest: 1800, easy: 2500, quality: 2700, long: 3200 },
        })
        expect(yield* nutrition.plan).toStrictEqual({
          plan: { ...former, base_kcal: { deficit: 1800, maintenance: 2170 } },
          saved: true,
        })
        yield* put(PLAN_PATH, { ...DEFAULT_PLAN, base_kcal: { deficit: 1900 } })
        const { message } = yield* Effect.flip(nutrition.plan)
        expect(message).toContain('["base_kcal"]["maintenance"]')
      })
  )

  test.effect('the bounds of the gain under way change alone, in the plan as it is', () =>
    Effect.gen(function* () {
      const nutrition = yield* Nutrition
      yield* TestClock.setTime(Date.parse('2026-12-28T12:00:00.000Z'))
      const gain_kg_per_week = { min: 0.1, max: 0.2 }
      const changed = {
        ...TURNING,
        phases: Arr.map(TURNING.phases, (phase) =>
          phase === GAIN ? { ...GAIN, gain_kg_per_week } : phase
        ),
      }
      yield* nutrition.setPlan(TURNING)
      expect(yield* nutrition.setGain(gain_kg_per_week)).toStrictEqual(changed)
      expect(yield* nutrition.plan).toStrictEqual({ plan: changed, saved: true })
      // A plan agreed at the same time is not lost under the one it was read from
      const next = { ...TURNING, agreed: '2026-12-28' }
      yield* Effect.all([nutrition.setGain({ min: 0.2, max: 0.3 }), nutrition.setPlan(next)], {
        concurrency: 'unbounded',
      })
      expect(yield* nutrition.plan).toStrictEqual({ plan: next, saved: true })
    })
  )

  test.effect(
    'without a gain under way no bound is written, nor over a file that does not read',
    () =>
      Effect.gen(function* () {
        const nutrition = yield* Nutrition
        yield* TestClock.setTime(Date.parse('2026-12-19T12:00:00.000Z'))
        yield* nutrition.setPlan(TURNING)
        const bounds = { min: 0.1, max: 0.2 }
        expect(yield* Effect.flip(nutrition.setGain(bounds))).toMatchObject({
          _tag: 'ChangeRefused',
          message: 'Aucune prise de poids n’est en cours. Elle se convient avec le coach.',
        })
        expect(yield* nutrition.plan).toStrictEqual({ plan: TURNING, saved: true })
        yield* put(PLAN_PATH, '{"agreed": ""}')
        expect(yield* Effect.flip(nutrition.setGain(bounds))).toMatchObject({
          _tag: 'NutritionError',
        })
      })
  )

  test.effect('reads no supplements without the file, then the list written', () =>
    Effect.gen(function* () {
      const nutrition = yield* Nutrition
      expect(yield* nutrition.supplements).toStrictEqual({ supplements: [], saved: false })
      const list = {
        supplements: [
          {
            name: 'Magnésium test',
            brand: 'Marque A',
            unit_name: 'gélule',
            intakes: [{ moment: 'dinner' as const, units: 1 }],
            serving_units: 1,
            contents: [{ nutrient: 'magnesium', amount: 100, unit: 'mg' as const }],
            every_days: 1,
            start: '2026-11-01',
          },
        ],
      }
      expect(yield* nutrition.setSupplements(list)).toStrictEqual(list)
      expect(yield* nutrition.supplements).toStrictEqual({ ...list, saved: true })
      yield* put(SUPPLEMENTS_PATH, '{"supplements": [{"name": ""}]}')
      const broken = yield* Effect.flip(nutrition.supplements)
      expect(broken.message).toMatch(/^nutrition\/supplements\.json : /u)
    })
  )
})

layer(TestLayer)('the sessions of some days', (test) => {
  test.effect('are the sport from the first to the last, the time moving when it is known', () =>
    Effect.gen(function* () {
      yield* rows(sql`INSERT INTO activities
        (id, day, start_time, start_local, sport, elapsed_s, moving_s, distance_m, hr_z4_s, hr_z5_s,
          calories)
        VALUES
        (1, '2026-11-30', '2026-11-30T09:00:00.000Z', '2026-11-30T10:00:00', 'running',
          3600, 3600, 12000, 0, 0, 700),
        (2, '2026-12-01', '2026-12-01T09:00:00.000Z', '2026-12-01T10:00:00', 'trail_running',
          3600, 3000, 9000, 900, 300, 640),
        (3, '2026-12-02', '2026-12-02T18:00:00.000Z', '2026-12-02T19:00:00', 'strength_training',
          2700, 0, NULL, NULL, NULL, 0),
        (4, '2026-12-02', '2026-12-02T21:00:00.000Z', '2026-12-02T22:00:00', 'breathwork',
          600, 600, NULL, NULL, NULL, 8),
        (5, '2026-12-03', '2026-12-03T18:00:00.000Z', '2026-12-03T19:00:00', 'running',
          2700, 2700, 8000, 0, 0, 500)`)
      const trail = {
        day: '2026-12-01',
        sport: 'trail_running',
        minutes: 50,
        km: 9,
        z45_minutes: 20,
        calories: 640,
      }
      const lifted = { minutes: 45, km: null, z45_minutes: 0, calories: null }
      expect(yield* sessionsBetween('2026-12-01', '2026-12-02')).toStrictEqual([
        trail,
        { day: '2026-12-02', sport: 'strength_training', ...lifted },
      ])
      expect(yield* sessionsOn('2026-12-01')).toStrictEqual({ done: [trail], planned: [] })
    })
  )
})
