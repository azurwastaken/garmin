import { Array as Arr, Number as Num } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { daysIn } from '../goals/adherence.ts'
import type { Known } from '../goals/adherence.ts'
import type { Facts } from '../goals/facts.ts'
import type { Action, Goal } from '../goals/goal.ts'
import {
  DOSE,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from '../goals/testing.ts'
import { dailyWeighIns } from '../nutrition/trend.ts'

import type { Metric } from './experiment.ts'
import { askedOf, GAUGES, readingOf } from './reading.ts'
import type { NightRow, Reading, Reads } from './reading.ts'
import { readsOn, rowsOf } from './testing.ts'

// What the days of a trial say, fourteen from Monday the 16th of November 2026 and the 28 before them,
// read once all is over

const TODAY = '2026-12-20'
const PERIODS = {
  before: { from: '2026-10-19', to: '2026-11-15' },
  during: { from: '2026-11-16', to: '2026-11-29' },
}

// The days measured on each side, and its figures rounded as they are shown
const shown = ({ unit, sides: { before, during } }: Reading) => ({
  unit,
  days: [before.measured, during.measured],
  values: Arr.map([before.value, during.value], (value) =>
    value === null ? null : Num.round(value, GAUGES[unit].digits)
  ),
})

type Body = Exclude<Metric, 'goal_adherence' | 'goal_volume'>
const bodySays = (metric: Body, reads: Partial<Reads>) =>
  shown(readingOf({ metric }, PERIODS, readsOn(TODAY, reads)))

const without = (rows: ReadonlyArray<NightRow>, day: string) =>
  Arr.filter(rows, (row) => row.day !== day)

describe('a night', () => {
  // Ten out of a hundred on the night before each period and on the one after the last
  const scores = [
    ...rowsOf('2026-10-19', '2026-10-19', 'sleep_score', [10]),
    ...rowsOf('2026-10-20', '2026-11-16', 'sleep_score', [70, 74]),
    ...rowsOf('2026-11-17', '2026-11-30', 'sleep_score', [76, 80]),
    ...rowsOf('2026-12-01', '2026-12-01', 'sleep_score', [10]),
  ]

  test('is of the day before it, for each measure of the night', () => {
    expect(bodySays('sleep_score', { daily: scores })).toStrictEqual({
      unit: 'points',
      days: [28, 14],
      values: [72, 78],
    })
    const nights = (key: 'hrv' | 'resting_hr' | 'sleep_s', was: number, is: number) => [
      ...rowsOf('2026-10-20', '2026-11-16', key, [was]),
      ...rowsOf('2026-11-17', '2026-11-30', key, [is]),
    ]
    const values = (metric: Body, daily: ReadonlyArray<NightRow>) =>
      bodySays(metric, { daily }).values
    expect(values('sleep_h', nights('sleep_s', 25_200, 26_700))).toStrictEqual([420, 445])
    expect(values('hrv', nights('hrv', 52, 57))).toStrictEqual([52, 57])
    expect(values('resting_hr', nights('resting_hr', 52, 49.5))).toStrictEqual([52, 49.5])
  })

  test('counts at each end of both periods, and the one past it does not', () => {
    const days = (day: string) => bodySays('sleep_score', { daily: without(scores, day) }).days
    expect(days('2026-10-19')).toStrictEqual([28, 14])
    expect(days('2026-10-20')).toStrictEqual([27, 14])
    expect(days('2026-11-16')).toStrictEqual([27, 14])
    expect(days('2026-11-17')).toStrictEqual([28, 13])
    expect(days('2026-11-30')).toStrictEqual([28, 13])
    expect(days('2026-12-01')).toStrictEqual([28, 14])
  })

  test('not measured is one less, and an ill day goes with the night after it', () => {
    const gaps = [
      ...rowsOf('2026-10-20', '2026-11-16', 'sleep_score', [70, null]),
      ...rowsOf('2026-11-17', '2026-11-30', 'sleep_score', [80, 80, null]),
    ]
    expect(bodySays('sleep_score', { daily: gaps })).toMatchObject({
      days: [14, 10],
      values: [70, 80],
    })
    // The nights of the 15th and the 16th alone are bad ones
    const bad = Arr.map(scores, (row) =>
      row.day === '2026-11-16' || row.day === '2026-11-17' ? { ...row, sleep_score: 0 } : row
    )
    const ill = new Set(['2026-11-15', '2026-11-16'])
    expect(bodySays('sleep_score', { daily: bad, ill })).toMatchObject({
      days: [27, 13],
      values: [71.9, 78.2],
    })
  })
})

describe('a day', () => {
  test('has its own steps, and none at all is a watch not worn', () => {
    const steps = [
      ...rowsOf('2026-10-18', '2026-11-15', 'steps', [8400, 8000]),
      ...rowsOf('2026-11-16', '2026-11-30', 'steps', [9000, 0]),
    ]
    expect(bodySays('steps', { daily: steps })).toStrictEqual({
      unit: 'steps',
      days: [28, 7],
      values: [8200, 9000],
    })
    const days = (day: string) => bodySays('steps', { daily: without(steps, day) }).days
    expect(days('2026-10-18')).toStrictEqual([28, 7])
    expect(days('2026-10-19')).toStrictEqual([27, 7])
    expect(days('2026-11-15')).toStrictEqual([27, 7])
    expect(days('2026-11-16')).toStrictEqual([28, 6])
    expect(days('2026-11-28')).toStrictEqual([28, 6])
    expect(days('2026-11-30')).toStrictEqual([28, 7])
  })

  type WeighIn = readonly [day: string, hour: string, kilos: number]
  // Twenty grams less a day, then sixty
  const weighed: ReadonlyArray<WeighIn> = Arr.map(
    daysIn({ from: '2026-10-18', to: '2026-11-30' }),
    (day, index) => [day, '06', 72 - (index < 29 ? 0.02 * index : 0.58 + 0.06 * (index - 29))]
  )
  const slopes = (rows: ReadonlyArray<WeighIn>, ill: ReadonlySet<string> = new Set()) =>
    bodySays('weight_slope', {
      ill,
      weighIns: dailyWeighIns(
        Arr.map(rows, ([day, hour, weight_kg]) => ({
          time: `${day}T${hour}:00:00.000Z`,
          day,
          weight_kg,
          body_fat_pct: null,
          muscle_mass_kg: null,
          source: null,
        }))
      ),
    })

  test('has its first weigh-in, and a period its slope, which an odd one does not tilt', () => {
    const says = { unit: 'kg_a_week', days: [28, 14], values: [-0.14, -0.42] }
    expect(slopes(weighed)).toStrictEqual(says)
    expect(slopes([...weighed, ['2026-11-29', '20', 80]])).toStrictEqual(says)
    const odd = Arr.map(weighed, ([day, hour, kilos]): WeighIn => [
      day,
      hour,
      day === '2026-11-29' ? kilos + 1.5 : kilos,
    ])
    expect(slopes(odd)).toStrictEqual(says)
    const ill = new Set(['2026-11-15', '2026-11-16'])
    expect(slopes(weighed, ill)).toStrictEqual({ ...says, days: [27, 13] })
    // Each end of both periods, and the days past them
    const days = (gone: string) => slopes(Arr.filter(weighed, ([day]) => day !== gone)).days
    expect(Arr.map(['2026-10-18', '2026-11-30'], days)).toStrictEqual([
      [28, 14],
      [28, 14],
    ])
    expect(Arr.map(['2026-10-19', '2026-11-15'], days)).toStrictEqual([
      [27, 14],
      [27, 14],
    ])
    expect(Arr.map(['2026-11-16', '2026-11-29'], days)).toStrictEqual([
      [28, 13],
      [28, 13],
    ])
  })
})

// Regularity in percent, then the volume a week, over the same days
const goalSays = (goal: Partial<Goal>, extra: Partial<Known> = {}, periods = PERIODS) => {
  const known = knownOn(TODAY, extra)
  const reads = readsOn(TODAY, { goals: [{ goal: pianoGoal(goal), known }] })
  const kept = shown(readingOf({ metric: 'goal_adherence', goal: PIANO }, periods, reads))
  const given = shown(readingOf({ metric: 'goal_volume', goal: PIANO }, periods, reads))
  expect(given.days).toStrictEqual(kept.days)
  return { days: kept.days, kept: kept.values, unit: given.unit, given: given.values }
}
const minutes = (
  days: ReadonlyArray<number>,
  kept: ReadonlyArray<number>,
  given: ReadonlyArray<number>
) => ({ days, kept, unit: 'minutes_a_week', given })
const times = (
  days: ReadonlyArray<number>,
  kept: ReadonlyArray<number>,
  given: ReadonlyArray<number>
) => ({ days, kept, unit: 'times_a_week', given })

// cspell:disable -- the days, a letter each
const THREE_A_WEEK = 'k.k.k.. k.k.k.. k.k.k.. k.k.k..'
const FOUR_A_WEEK = 'kk.kk.. kk.kk..'
// Its first day undone
const LATE_START = '.kk.k.. kk.kk..'
// cspell:enable
const TICKS = ticksFrom('2026-10-19', `${THREE_A_WEEK} ${FOUR_A_WEEK}`)

describe('a goal', () => {
  test('is its times done of those asked, and what it was given a week', () => {
    expect(goalSays({ ticks: TICKS })).toStrictEqual(minutes([28, 14], [60, 80], [135, 180]))
    const pages = methodOf([playing({ dose: null })])
    expect(goalSays({ ticks: TICKS, method: pages })).toStrictEqual(
      times([28, 14], [60, 80], [3, 4])
    )
  })

  test('is given times on both sides once one of either had no length', () => {
    const method = methodOf([playing({ from: '2026-11-16' })], {
      former: [{ ...playing({ dose: null }), until: '2026-11-15' }],
    })
    expect(goalSays({ ticks: TICKS, method })).toStrictEqual(times([28, 14], [60, 80], [3, 4]))
  })

  test('leaves out the days of an illness whatever was done then, and none of a trip', () => {
    const resting = new Set(['2026-11-02', '2026-11-03', '2026-11-20', '2026-11-21'])
    expect(goalSays({ ticks: TICKS }, { resting })).toStrictEqual(
      minutes([26, 12], [58, 78], [133, 184])
    )
    const away = new Map(
      Arr.map(daysIn({ from: '2026-11-16', to: '2026-11-22' }), (day) => [day, 'travel'] as const)
    )
    expect(goalSays({ ticks: TICKS }, { away })).toStrictEqual(
      minutes([28, 14], [60, 80], [135, 180])
    )
  })

  test('is read by the method and the form of each day', () => {
    const begun = methodOf([playing({ from: '2026-11-04' })], { from: '2026-11-04' })
    expect(goalSays({ ticks: TICKS, method: begun })).toStrictEqual(
      minutes([12, 14], [56, 80], [131, 180])
    )
    const fewer = methodOf([playing({ from: '2026-11-16', per_week: 4 })], {
      former: [{ ...playing(), until: '2026-11-15' }],
    })
    expect(goalSays({ ticks: TICKS, method: fewer })).toStrictEqual(
      minutes([28, 14], [60, 100], [135, 180])
    )
    const next = instantOf(Date.parse('2026-11-02T08:00:00.000Z'))
    const another = {
      past: [{ ...methodOf(), until: '2026-11-01', ended: 'replaced' as const }],
      method: methodOf([playing({ id: next, from: '2026-11-02' })], { from: '2026-11-02' }),
      ticks: Arr.map(TICKS, (tick) => (tick.day < '2026-11-02' ? tick : { ...tick, action: next })),
    }
    expect(goalSays(another)).toStrictEqual(minutes([28, 14], [60, 80], [135, 180]))
  })

  test('counts each of its actions', () => {
    const method = methodOf([
      playing(),
      playing({ id: SING, text: 'Chanter', per_week: 2, dose: null }),
    ])
    // Once a week, then twice
    const sung = Arr.map(
      ['2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-19'],
      (day) => ({ action: SING, day })
    )
    const twice = Arr.map(['2026-11-23', '2026-11-26'], (day) => ({ action: SING, day }))
    expect(goalSays({ method, ticks: [...TICKS, ...sung, ...twice] })).toStrictEqual(
      times([28, 14], [57, 86], [4, 6])
    )
  })

  test('stops on the day it is closed, and begins again on the one it is opened', () => {
    const closed = { ticks: TICKS, state: { kind: 'dropped' as const, on: '2026-11-20' } }
    expect(goalSays(closed)).toStrictEqual(minutes([28, 5], [60, 100], [135, 252]))
    const reopened = {
      past: [{ ...methodOf(), until: '2026-11-08', ended: 'closed' as const }],
      method: methodOf([playing({ from: '2026-11-20' })], { from: '2026-11-20' }),
      ticks: TICKS,
    }
    expect(goalSays(reopened)).toStrictEqual(minutes([21, 10], [60, 71], [135, 158]))
    // Opened again, its first day asks nothing when it goes by undone
    const undone = Arr.filter(TICKS, ({ day }) => day !== '2026-11-20')
    expect(goalSays({ ...reopened, ticks: undone }).days).toStrictEqual([21, 9])
  })

  test('gone from its file measures nothing', () => {
    const measure = { metric: 'goal_volume', goal: PLAY } as const
    expect(shown(readingOf(measure, PERIODS, readsOn(TODAY)))).toStrictEqual({
      unit: 'percent',
      days: [0, 0],
      values: [null, null],
    })
  })
})

describe('the day something of a goal is changed', () => {
  const from = '2026-11-16'
  const until = '2026-11-15'
  const ticks = ticksFrom('2026-10-19', `${THREE_A_WEEK} ${LATE_START}`)
  const same = minutes([28, 14], [60, 70], [135, 158])

  test('is a day as the others, gone by undone', () => {
    expect(goalSays({ ticks })).toStrictEqual(same)
    const cue = methodOf([playing({ from, cue: 'après le déjeuner' })], {
      former: [{ ...playing(), until }],
    })
    expect(goalSays({ ticks, method: cue })).toStrictEqual(same)
    const past = [{ ...methodOf(), until, ended: 'replaced' as const }]
    const next = methodOf([playing({ from })], { from, name: 'Une gamme' })
    expect(goalSays({ ticks, past, method: next })).toStrictEqual(same)
    const week = { ...PERIODS, during: { from, to: '2026-11-22' } }
    expect(goalSays({ ticks, method: cue }, {}, week).days).toStrictEqual([28, 7])
  })

  test('asks nothing when it is the first one of the goal', () => {
    const begun = methodOf([playing({ from })], { from })
    const late = ticksFrom(from, LATE_START)
    expect(goalSays({ ticks: late, method: begun }).days).toStrictEqual([0, 13])
  })

  test('counts what was done by hand of the method it ends', () => {
    const past = [{ ...methodOf(), until, ended: 'replaced' as const }]
    const next = methodOf([playing({ id: SING, from })], { from })
    // Played in the morning, then a new method, not begun that day
    const before = Arr.filter(TICKS, ({ day }) => day <= from)
    const both = [...before, ...ticksFrom(from, LATE_START, SING)]
    expect(goalSays({ past, method: next, ticks: both })).toStrictEqual(
      minutes([28, 14], [60, 70], [135, 180])
    )
  })
})

// Whether it asked less in the trial than before it, or more
const asked = (goal: Partial<Goal>, extra: Partial<Known> = {}, periods = PERIODS) => {
  const known = knownOn(TODAY, extra)
  const reads = readsOn(TODAY, { goals: [{ goal: pianoGoal(goal), known }] })
  return askedOf({ metric: 'goal_adherence', goal: PIANO }, periods, reads)
}

describe('what a goal asked in the trial, beside before it', () => {
  // Another form of the action from a day on
  const since = (from: string, to: Partial<Action>, was: Partial<Action> = {}) =>
    methodOf([playing({ from, ...to })], {
      former: [{ ...playing(was), until: addDays(from, -1) }],
    })

  test.for<[string, Partial<Action>, 'less' | 'more' | null]>([
    ['fewer times a week', { per_week: 4 }, 'less'],
    ['more times', { per_week: 6 }, 'more'],
    ['a shorter length', { dose: { ...DOSE, target: 30 } }, 'less'],
    ['a longer one', { dose: { ...DOSE, target: 60 } }, 'more'],
    ['no length any more', { dose: null }, 'less'],
    ['a shorter short version', { dose: { ...DOSE, short: 5 } }, 'less'],
    ['a longer one of it', { dose: { ...DOSE, short: 20 } }, 'more'],
    ['longer, saved by less', { dose: { target: 60, short: 5, unit: 'min', step: 5 } }, null],
    ['the same, at another moment', { cue: 'après le déjeuner' }, null],
    ['longer, less often, for less in all', { per_week: 3, dose: { ...DOSE, target: 60 } }, 'less'],
    // Neither less nor more in one word: said to nobody, the volume tells
    ['longer, less often', { per_week: 3, dose: { ...DOSE, target: 90 } }, null],
    ['pages for minutes', { dose: { ...DOSE, unit: 'pages', target: 10 } }, null],
  ])('%s', ([, to, says]) => {
    expect(asked({ method: since('2026-11-16', to) })).toBe(says)
  })

  test('is an average day of each side, whatever day it changed', () => {
    const ticked = { dose: null }
    const four = (from: string) =>
      asked({ method: since(from, { ...ticked, per_week: 4 }, ticked) })
    // Five on the first day of the 28 alone, or four on the last of the 14
    expect(four('2026-10-20')).toBe('less')
    expect(four('2026-11-29')).toBe('less')
    expect(four('2026-10-19')).toBeNull()
    expect(four('2026-11-30')).toBeNull()
  })

  test('counts the days its regularity does', () => {
    // Four times a week since the 26th of October, after a week in bed; then a trial of ten days
    const method = since('2026-10-26', { per_week: 4 })
    const resting = new Set(daysIn({ from: '2026-10-19', to: '2026-10-25' }))
    expect(asked({ method })).toBe('less')
    expect(asked({ method }, { resting })).toBeNull()
    const ten = { ...PERIODS, during: { from: '2026-11-16', to: '2026-11-25' } }
    expect(asked({}, {}, ten)).toBeNull()
  })

  test('adds its actions up, a method given up with one of them', () => {
    const sung = playing({ id: SING, text: 'Chanter', per_week: 2, dose: null })
    const past = [
      { ...methodOf([playing(), sung]), until: '2026-11-15', ended: 'replaced' as const },
    ]
    const alone = {
      past,
      method: methodOf([playing({ from: '2026-11-16' })], { from: '2026-11-16' }),
    }
    expect(asked(alone)).toBe('less')
  })

  test('is the same when one of two actions alone is done on the first day of the goal', () => {
    const began = (from: string, extra: Partial<Goal>) => {
      const sung = playing({ id: SING, from, text: 'Chanter', per_week: 2, dose: null })
      return asked({
        ...extra,
        method: methodOf([playing({ from }), sung], { from }),
        ticks: [{ action: SING, day: from }],
      })
    }
    expect(began('2026-11-04', {})).toBeNull()
    // Closed on the 18th, opened again two days later
    const sung = playing({ id: SING, text: 'Chanter', per_week: 2, dose: null })
    const past = [{ ...methodOf([playing(), sung]), until: '2026-11-18', ended: 'closed' as const }]
    expect(began('2026-11-20', { past })).toBeNull()
  })

  test('is said of the regularity alone', () => {
    const goal = pianoGoal({ method: since('2026-11-16', { per_week: 4 }) })
    const reads = readsOn(TODAY, { goals: [{ goal, known: knownOn(TODAY) }] })
    expect(askedOf({ metric: 'goal_volume', goal: PIANO }, PERIODS, reads)).toBeNull()
    expect(askedOf({ metric: 'sleep_score' }, PERIODS, reads)).toBeNull()
    expect(askedOf({ metric: 'goal_adherence', goal: PLAY }, PERIODS, reads)).toBeNull()
  })
})

const factsOf = (
  metric: 'bedtime' | 'sleep_h' | 'steps',
  days: ReadonlyArray<string>,
  value: (day: string) => number
): Facts => new Map([[metric, new Map(Arr.map(days, (day) => [day, value(day)] as const))]])

describe('a goal read from the night', () => {
  const EVE = '2026-11-15'
  const early = playing({ dose: null, check: { metric: 'bedtime', before: '23:00' } })
  // The evenings it was held: three a week, then these
  const held = new Set([
    ...Arr.map(ticksFrom('2026-10-19', THREE_A_WEEK), ({ day }) => day),
    ...Arr.map(['16', '17', '19', '22', '23', '25', '27', '29'], (day) => `2026-11-${day}`),
  ])
  // Kept on the morning the night ends, in minutes from noon: 22:45, or half past midnight
  const nights = (evenings: ReadonlySet<string>) =>
    factsOf('bedtime', daysIn({ from: '2026-10-01', to: '2026-12-01' }), (morning) =>
      evenings.has(addDays(morning, -1)) ? 645 : 750
    )

  test('has the night after each of its days', () => {
    const says = times([28, 14], [60, 80], [3, 4])
    const method = methodOf([early])
    expect(goalSays({ method }, { facts: nights(held) })).toStrictEqual(says)
    // Its cue changed on the first day, the night of that day still to come
    const changed = methodOf([{ ...early, from: '2026-11-16', cue: 'quand l’alarme sonne' }], {
      former: [{ ...early, until: EVE }],
    })
    expect(goalSays({ method: changed }, { facts: nights(held) })).toStrictEqual(says)
  })

  test('has the first evening of the goal as a day one ticks: held it counts, else it asks nothing', () => {
    const daily = { dose: null, per_week: 7 } as const
    // Begun on a day, and each evening of these held; read from the night, then ticked
    const says = (from: string, evenings: ReadonlyArray<string>, extra: Partial<Goal> = {}) => [
      goalSays(
        { ...extra, method: methodOf([playing({ ...early, ...daily, from })], { from }) },
        { facts: nights(new Set(evenings)) }
      ),
      goalSays({
        ...extra,
        method: methodOf([playing({ ...daily, from })], { from }),
        ticks: Arr.map(evenings, (day) => ({ action: PLAY, day })),
      }),
    ]
    const twice = (one: ReturnType<typeof times>) => [one, one]
    const every = daysIn({ from: '2026-11-06', to: '2026-11-29' })
    expect(says('2026-11-06', every)).toStrictEqual(twice(times([10, 14], [100, 100], [7, 7])))
    expect(says('2026-11-06', Arr.drop(every, 1))).toStrictEqual(
      twice(times([9, 14], [100, 100], [7, 7]))
    )
    // Opened again on the first day of the trial
    const closed = methodOf([playing({ ...early, ...daily })])
    const past = [{ ...closed, until: '2026-11-08', ended: 'closed' as const }]
    const [read] = says('2026-11-16', daysIn(PERIODS.during), { past })
    expect(read?.days).toStrictEqual([21, 14])
  })

  test('asks on the evenings that count', () => {
    // Four a week since the 10th of November, the watch worn since the night before
    const method = methodOf([{ ...early, from: '2026-11-10', per_week: 4 }], {
      former: [{ ...early, until: '2026-11-09' }],
    })
    const facts = factsOf('bedtime', daysIn({ from: '2026-11-10', to: '2026-12-01' }), () => 645)
    expect(asked({ method }, { facts })).toBe('less')
  })

  test('asks less of a later evening, or once it is ticked by hand', () => {
    const before = (clock: string) =>
      playing({ dose: null, check: { metric: 'bedtime', before: clock } })
    const since = (was: Action, now: Action) =>
      asked(
        {
          method: methodOf([{ ...now, from: '2026-11-16' }], { former: [{ ...was, until: EVE }] }),
        },
        { facts: nights(held) }
      )
    expect(since(before('23:00'), before('23:30'))).toBe('less')
    expect(since(before('23:30'), before('00:30'))).toBe('less')
    expect(since(before('23:00'), before('22:30'))).toBe('more')
    const ticked = playing({ dose: null })
    expect(since(before('23:00'), ticked)).toBe('less')
    expect(since(ticked, before('23:00'))).toBe('more')
  })

  test('is held whole when each evening of the trial was, and none before', () => {
    const facts = nights(new Set(daysIn(PERIODS.during)))
    const daily = playing({ ...early, per_week: 7 })
    expect(goalSays({ method: methodOf([daily]) }, { facts })).toStrictEqual(
      times([28, 14], [0, 100], [0, 7])
    )
  })

  test('leaves out the night after an ill day', () => {
    // Held on the evening of the 17th, not on the 18th's
    const resting = new Set(['2026-11-18'])
    expect(goalSays({ method: methodOf([early]) }, { facts: nights(held), resting })).toStrictEqual(
      times([28, 13], [60, 89], [3, 4.3])
    )
  })

  test('reads its length alike', () => {
    const long = playing({ dose: null, check: { metric: 'sleep_h', at_least: 7 } })
    const facts = factsOf('sleep_h', daysIn({ from: '2026-10-20', to: '2026-11-30' }), (morning) =>
      held.has(addDays(morning, -1)) ? 7.5 : 6
    )
    expect(goalSays({ method: methodOf([long]) }, { facts })).toStrictEqual(
      times([28, 14], [60, 80], [3, 4])
    )
  })

  test('asks the same of a length a binary number does not hold', () => {
    const long = playing({ dose: null, check: { metric: 'sleep_h', at_least: 7.3 } })
    const facts = factsOf('sleep_h', daysIn({ from: '2026-10-20', to: '2026-11-30' }), () => 7.5)
    expect(asked({ method: methodOf([long]) }, { facts })).toBeNull()
  })
})

describe('a goal read from the watch', () => {
  const walk = playing({ dose: null, per_week: 7, check: { metric: 'steps', at_least: 8000 } })
  const worn = daysIn({ from: '2026-10-19', to: '2026-11-29' })

  test('says nothing of a day the watch was not worn', () => {
    const days = Arr.filter(worn, (_, index) => (index < 7 || index >= 14) && index < 37)
    const even = new Set(Arr.filter(worn, (_, index) => index % 2 === 0))
    const facts = factsOf('steps', days, (day) => (even.has(day) ? 9000 : 5000))
    expect(goalSays({ method: methodOf([walk]) }, { facts })).toStrictEqual(
      times([21, 9], [52, 56], [3.7, 3.9])
    )
  })

  // Played by hand three times a week, and walked six days of seven from the watch: nothing changes
  const both = methodOf([playing({ dose: null, per_week: 3 }), { ...walk, id: SING, per_week: 6 }])
  // cspell:disable-next-line
  const played = ticksFrom('2026-10-19', Arr.join(Arr.replicate('k.k.k..', 6), ' '))
  const off = (from: string, to: string) => {
    const days = Arr.filter(worn, (day) => day < from || day > to)
    const rests = new Set(Arr.filter(worn, (_, index) => index % 7 === 6))
    const facts = factsOf('steps', days, (day) => (rests.has(day) ? 5000 : 9000))
    return goalSays({ method: both, ticks: played }, { facts })
  }

  test('asks less of fewer steps', () => {
    const fewer = { metric: 'steps', at_least: 6000 } as const
    const method = methodOf([{ ...walk, from: '2026-11-16', check: fewer }], {
      former: [{ ...walk, until: '2026-11-15' }],
    })
    expect(asked({ method }, { facts: factsOf('steps', worn, () => 7000) })).toBe('less')
  })

  test('beside one ticked by hand, says nothing of that day for either', () => {
    expect(off('2027-01-01', '2027-01-01')).toStrictEqual(times([28, 14], [100, 100], [9, 9]))
    expect(off('2026-11-16', '2026-11-18')).toStrictEqual(times([28, 11], [100, 100], [9, 8.3]))
    expect(off('2026-10-19', '2026-10-25')).toStrictEqual(times([21, 14], [100, 100], [9, 9]))
    expect(off('2026-11-20', '2026-11-29').days).toStrictEqual([28, 4])
  })

  test('counts in times the times done, never one too short', () => {
    const method = methodOf([playing({ per_week: 3 }), { ...walk, id: SING, per_week: 6 }])
    const facts = factsOf('steps', worn, () => 9000)
    const says = (ticks: Goal['ticks']) => goalSays({ method, ticks }, { facts })
    // Five minutes of it on a Tuesday, under its short version
    const tried = { action: PLAY, day: '2026-11-17', amount: 5 }
    expect(says(played)).toStrictEqual(times([28, 14], [100, 100], [10, 10]))
    expect(says([...played, tried])).toStrictEqual(says(played))
  })
})
