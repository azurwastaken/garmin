import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { addDays } from '../days.ts'

import { daysIn, judgedOf } from './adherence.ts'
import type { Known } from './adherence.ts'
import type { Action, Goal } from './goal.ts'
import { paceOf } from './pace.ts'
import { DOSE, knownOn, methodOf, pianoGoal, playing, SING, ticksFrom } from './testing.ts'

// Where the present pace leads by a goal's date, worked out by hand as of Thursday the 24th of
// December 2026: the 28 whole days before it begin on the 26th of November

const TODAY = '2026-12-24'
const FIRST = '2026-11-26'
// 188 days on
const JUNE = '2027-06-30'

const paceWith = (extra: Partial<Goal>, more: Partial<Known> = {}) => {
  const judged = judgedOf(pianoGoal({ by: JUNE, ...extra }), knownOn(TODAY, more))
  return judged && paceOf(judged)
}

describe('where the present pace leads', () => {
  // A hundred minutes a week, short versions included
  const ticks = ticksFrom(FIRST, 'kk.s... kk.s... kk.s... kk.s...')

  test('the amounts of the last 28 whole days, carried on to the date', () => {
    // 400 minutes in 28 days, for 188 more
    const pace = { kind: 'volume', amount: 2685.71, unit: 'min' }
    expect(paceWith({ ticks })).toStrictEqual(pace)
    // Neither today's nor those of the day before the first count
    const around = [...ticksFrom('2026-11-25', 'k'), ...ticks, ...ticksFrom(TODAY, 'k')]
    expect(paceWith({ ticks: around })).toStrictEqual(pace)
  })

  test('over the days at home and well, half of them at least', () => {
    const weeks = (count: number) => daysIn({ from: FIRST, to: addDays(FIRST, 7 * count - 1) })
    const pace = { kind: 'volume', amount: 2685.71, unit: 'min' }
    // The first week in bed, or two away and busier: the others alone tell it
    expect(paceWith({ ticks }, { resting: new Set(weeks(1)) })).toStrictEqual(pace)
    const away = new Map(Arr.map(weeks(2), (day) => [day, 'holiday'] as const))
    const busy = [...ticksFrom(FIRST, 'kkkkkkk kkkkkkk'), ...Arr.drop(ticks, 6)]
    expect(paceWith({ ticks: busy }, { away })).toStrictEqual(pace)
    // Fifteen days of the 28 say too little of the others
    const resting = new Set([...weeks(2), '2026-12-10'])
    expect(paceWith({ ticks }, { resting })).toBeNull()
  })

  test('each day by the form it had, all the actions of its unit together', () => {
    // Thirty minutes a time until the 9th of December, half of the days above
    const method = methodOf([playing({ from: '2026-12-10' }), playing({ id: SING })], {
      former: [{ ...playing({ dose: { ...DOSE, target: 30 } }), until: '2026-12-09' }],
    })
    const both = [...ticks, ...ticksFrom(FIRST, 's', SING)]
    // Twice 70, twice 100 and ten: 350
    expect(paceWith({ method, ticks: both })).toMatchObject({ amount: 2350 })
  })

  test('nothing until its actions have been counted for all of these days', () => {
    // As it is from a day on, and as it was until the eve
    const changed = (from: string, then: Partial<Action>, now: Partial<Action> = {}) =>
      methodOf([playing({ from, ...now }), playing({ id: SING })], {
        former: [{ ...playing(then), until: addDays(from, -1) }],
      })
    const pages = { unit: 'pages', target: 14, short: 2, step: 1 }
    const SECOND = '2026-11-27'
    for (const then of [{ dose: null }, { dose: pages }]) {
      expect(paceWith({ ticks, method: changed(FIRST, then) })).toMatchObject({ amount: 2685.71 })
      expect(paceWith({ ticks, method: changed(SECOND, then) })).toBeNull()
    }
    // Nor once one was counted otherwise for a week of them, and as before since
    const back = (then: Partial<Action>) =>
      methodOf([playing({ from: '2026-12-10' })], {
        former: [
          { ...playing(), until: '2026-12-02' },
          { ...playing({ from: '2026-12-03', ...then }), until: '2026-12-09' },
        ],
      })
    for (const then of [{ dose: null }, { dose: pages }]) {
      expect(paceWith({ ticks, method: back(then) })).toBeNull()
    }
    // Nor once one of them gave its dose up: the other goes on alone
    expect(paceWith({ ticks, method: changed(SECOND, {}, { dose: null }) })).toBeNull()
    // Its target or its moment alone moved: the same minutes
    for (const then of [{ dose: { ...DOSE, target: 30 } }, { cue: 'le soir' }]) {
      expect(paceWith({ ticks, method: changed(SECOND, then) })).not.toBeNull()
    }
  })

  test('in the unit of its first action that has one', () => {
    const pages = playing({ id: SING, dose: { unit: 'pages', target: 14, short: 2, step: 1 } })
    const method = methodOf([playing({ dose: null }), pages, playing()])
    const read = ticksFrom(FIRST, 'k......', SING)
    // Fourteen pages in 28 days, for 188 more
    expect(paceWith({ method, ticks: [...ticks, ...read] })).toStrictEqual({
      kind: 'volume',
      amount: 94,
      unit: 'pages',
    })
  })

  test('says nothing too early, without a date, past it, nor of what is not done', () => {
    const since = (from: string) => ({ method: methodOf([playing({ from })], { from }) })
    expect(paceWith({ ticks, ...since(FIRST) })).not.toBeNull()
    expect(paceWith({ ticks, ...since('2026-11-27') })).toBeNull()
    expect(paceWith({ ticks, by: null })).toBeNull()
    expect(paceWith({ ticks, by: TODAY })).toBeNull()
    expect(paceWith({ ticks, by: '2026-12-01' })).toBeNull()
    expect(paceWith({ ticks: [] })).toBeNull()
    expect(paceWith({ ticks, state: { kind: 'reached', on: '2026-12-23' } })).toBeNull()
    // An action without a dose gives nothing to add up
    expect(paceWith({ ticks, method: methodOf([playing({ dose: null })]) })).toBeNull()
  })

  // Books read, one more a week for so many weeks, ten of them today
  const reading = (weeks: number): Goal['measure'] => ({
    label: 'Livres lus',
    unit: 'livres',
    start: 0,
    target: 20,
    values: Arr.reverse(
      Arr.makeBy(weeks, (back) => ({ day: addDays(TODAY, -7 * back), value: 10 - back }))
    ),
  })

  test('its measure’s own trend first, once six weeks of it are noted', () => {
    // Ten weeks and the half week the last median stands for: 10 + 10 + 3/7
    const by = addDays(TODAY, 70)
    expect(paceWith({ ticks, by, measure: reading(8) })).toStrictEqual({
      kind: 'measure',
      amount: 20.43,
      unit: 'livres',
    })
    expect(paceWith({ ticks, by, measure: reading(5) })).toMatchObject({ kind: 'volume' })
    // Nor of a method 27 days old
    const method = methodOf([playing({ from: '2026-11-27' })], { from: '2026-11-27' })
    expect(paceWith({ by, measure: reading(8), method })).toBeNull()
    // Nothing done says nothing of a measure that moves
    expect(paceWith({ by, measure: reading(6) })).toMatchObject({ kind: 'measure' })
  })

  test('its amounts again when the date is too far for a trend', () => {
    // A trend is carried 24 weeks at most, 168 days
    expect(paceWith({ ticks, measure: reading(8) })).toMatchObject({ kind: 'volume' })
    const far = { by: addDays(TODAY, 168), measure: reading(8) }
    expect(paceWith({ ticks, ...far })).toMatchObject({ kind: 'measure' })
  })
})
