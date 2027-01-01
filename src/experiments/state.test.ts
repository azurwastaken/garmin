import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { addDays } from '../days.ts'
import { daysIn } from '../goals/adherence.ts'
import type { Goal } from '../goals/goal.ts'
import { knownOn, methodOf, PIANO, pianoGoal, PLAY, playing } from '../goals/testing.ts'
import { dailyWeighIns } from '../nutrition/trend.ts'

import type { Experiment } from './experiment.ts'
import type { NightRow, Reads } from './reading.ts'
import { stateOf } from './state.ts'
import { readsOn, rowsOf, trialOf } from './testing.ts'

// Where a trial is and what its days come to: fourteen from Monday the 16th of November 2026, by the
// sleep score, 70 and 74 in turn on the 28 nights before, then 76 and 80

const NIGHTS = [
  ...rowsOf('2026-10-20', '2026-11-16', 'sleep_score', [70, 74]),
  ...rowsOf('2026-11-17', '2026-11-30', 'sleep_score', [76, 80]),
]

// As of a day once its night is there, or before when upTo is the eve
const stateOn = (
  today: string,
  one: Experiment = trialOf(),
  { daily = NIGHTS, upTo = today, ...extra }: Partial<Reads> & { readonly upTo?: string } = {}
) => stateOf(one, readsOn(today, { daily: Arr.filter(daily, ({ day }) => day <= upTo), ...extra }))

const without = (rows: ReadonlyArray<NightRow>, ...days: ReadonlyArray<string>) =>
  Arr.filter(rows, ({ day }) => !Arr.contains(days, day))

const running = (day: number, during: number, missing: number | null, before = 28) => ({
  kind: 'running',
  day,
  measured: { before, during },
  missing,
})
const NO_ILLNESS = { before: 0, during: 0 }
const BETTER = {
  kind: 'compared',
  measured: { before: 28, during: 14 },
  ill: NO_ILLNESS,
  unit: 'points',
  before: 72,
  during: 78,
  gap: 6,
  says: 'keep',
  asked: null,
}

describe('a trial', () => {
  test('is to come, under way from its first day, then over the day after its last', () => {
    expect(stateOn('2026-11-15')).toStrictEqual({ kind: 'planned' })
    expect(stateOn('2026-11-16')).toStrictEqual(running(1, 0, 10))
    expect(stateOn('2026-11-21')).toStrictEqual(running(6, 5, 5))
    expect(stateOn('2026-11-27')).toStrictEqual(running(12, 11, 0))
    expect(stateOn('2026-11-29')).toStrictEqual(running(14, 13, 0))
    expect(stateOn('2026-11-30')).toStrictEqual({ kind: 'over', result: BETTER })
  })

  test('reads nothing of a day that is not over', () => {
    const steps = trialOf({ measure: { metric: 'steps' } })
    const daily = rowsOf('2026-10-19', '2026-11-21', 'steps', [8000])
    expect(stateOn('2026-11-21', steps, { daily })).toStrictEqual(running(6, 5, 2))
  })

  test('is the same across a change of the clocks, a new year and a 29th of February', () => {
    const begun = (from: string) => {
      const nights = [
        ...rowsOf(addDays(from, -27), from, 'sleep_score', [70, 74]),
        ...rowsOf(addDays(from, 1), addDays(from, 14), 'sleep_score', [76, 80]),
      ]
      return stateOf(trialOf({ from }), readsOn(addDays(from, 14), { daily: nights }))
    }
    const firsts = ['2026-10-19', '2027-03-22', '2026-12-25', '2028-02-20']
    const same = { kind: 'over', result: BETTER }
    expect(Arr.map(firsts, begun)).toStrictEqual(Arr.map(firsts, () => same))
  })
})

describe('what its days still have to give', () => {
  test('is null once they no longer can, or when too few came before it', () => {
    const three = Arr.filter(NIGHTS, ({ day }) => day <= '2026-11-19')
    expect(stateOn('2026-11-20', trialOf(), { daily: three })).toStrictEqual(running(5, 3, 7))
    expect(stateOn('2026-11-26', trialOf(), { daily: three })).toStrictEqual(running(11, 3, null))
    const young = Arr.filter(NIGHTS, ({ day }) => day > '2026-11-07')
    expect(stateOn('2026-11-21', trialOf(), { daily: young })).toStrictEqual(running(6, 5, null, 9))
  })

  test('counts on the night that has just ended until the watch gives it', () => {
    const ten = trialOf({ days: 10 })
    const missing = (today: string, one: Experiment, extra: Parameters<typeof stateOn>[2] = {}) => {
      // Before the watch syncs that morning, then after
      return Arr.map([addDays(today, -1), today], (upTo) => {
        const state = stateOn(today, one, { ...extra, upTo })
        return state.kind === 'running' ? state.missing : state.kind
      })
    }
    expect(missing('2026-11-17', ten)).toStrictEqual([10, 9])
    expect(missing('2026-11-20', ten)).toStrictEqual([7, 6])
    expect(missing('2026-11-25', ten)).toStrictEqual([2, 1])
    // Four nights lost of fourteen, as many as it can lose, then a fifth
    const four = without(NIGHTS, '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20')
    expect(missing('2026-11-23', trialOf(), { daily: four })).toStrictEqual([8, 7])
    expect(missing('2026-11-29', trialOf(), { daily: four })).toStrictEqual([2, 1])
    const five = without(four, '2026-11-23')
    expect(missing('2026-11-23', trialOf(), { daily: five })).toStrictEqual([8, 8])
    expect(missing('2026-11-24', trialOf(), { daily: five })).toStrictEqual([null, null])
    // The night after an ill day is not awaited
    const ill = new Set(['2026-11-16'])
    expect(missing('2026-11-17', ten, { ill })).toStrictEqual([null, null])
    // Ten nights before it, the last of them ended on its first morning
    const last = { daily: Arr.filter(NIGHTS, ({ day }) => day > '2026-11-06') }
    expect(missing('2026-11-16', trialOf(), last)).toStrictEqual([10, 10])
    const lost = { daily: without(last.daily, '2026-11-16') }
    expect(missing('2026-11-16', trialOf(), lost)).toStrictEqual([10, 10])
    expect(missing('2026-11-17', trialOf(), lost)).toStrictEqual([null, null])
    const short = { daily: without(last.daily, '2026-11-07') }
    expect(missing('2026-11-16', trialOf(), short)).toStrictEqual([null, null])
    // Nine nights cannot give ten, not even with the one before them (a file may hold such a trial)
    expect(missing('2026-11-16', trialOf({ days: 9 }))).toStrictEqual([null, null])
  })

  test('is null once its goal is closed too soon, 0 to the end with its days given', () => {
    const played = Arr.map(daysIn({ from: '2026-10-19', to: '2026-11-29' }), (day) => ({
      action: PLAY,
      day,
    }))
    const missing = (today: string, state: Goal['state']) => {
      const goal = pianoGoal({ ticks: Arr.filter(played, ({ day }) => day <= today), state })
      const one = trialOf({ measure: { metric: 'goal_adherence', goal: PIANO } })
      const said = stateOf(one, readsOn(today, { goals: [{ goal, known: knownOn(today) }] }))
      return said.kind === 'running' ? said.missing : said.kind
    }
    const closed = (on: string) => ({ kind: 'dropped' as const, on })
    const on = (days: ReadonlyArray<string>, state: Goal['state']) =>
      Arr.map(days, (day) => missing(`2026-11-${day}`, state))
    expect(on(['16', '20', '21', '23', '29'], { kind: 'open' })).toStrictEqual([7, 3, 2, 0, 0])
    expect(on(['20', '21', '25', '29'], closed('2026-11-20'))).toStrictEqual([
      null,
      null,
      null,
      null,
    ])
    expect(on(['22', '23', '25', '29'], closed('2026-11-22'))).toStrictEqual([1, 0, 0, 0])
    // Before its first day
    expect(on(['16', '29'], closed('2026-11-13'))).toStrictEqual([null, null])
  })
})

describe('what its days come to', () => {
  const outcome = (one: Partial<Experiment>, extra: Partial<Reads> = {}) => {
    const state = stateOn('2026-12-20', trialOf(one), extra)
    return state.kind === 'over' || state.kind === 'decided' ? state.result : null
  }
  // One value on every night before, another on every one of its own
  const scores = (was: number, is: number) => ({
    daily: [
      ...rowsOf('2026-10-20', '2026-11-16', 'sleep_score', [was]),
      ...rowsOf('2026-11-17', '2026-11-30', 'sleep_score', [is]),
    ],
  })

  test('is told apart by its threshold, once rounded as it is shown', () => {
    const says = (was: number, is: number) => {
      const said = outcome({}, scores(was, is))
      return said?.kind === 'compared' ? [said.gap, said.says] : null
    }
    expect(says(72, 75)).toStrictEqual([3, 'keep'])
    expect(says(72, 74.9)).toStrictEqual([2.9, 'inconclusive'])
    expect(says(72.4, 74.5)).toStrictEqual([2.1, 'inconclusive'])
    expect(says(72.04, 75.01)).toStrictEqual([3, 'keep'])
    // Shown 72,1 and 75, 2,9 apart, whatever the 2,98 between the averages
    expect(says(72.06, 75.04)).toStrictEqual([2.9, 'inconclusive'])
    expect(says(72, 72)).toStrictEqual([0, 'inconclusive'])
    expect(says(72, 69)).toStrictEqual([-3, 'drop'])
  })

  test('is better the way of its measure, and no way for a weight', () => {
    const beats = (was: number, is: number) => ({
      daily: [
        ...rowsOf('2026-10-20', '2026-11-16', 'resting_hr', [was]),
        ...rowsOf('2026-11-17', '2026-11-30', 'resting_hr', [is]),
      ],
    })
    const resting = { measure: { metric: 'resting_hr' as const } }
    expect(outcome(resting, beats(52, 49.5))).toMatchObject({ gap: -2.5, says: 'keep' })
    expect(outcome(resting, beats(52, 54))).toMatchObject({ gap: 2, says: 'drop' })
    // Twenty grams less a day, then sixty; the other way round
    const weighed = (before: number, during: number) => ({
      weighIns: dailyWeighIns(
        Arr.map(daysIn({ from: '2026-10-19', to: '2026-11-29' }), (day, index) => ({
          time: `${day}T06:00:00.000Z`,
          day,
          weight_kg: 72 - (index < 28 ? before * index : before * 28 + during * (index - 28)),
          body_fat_pct: null,
          muscle_mass_kg: null,
          source: null,
        }))
      ),
    })
    const weight = { measure: { metric: 'weight_slope' as const } }
    const slopes = { unit: 'kg_a_week', before: -0.14, during: -0.42, gap: -0.28 }
    expect(outcome(weight, weighed(0.02, 0.06))).toMatchObject({ ...slopes, says: 'inconclusive' })
    expect(outcome(weight, weighed(0.06, 0.02))).toMatchObject({ gap: 0.28, says: 'inconclusive' })
  })

  test('says what its goal asked, beside before it', () => {
    const method = methodOf([playing({ from: '2026-11-16', per_week: 4 })], {
      former: [{ ...playing(), until: '2026-11-15' }],
    })
    const goals = [{ goal: pianoGoal({ method }), known: knownOn('2026-11-30') }]
    const measure = { metric: 'goal_adherence', goal: PIANO } as const
    expect(outcome({ measure }, { goals })).toMatchObject({ kind: 'compared', asked: 'less' })
  })

  test('is nothing under the least measures of either side', () => {
    const six = Arr.filter(NIGHTS, ({ day }) => day <= '2026-11-22')
    const few = { kind: 'too_few', measured: { before: 28, during: 6 }, ill: NO_ILLNESS }
    expect(outcome({}, { daily: six })).toStrictEqual(few)
    const nine = Arr.filter(NIGHTS, ({ day }) => day > '2026-11-07')
    const short = { kind: 'too_few', measured: { before: 9, during: 14 }, ill: NO_ILLNESS }
    expect(outcome({}, { daily: nine })).toStrictEqual(short)
    const ten = Arr.filter(NIGHTS, ({ day }) => day > '2026-11-06' && day <= '2026-11-26')
    expect(outcome({}, { daily: ten })).toMatchObject({ measured: { before: 10, during: 10 } })
    expect(outcome({}, { daily: ten })).toMatchObject({ kind: 'compared' })
  })

  test('leaves the days of an illness out, and counts them', () => {
    const ill = (from: string, to: string) => new Set(daysIn({ from, to }))
    const both = { measured: { before: 26, during: 12 }, ill: { before: 2, during: 2 } }
    expect(outcome({}, { ill: ill('2026-11-14', '2026-11-17') })).toMatchObject(both)
    expect(outcome({}, { ill: ill('2026-11-25', '2026-12-20') })).toStrictEqual({
      kind: 'too_few',
      measured: { before: 28, during: 9 },
      ill: { before: 0, during: 5 },
    })
  })
})

describe('a decision', () => {
  const dropped = (on: string) => trialOf({ decision: { to: 'dropped', on, note: 'Trop dur.' } })

  test('taken on the way ends its days the day before', () => {
    expect(stateOn('2026-11-21', dropped('2026-11-21'))).toStrictEqual({
      kind: 'decided',
      to: 'dropped',
      on: '2026-11-21',
      note: 'Trop dur.',
      result: { kind: 'too_few', measured: { before: 28, during: 5 }, ill: NO_ILLNESS },
    })
    expect(stateOn('2026-12-20', dropped('2026-11-26'))).toMatchObject({
      result: { kind: 'compared', measured: { before: 28, during: 10 } },
    })
  })

  test('stays when a day is put right after it, and the figures follow the days', () => {
    const kept = trialOf({ decision: { to: 'kept', on: '2026-11-30', note: null } })
    const decision = { kind: 'decided', to: 'kept', on: '2026-11-30', note: null }
    expect(stateOn('2026-12-20', kept)).toStrictEqual({ ...decision, result: BETTER })
    const daily = Arr.map(NIGHTS, (row) =>
      row.day > '2026-11-16' ? { ...row, sleep_score: 60 } : row
    )
    expect(stateOn('2026-12-20', kept, { daily })).toMatchObject({
      ...decision,
      result: { during: 60, gap: -12, says: 'drop' },
    })
  })
})
