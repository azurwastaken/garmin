import { Array as Arr, Result } from 'effect'
import { describe, expect, test } from 'vitest'

import { daysIn } from '../../goals/adherence.ts'
import type { Known } from '../../goals/adherence.ts'
import { openOf, withAction, withMethod, withTick } from '../../goals/goal.ts'
import type { Goal } from '../../goals/goal.ts'
import { numbersOf } from '../../goals/numbers.ts'
import { FigureJson, SeriesJson } from '../../goals/screen.ts'
import {
  DOSE,
  goalView,
  knownOn,
  methodOf,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from '../../goals/testing.ts'

import { barsOf, tileOf } from './screen-words.ts'

// Saturday the 26th of December 2026, the piano since Monday the 5th of October, 45 min five times a week
const TODAY = '2026-12-26'
const DAYS =
  'kkkkk.. kkkk... kkk.... kk..... kkkkk.. kkkkk.. kkkkk.. ....... kkkkk.. kkkk... kkkkk.. kkk.s'
const measure = (target: number) => ({
  label: 'Morceaux appris',
  unit: '',
  start: 0,
  target,
  values: Arr.map(
    ['2026-10-11', '2026-10-25', '2026-11-08', '2026-11-22', '2026-12-06', '2026-12-20'],
    (day, index) => ({ day, value: index + 1 })
  ),
})
const goal = pianoGoal({
  by: '2027-06-30',
  measure: measure(10),
  ticks: ticksFrom('2026-10-05', DAYS),
})

const tilesOf = (one: Goal, known: Known = knownOn(TODAY)) => {
  const view = goalView(one, known)
  const numbers = numbersOf({ goal: one, known }, view.followed?.adherence ?? null)
  return Arr.map(FigureJson.literals, (figure) => tileOf(figure, numbers, view, known.today))
}
const figuresOf = (one: Goal, known: Known = knownOn(TODAY)) =>
  Arr.map(tilesOf(one, known), ({ said }) => said)
const weeksOf = (one: Goal, known: Known = knownOn(TODAY), weeks = 8) => {
  const view = goalView(one, known)
  const numbers = numbersOf({ goal: one, known }, view.followed?.adherence ?? null)
  return Arr.map(SeriesJson.literals, (series) =>
    Arr.map(barsOf({ series, weeks }, numbers, view), (bar) => bar?.said ?? null)
  )
}

describe('the figures', () => {
  test('of a goal under way', () => {
    expect(figuresOf(goal)).toStrictEqual([
      '80\u00A0%',
      '90\u00A0%',
      '2 h 25',
      '12 h 55',
      '1',
      '6 / 10',
      '86 h',
    ])
  })
  test('its pace: on time, or an estimate that says so and for when, its year from a year away', () => {
    const by = (day: string, target: number) =>
      tilesOf(pianoGoal({ ...goal, by: day, measure: measure(target) }))[6]
    expect(by('2027-05-31', 10)).toStrictEqual({
      name: 'Rythme vers la date',
      said: 'Dans les temps',
    })
    expect(by('2027-05-31', 20)).toStrictEqual({
      name: 'Estimation au 31 mai',
      said: '17,36 / 20',
    })
    expect(by('2027-06-30', 10)).toStrictEqual({
      name: 'Volume estimé d’ici au 30 juin',
      said: '86 h',
    })
    expect(by('2028-01-31', 10)?.name).toBe('Volume estimé d’ici au 31 janvier 2028')
    expect(tilesOf(pianoGoal({ ...goal, by: null }))[6]).toStrictEqual({
      name: 'Rythme vers la date',
      said: null,
    })
  })

  // « Jouer » from five times a week to four on the Wednesday; from 45 min to 30 that day, its seven days
  // the same; or the method replaced that evening, its day ticked again under the new one
  test('after an action was adapted or the method replaced, as the card counts them', () => {
    const at = (time: string) => Date.parse(`${time}:00.000Z`)
    const open = (one: Goal) => Result.getOrThrow(openOf(one))
    const four = { text: 'Jouer', cue: 'après le café', per_week: 4, check: null, dose: DOSE }
    const adapted = Result.getOrThrow(withAction(open(goal), PLAY, four, at('2026-12-23T08:00')))
    expect(Arr.take(figuresOf(adapted), 4)).toStrictEqual([
      '100\u00A0%',
      '100\u00A0%',
      '55 min',
      '12 h 55',
    ])
    const less = { ...four, per_week: 5, dose: { ...DOSE, target: 30 } }
    const shorter = Result.getOrThrow(withAction(open(goal), PLAY, less, at('2026-12-23T08:00')))
    expect(figuresOf(shorter)).toStrictEqual([
      '80\u00A0%',
      '90\u00A0%',
      '2 h 10',
      '12 h 40',
      '1',
      '6 / 10',
      '84 h',
    ])
    expect(Arr.map(weeksOf(shorter), (bars) => bars[7])).toStrictEqual(['80\u00A0%', '2 h 10', '6'])
    const played = Result.getOrThrow(
      withTick(open(goal), { action: PLAY, day: TODAY, done: true }, at('2026-12-26T06:00'))
    )
    const replaced = withMethod(
      open(played),
      { name: 'Autre', why: null, actions: [{ ...four, per_week: 5 }] },
      at('2026-12-26T18:00')
    )
    const [action] = replaced.method?.actions ?? []
    const again = Result.getOrThrow(
      withTick(
        open(replaced),
        { action: action?.id ?? PLAY, day: TODAY, done: true },
        at('2026-12-26T18:05')
      )
    )
    expect(Arr.take(figuresOf(again), 4)).toStrictEqual([null, '100\u00A0%', '45 min', '13 h 40'])
  })

  test('on the days around it, ill, in pages, beside another action, without a method', () => {
    expect(figuresOf(pianoGoal(), knownOn('2026-10-05'))).toStrictEqual(Arr.makeBy(7, () => null))
    expect(figuresOf(goal, knownOn('2026-12-28'))).toStrictEqual([
      '60\u00A0%',
      '90\u00A0%',
      '1 h 40',
      '12 h 10',
      '1',
      '6 / 10',
      '85 h',
    ])
    expect(figuresOf(goal, knownOn('2026-12-29'))).toStrictEqual([
      '40\u00A0%',
      '85\u00A0%',
      '55 min',
      '11 h 25',
      '1',
      '6 / 10',
      '80 h',
    ])
    const ill = new Set(daysIn({ from: '2026-12-14', to: TODAY }))
    expect(
      figuresOf(
        pianoGoal({ ...goal, ticks: Arr.filter(goal.ticks, ({ day }) => day < '2026-12-14') }),
        knownOn(TODAY, { resting: ill })
      )
    ).toStrictEqual([null, '90\u00A0%', null, '6 h 45', null, '6 / 10', '78 h'])
    const pages = pianoGoal({
      method: methodOf([playing({ dose: { unit: 'pages', target: 10, short: 3, step: 1 } })]),
      ticks: ticksFrom('2026-10-05', 'kkkkk.. kkkk'),
    })
    expect(figuresOf(pages, knownOn('2026-10-15'))).toStrictEqual([
      '100\u00A0%',
      '100\u00A0%',
      '50 pages',
      '90 pages',
      '1',
      null,
      null,
    ])
    const two = pianoGoal({
      ...goal,
      method: methodOf([playing(), playing({ id: SING, dose: null, per_week: 2 })]),
    })
    expect(figuresOf(two)).toStrictEqual([
      '57\u00A0%',
      '64\u00A0%',
      '2 h 25',
      '12 h 55',
      '0',
      '6 / 10',
      '86 h',
    ])
    expect(figuresOf(pianoGoal({ ...goal, method: null, ticks: [] }))).toStrictEqual([
      null,
      null,
      null,
      null,
      null,
      '6 / 10',
      null,
    ])
  })
})

describe('the weeks', () => {
  test('the running one last, those before the goal not known, a week without anything done at zero', () => {
    const [regularity, volume, pieces] = weeksOf(goal)
    expect(regularity).toStrictEqual([
      '100\u00A0%',
      '100\u00A0%',
      '100\u00A0%',
      '0\u00A0%',
      '100\u00A0%',
      '80\u00A0%',
      '100\u00A0%',
      '80\u00A0%',
    ])
    expect(volume).toStrictEqual([
      '3 h 45',
      '3 h 45',
      '3 h 45',
      '0 min',
      '3 h 45',
      '3 h',
      '3 h 45',
      '2 h 25',
    ])
    expect(pieces).toStrictEqual(['3', '3', '4', '4', '5', '5', '6', '6'])
    const sixteen = weeksOf(goal, knownOn(TODAY), 16)
    expect(
      Arr.map(sixteen, (bars) => Arr.takeWhile(bars, (bar) => bar === null).length)
    ).toStrictEqual([4, 4, 4])
  })

  test('the running one is not known on its Monday, and at zero on its Tuesday', () => {
    const last = (day: string) => Arr.map(weeksOf(goal, knownOn(day)), (bars) => bars[7])
    expect(last('2026-12-28')).toStrictEqual([null, null, '6'])
    expect(last('2026-12-29')).toStrictEqual(['0\u00A0%', '0 min', '6'])
  })

  test('the least value keeps a bar, a zero has none', () => {
    const values = [
      { day: '2026-12-10', value: 0 },
      { day: '2026-12-15', value: 1 },
      { day: '2026-12-22', value: 500 },
    ]
    const one = { goal: pianoGoal({ measure: { ...measure(500), values } }), known: knownOn(TODAY) }
    const bars = barsOf(
      { series: 'measure', weeks: 4 },
      numbersOf(one, null),
      goalView(one.goal, one.known)
    )
    expect(Arr.map(bars, (bar) => bar?.height ?? null)).toStrictEqual([null, 0, 1, 100])
  })
})
