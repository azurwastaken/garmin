import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import type { Goal } from '../goals/goal.ts'
import { methodOf, pianoGoal, playing, SING, ticksFrom } from '../goals/testing.ts'

import type { DayView } from './day.ts'
import { at, DAY, planned, raceOn, readings, session, tooFew, viewAt } from './testing.ts'
import { eveningOf } from './view.ts'

// The evening's check-in: the day it speaks of, what that day still asks, and what comes next. The
// week of Monday the 7th of December 2026; « Jouer », 45 minutes five times a week, unless said

const MONDAY = DAY
const TUESDAY = addDays(DAY, 1)
const THURSDAY = addDays(DAY, 3)
const FRIDAY = addDays(DAY, 4)
const SATURDAY = addDays(DAY, 5)
const SUNDAY = addDays(DAY, 6)
const NEXT_MONDAY = addDays(DAY, 7)

const piano = (week: string, extra: Partial<Goal> = {}) =>
  pianoGoal({ ticks: ticksFrom(DAY, week), ...extra })
const asked = ({ check_in }: DayView) =>
  Arr.map(check_in.actions, ({ title, state }) => `${title}, ${state}`)

describe('the day it speaks of', () => {
  test('is the evening’s until 05:00, the nights the clocks change too', () => {
    const plan = planned()
    const days = Arr.map(
      [
        at('05:00', MONDAY),
        at('23:59', MONDAY),
        at('00:00', TUESDAY),
        at('04:59', TUESDAY),
        at('05:00', TUESDAY),
        // 02:30 never comes on the 28th of March 2027, and comes twice on the 31st of October
        Date.parse('2027-03-28T01:00:00.000Z'),
        Date.parse('2027-03-28T03:00:00.000Z'),
        Date.parse('2027-10-31T01:30:00.000Z'),
        Date.parse('2027-10-31T04:00:00.000Z'),
      ],
      (instant) => eveningOf(instant, plan)
    )
    expect(days).toStrictEqual([
      MONDAY,
      MONDAY,
      MONDAY,
      MONDAY,
      TUESDAY,
      '2027-03-27',
      '2027-03-28',
      '2027-10-30',
      '2027-10-31',
    ])
  })

  test('is the new one once up for good, when a plan says so', () => {
    // A wake planned at 06:00: up from 04:00
    const early = planned(670, 1080)
    const on = (clock: string, plan: Parameters<typeof eveningOf>[1]) =>
      eveningOf(at(clock, TUESDAY), plan)
    expect(on('03:59', early)).toBe(MONDAY)
    expect(on('04:30', early)).toBe(TUESDAY)
    expect(on('04:30', planned())).toBe(MONDAY)
    expect(on('04:30', tooFew)).toBe(MONDAY)
    // The part « Aujourd’hui » off
    expect(on('04:30', null)).toBe(MONDAY)
  })
})

describe('what it asks', () => {
  test('is what is ticked by hand that day, done or not', () => {
    expect(viewAt('14:00', MONDAY, [piano('')]).check_in.day).toBe(MONDAY)
    expect(asked(viewAt('14:00', MONDAY, [piano('')]))).toStrictEqual(['Jouer, ahead'])
    expect(asked(viewAt('20:40', MONDAY, [piano('k')]))).toStrictEqual(['Jouer, done'])
    // Its week has all it asks
    expect(asked(viewAt('20:40', SATURDAY, [piano('kkkkk')]))).toStrictEqual([])
  })

  test('leaves what the data say to the day’s lists', () => {
    const walk = pianoGoal({
      method: methodOf([
        playing(),
        playing({
          id: SING,
          text: 'Marcher',
          dose: null,
          check: { metric: 'steps', at_least: 8000 },
        }),
      ]),
    })
    const view = viewAt('20:40', MONDAY, [walk])
    expect(asked(view)).toStrictEqual(['Jouer, ahead'])
    expect(Arr.map(view.anytime, ({ title }) => title)).toStrictEqual(['Jouer', 'Marcher'])
  })

  test('is still the day before’s past midnight', () => {
    const night = (week: string) => viewAt('00:30', TUESDAY, [piano(week)])
    expect(night('').check_in.day).toBe(MONDAY)
    expect(asked(night(''))).toStrictEqual(['Jouer, ahead'])
    expect(asked(night('k'))).toStrictEqual(['Jouer, done'])
    // Noted for the new day: the evening's is still to tick
    expect(asked(night('.k'))).toStrictEqual(['Jouer, ahead'])
    expect(asked(viewAt('05:00', TUESDAY, [piano('k')]))).toStrictEqual(['Jouer, ahead'])
  })

  test('counts a day noted past midnight in its week', () => {
    // From Monday to Wednesday, then Friday at 00:10: Thursday's is the fifth, or one too many
    const at00 = (per_week: number) =>
      asked(
        viewAt('00:30', FRIDAY, [piano('kkk.k', { method: methodOf([playing({ per_week })]) })])
      )
    expect(at00(5)).toStrictEqual(['Jouer, ahead'])
    expect(at00(4)).toStrictEqual([])
  })

  test('is nothing of an action changed, begun or closed past midnight', () => {
    const changed = piano('kkk', {
      method: methodOf([playing({ from: FRIDAY, cue: 'après le déjeuner' })], {
        former: [{ ...playing(), until: THURSDAY }],
      }),
    })
    const begun = piano('', { method: methodOf([playing({ from: FRIDAY })], { from: FRIDAY }) })
    const closed = piano('kkk', { state: { kind: 'dropped', on: FRIDAY } })
    expect(
      Arr.map([changed, begun, closed], (goal) => asked(viewAt('00:30', FRIDAY, [goal])))
    ).toStrictEqual([[], [], []])
  })
})

describe('why the week was lost', () => {
  test('is asked until the week’s last night is over', () => {
    // Two of five on Sunday: Saturday is the last day undone
    const asks = (clock: string, day: string) => viewAt(clock, day, [piano('kk')]).check_in.ask
    expect(asks('20:00', SUNDAY)).toMatchObject({ day: SATURDAY, row: { action: playing() } })
    expect(asks('00:30', NEXT_MONDAY)).toStrictEqual(asks('20:00', SUNDAY))
    expect(asks('20:00', NEXT_MONDAY)).toBeNull()
    expect(asks('20:00', TUESDAY)).toBeNull()
  })

  test('is of one goal, the first that asks', () => {
    const [second, third] = [
      instantOf(at('08:00', '2026-10-06')),
      instantOf(at('08:00', '2026-10-07')),
    ]
    const goals = [piano('kkkkk'), piano('kk', { id: second }), piano('k', { id: third })]
    expect(viewAt('20:00', SUNDAY, goals).check_in.ask?.goal).toBe(second)
  })
})

describe('what comes next', () => {
  const run = session('Seuil 3×10', {
    kind: 'quality',
    steps: 'warmup 15:00\n3× [interval 10:00 HR zone 4]',
  })
  const jog = session('Sortie facile', { day: TUESDAY, minutes: 40 })
  const coming = {
    planned: [run, jog],
    readings: readings({ hrv: 31, resting_hr: 62 }),
    morning: {
      planned: [
        { ...run, id: 8 },
        { ...jog, id: 9 },
      ],
    },
  }

  test('is tomorrow’s main session, and nothing past midnight', () => {
    expect(viewAt('20:40', MONDAY, [], coming).check_in.next).toStrictEqual({
      name: 'Sortie facile',
      kind: 'easy',
      sport: 'running',
      minutes: 40,
    })
    expect(viewAt('00:30', TUESDAY, [], coming).check_in.next).toBeNull()
    expect(viewAt('20:40', MONDAY, [], { today_on: false, ...coming }).check_in.next).toBeNull()
  })

  test('says a hard day the evening it is, not the night after', () => {
    const eased = (clock: string, day: string) =>
      Arr.map(viewAt(clock, day, [piano('')], coming).check_in.actions, ({ tick }) =>
        tick?.of === 'action' ? tick.dose?.ease : undefined
      )
    expect(eased('20:40', MONDAY)).toStrictEqual([
      'Feu rouge ce matin. Tu peux te limiter à 10 min.',
    ])
    expect(eased('00:30', TUESDAY)).toStrictEqual([null])
  })

  test('is no session on the eve of a race, whose warm-up is not what comes next', () => {
    const next = (race: string) =>
      viewAt('20:40', MONDAY, [], { ...coming, races: [raceOn(race)] }).check_in.next?.name
    expect(next(TUESDAY)).toBeUndefined()
    expect(next(addDays(TUESDAY, 1))).toBe('Sortie facile')
    expect(next(MONDAY)).toBe('Sortie facile')
  })
})
