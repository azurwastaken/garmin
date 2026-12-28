import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Known } from './adherence.ts'
import type { Dose, Goal } from './goal.ts'
import { askedOver, minutesOf, timesOf } from './practice.ts'
import { DOSE, knownOn, methodOf, pianoGoal, PLAY, playing, SING, ticksFrom } from './testing.ts'

// The times a goal was practised, on made-up days up to Thursday the 24th of December 2026

const TODAY = '2026-12-24'
const times = (goal: Partial<Goal>, known: Partial<Known> = {}) =>
  timesOf({ goal: pianoGoal(goal), known: knownOn(TODAY, known) })

describe('the times of a goal', () => {
  test('are its days done, a tick alone the whole of its dose, and those begun too short', () => {
    const ticks = [
      ...ticksFrom('2026-12-21', 'ks.'),
      { action: PLAY, day: '2026-12-23', amount: 5 },
    ]
    expect(times({ ticks })).toStrictEqual([
      { day: '2026-12-21', done: true, minutes: 45 },
      { day: '2026-12-22', done: true, minutes: 10 },
      { day: '2026-12-23', done: false, minutes: 5 },
    ])
    expect(times({})).toStrictEqual([])
    expect(times({ method: null })).toStrictEqual([])
  })

  test('go through every form and every method it had, the oldest first', () => {
    // Twenty minutes to the 6th of December, an hour from the 7th; then another method from the 21st
    const short = { ...DOSE, target: 20 }
    const past = [
      {
        ...methodOf([playing({ from: '2026-12-07', dose: { ...DOSE, target: 60 } })], {
          former: [{ ...playing({ dose: short }), until: '2026-12-06' }],
        }),
        until: '2026-12-20',
        ended: 'replaced' as const,
      },
    ]
    const method = methodOf([playing({ id: SING, from: '2026-12-21' })], { from: '2026-12-21' })
    const ticks = [
      ...ticksFrom('2026-12-22', 'k', SING),
      // Noted in the morning of the day the other took over
      ...ticksFrom('2026-12-21', 'k'),
      ...ticksFrom('2026-12-06', 'kk'),
    ]
    expect(
      Arr.map(times({ past, method, ticks }), ({ day, minutes }) => [day, minutes])
    ).toStrictEqual([
      ['2026-12-06', 20],
      ['2026-12-07', 60],
      ['2026-12-21', 60],
      ['2026-12-22', 45],
    ])
  })

  test('count a day of the watch once, two methods reading it or not', () => {
    const walked = { dose: null, check: { metric: 'steps' as const, at_least: 8000 } }
    const past = [
      { ...methodOf([playing(walked)]), until: '2026-12-20', ended: 'replaced' as const },
    ]
    const from = '2026-12-21'
    const method = methodOf([playing({ ...walked, id: SING, from })], { from })
    const days = ['2026-12-20', '2026-12-21', '2026-12-22']
    const facts = new Map([
      ['steps' as const, new Map(Arr.map(days, (day) => [day, 9000] as const))],
    ])
    expect(Arr.map(times({ past, method }, { facts }), ({ day }) => day)).toStrictEqual(days)
  })

  test('count an hour as sixty minutes, and chapters as no length', () => {
    const dosed = (unit: string, target: number) => ({
      method: methodOf([playing({ dose: { unit, target, short: 1, step: 1 } })]),
      ticks: ticksFrom('2026-12-21', 'k'),
    })
    expect(times(dosed('h', 1.5))).toMatchObject([{ minutes: 90 }])
    expect(times(dosed('heures', 2))).toMatchObject([{ minutes: 120 }])
    expect(times(dosed('chapitres', 2))).toStrictEqual([
      { day: '2026-12-21', done: true, minutes: null },
    ])
  })

  test('are read from the data when its action is, up to its last day once it is closed', () => {
    const slept = playing({ dose: null, check: { metric: 'sleep_h', at_least: 7 } })
    const facts = new Map([
      [
        'sleep_h' as const,
        new Map([
          ['2026-12-21', 7.5],
          ['2026-12-22', 6],
          ['2026-12-23', 8],
        ]),
      ],
    ])
    const night = (day: string) => ({ day, done: true, minutes: null })
    const goal = { method: methodOf([slept]) }
    expect(times(goal, { facts })).toStrictEqual([night('2026-12-21'), night('2026-12-23')])
    const state = { kind: 'reached' as const, on: '2026-12-22' }
    expect(times({ ...goal, state }, { facts })).toStrictEqual([night('2026-12-21')])
  })
})

describe('what the methods of a goal ask over some days', () => {
  // From Monday the 2nd of November to Sunday the 10th of January: ten weeks
  const span = { from: '2026-11-02', to: '2027-01-10' }
  const asked = (goal: Partial<Goal>) => askedOver(pianoGoal(goal), span)
  const dosed = (target: number, extra: Partial<Goal> = {}): Partial<Goal> => ({
    method: methodOf([playing({ dose: { ...DOSE, target } })]),
    ...extra,
  })

  test('is their times a week, each to its whole length, its first day to its last', () => {
    expect(asked(dosed(20))).toStrictEqual({ times: 50, minutes: 1000 })
    const from = '2026-12-07'
    const late = methodOf([playing({ from })], { from })
    expect(asked({ method: late })).toStrictEqual({ times: 25, minutes: 1125 })
    expect(asked({ method: null })).toStrictEqual({ times: 0, minutes: null })
  })

  test('goes through every form and every method', () => {
    const forms = methodOf(
      [playing({ from: '2026-11-23', per_week: 4, dose: { ...DOSE, target: 25 } })],
      { former: [{ ...playing(), until: '2026-11-22' }] }
    )
    // 15 times of 45 minutes, then 28 of 25
    expect(asked({ method: forms })).toStrictEqual({ times: 43, minutes: 1375 })
    const past = [{ ...forms, until: '2026-12-20', ended: 'replaced' as const }]
    const from = '2026-12-21'
    const method = methodOf([playing({ id: SING, from, dose: null })], { from })
    // 15 of 45 minutes, 16 of 25, then 15 without a length
    expect(asked({ past, method })).toStrictEqual({ times: 46, minutes: 1075 })
  })

  test('is no length for pages, hours to the minute, nothing more once the goal is closed', () => {
    const unit = (dose: Dose) => ({ method: methodOf([playing({ dose })]) })
    expect(asked(unit({ unit: 'pages', target: 20, short: 5, step: 5 }))).toStrictEqual({
      times: 50,
      minutes: null,
    })
    expect(asked(unit({ unit: 'h', target: 1.5, short: 0.5, step: 0.5 }))).toMatchObject({
      minutes: 4500,
    })
    const closed = { state: { kind: 'reached' as const, on: '2026-12-26' } }
    expect(asked(dosed(20, closed))).toStrictEqual({ times: 39, minutes: 786 })
  })
})

describe('the minutes of a goal', () => {
  test('are added up, and none when nothing of it is counted in minutes', () => {
    const time = (minutes: number | null) => ({ day: TODAY, done: true, minutes })
    expect(minutesOf([time(45), time(null), time(20.9), time(9.8)])).toBe(76)
    expect(minutesOf([time(null)])).toBeNull()
    expect(minutesOf([])).toBeNull()
  })
})
