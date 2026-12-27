import { Array as Arr, Record as Rec, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'

import {
  adherenceOf,
  progressOf,
  ratesOf,
  shareOf,
  statesOf,
  streakOf,
  sumOf,
  tallyOf,
  verdictOf,
  weeksOf,
} from './adherence.ts'
import type { ActionAdherence, Adherence, DayState, Known, Verdict } from './adherence.ts'
import type { Action, Check, Measure } from './goal.ts'

// The adherence worked out by hand: a day's state at its edges, the rates by blocks of seven
// counted days, the measure's progress and the verdicts in their order

const TODAY = '2026-12-24'
const FIRST = '2026-12-01'
const ID = instantOf(Date.parse('2026-12-01T08:00:00.000Z'))

const actionOf = (check: Check | null, extra: Partial<Action> = {}): Action => ({
  id: ID,
  from: FIRST,
  text: 'Lire dix pages',
  cue: 'après le café',
  per_week: 3,
  check,
  ...extra,
})

const STEPS: Check = { metric: 'steps', at_least: 8000 }
const SLEEP: Check = { metric: 'sleep_h', at_least: 7 }
const BEDTIME: Check = { metric: 'bedtime', before: '23:30' }

const knownOf = (
  facts: Record<string, Record<string, number>> = {},
  resting: ReadonlyArray<string> = []
): Known => ({
  today: TODAY,
  facts: new Map(
    Arr.map(Rec.toEntries(facts), ([metric, days]) => [
      metric as Check['metric'],
      new Map(Rec.toEntries(days)),
    ])
  ),
  resting: new Set(resting),
})

const ticked = (...days: ReadonlyArray<string>) => Arr.map(days, (day) => ({ action: ID, day }))

describe('a day’s state', () => {
  test.for([
    { name: 'today, not ticked yet', check: null, day: TODAY, ticks: [], expected: 'open' },
    { name: 'today, ticked', check: null, day: TODAY, ticks: [TODAY], expected: 'kept' },
    { name: 'the first day, not ticked', check: null, day: FIRST, ticks: [], expected: 'open' },
    { name: 'the first day, ticked', check: null, day: FIRST, ticks: [FIRST], expected: 'kept' },
    {
      name: 'a day before the first',
      check: null,
      day: '2026-11-30',
      ticks: [],
      expected: 'before',
    },
    { name: 'a day not ticked', check: null, day: '2026-12-10', ticks: [], expected: 'missed' },
    {
      name: 'a day ill, not ticked',
      check: null,
      day: '2026-12-10',
      ticks: [],
      resting: ['2026-12-10'],
      expected: 'unknown',
    },
    {
      name: 'a day ill, ticked anyway',
      check: null,
      day: '2026-12-10',
      ticks: ['2026-12-10'],
      resting: ['2026-12-10'],
      expected: 'kept',
    },
    {
      name: 'steps met',
      check: STEPS,
      day: '2026-12-10',
      facts: { steps: { '2026-12-10': 8000 } },
      expected: 'kept',
    },
    {
      name: 'steps short',
      check: STEPS,
      day: '2026-12-10',
      facts: { steps: { '2026-12-10': 7999 } },
      expected: 'missed',
    },
    { name: 'a watch not worn', check: STEPS, day: '2026-12-10', expected: 'unknown' },
    {
      name: 'steps short on a day ill',
      check: STEPS,
      day: '2026-12-10',
      facts: { steps: { '2026-12-10': 3000 } },
      resting: ['2026-12-10'],
      expected: 'unknown',
    },
    {
      name: 'a tick on an action read from the data',
      check: STEPS,
      day: '2026-12-10',
      ticks: ['2026-12-10'],
      expected: 'unknown',
    },
    {
      name: 'a night’s first day, slept well',
      check: SLEEP,
      day: FIRST,
      facts: { sleep_h: { [FIRST]: 8 } },
      expected: 'before',
    },
    {
      name: 'a night’s second day',
      check: SLEEP,
      day: '2026-12-02',
      facts: { sleep_h: { '2026-12-02': 7 } },
      expected: 'kept',
    },
    {
      name: 'in bed on the clock',
      check: BEDTIME,
      day: '2026-12-10',
      facts: { bedtime: { '2026-12-10': 690 } },
      expected: 'kept',
    },
    {
      name: 'in bed a minute late',
      check: BEDTIME,
      day: '2026-12-10',
      facts: { bedtime: { '2026-12-10': 691 } },
      expected: 'missed',
    },
    {
      name: 'in bed at 00:30, after 23:30 on the noon axis',
      check: BEDTIME,
      day: '2026-12-10',
      facts: { bedtime: { '2026-12-10': 750 } },
      expected: 'missed',
    },
    {
      name: 'last night not synced yet',
      check: BEDTIME,
      day: TODAY,
      expected: 'open',
    },
  ] as const)(
    '$name: $expected',
    ({ check, day, ticks = [], facts = {}, resting = [], expected }) => {
      const states = statesOf(actionOf(check), ticked(...ticks), knownOf(facts, resting), {
        from: day,
        to: day,
      })
      expect(states).toStrictEqual([expected])
    }
  )
})

// Three times a week from the 1st, today the 24th: [done, due] over 7 days, then over 28
describe('the rates', () => {
  test.for([
    {
      // 18-24: 4 kept for 3 due; 11-17: 0/3; 4-10: 1/3; 2-3 (the 1st, open, is not counted): two
      // days of three a week round to 1
      name: 'ticked, today too',
      ticks: ['2026-12-24', '2026-12-22', '2026-12-20', '2026-12-19', '2026-12-10'],
      expected: [3, 3, 4, 10],
    },
    {
      // The first day kept is counted: the last block is 1-3, three days round to 1
      name: 'the first day kept',
      ticks: ['2026-12-24', '2026-12-22', '2026-12-20', '2026-12-19', '2026-12-10', FIRST],
      expected: [3, 3, 5, 10],
    },
    {
      // Today open: 17-23 has one known day of 7, nothing due; 10-16, 3-9: 0/3; the 2nd rounds to 0
      name: 'ill from the 18th',
      ticks: [],
      resting: ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'],
      expected: [0, 0, 0, 6],
    },
    { name: 'chosen today', ticks: [], from: TODAY, expected: [0, 0, 0, 0] },
    {
      // Every day of the week kept, once a week due: done is never over the due; 10-16 and 3-9
      // due once each, the 2nd alone rounds to 0
      name: 'more than due',
      ticks: ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'],
      perWeek: 1,
      expected: [1, 1, 1, 3],
    },
  ] as const)('$name', ({ ticks, resting = [], from = FIRST, perWeek = 3, expected }) => {
    const action = actionOf(null, { from, per_week: perWeek })
    const states = statesOf(action, ticked(...ticks), knownOf({}, resting), { from, to: TODAY })
    const rates = ratesOf(perWeek, states)
    const week = rates[0] ?? { done: 0, due: 0 }
    const month = sumOf(Arr.take(rates, 4))
    expect([week.done, week.due, month.done, month.due]).toStrictEqual(expected)
  })

  test('sums a method over its actions, its age and its last change in days', () => {
    const reading = actionOf(null)
    const walking = actionOf(STEPS, {
      id: instantOf(Date.parse('2026-12-01T08:00:00.001Z')),
      from: '2026-12-20',
      per_week: 7,
    })
    const facts = { steps: { '2026-12-21': 9000, '2026-12-22': 9000, '2026-12-23': 2000 } }
    const adherence = adherenceOf(
      { name: 'Lire', why: null, from: FIRST, actions: [reading, walking], former: [] },
      ticked('2026-12-22', '2026-12-23'),
      knownOf(facts)
    )
    // Reading: 17-23, 2 kept for 3 due; walking: 21-23, 2 kept for round(7 × 3 / 7) = 3
    expect(adherence.week).toStrictEqual({ done: 4, due: 6 })
    expect([adherence.age, adherence.settled]).toStrictEqual([23, 4])
    // Two weeks of days, the ones before the action began said so
    const days = adherence.actions[1]?.days ?? []
    expect([days.length, days[0]]).toStrictEqual([14, { day: '2026-12-11', state: 'before' }])
    expect(Arr.takeRight(days, 7)).toStrictEqual([
      { day: '2026-12-18', state: 'before' },
      { day: '2026-12-19', state: 'before' },
      { day: '2026-12-20', state: 'open' },
      { day: '2026-12-21', state: 'kept' },
      { day: '2026-12-22', state: 'kept' },
      { day: '2026-12-23', state: 'missed' },
      { day: '2026-12-24', state: 'open' },
    ])
    expect(adherence.actions[1]?.now).toBeNull()
  })
})

describe('a streak', () => {
  const CASES: ReadonlyArray<readonly [string, ReadonlyArray<DayState>, number]> = [
    ['kept up to today', ['missed', 'kept', 'kept', 'kept'], 3],
    ['today not kept yet', ['kept', 'kept', 'open'], 2],
    ['a day it does not ask for is skipped', ['kept', 'unknown', 'kept', 'open'], 2],
    ['a day missed ends it', ['kept', 'missed', 'open'], 0],
    ['before the action', ['before', 'kept', 'kept'], 2],
    ['nothing', [], 0],
  ]
  test.for(CASES)('%s', ([, states, expected]) => {
    expect(streakOf(states)).toBe(expected)
  })

  test('counts every day since the action began, past the two weeks shown', () => {
    const from = addDays(TODAY, -53)
    const { actions } = adherenceOf(
      {
        name: 'Lire',
        why: null,
        from,
        actions: [actionOf(null, { from, per_week: 7 })],
        former: [],
      },
      ticked(...Arr.makeBy(53, (index) => addDays(from, index))),
      knownOf()
    )
    expect(actions[0]).toMatchObject({ streak: 53 })
    expect(actions[0]?.days).toHaveLength(14)
  })
})

describe('the measure’s progress', () => {
  // From 65 kg down to 58
  const measure = (values: Measure['values']): Measure => ({
    label: 'Poids',
    unit: 'kg',
    start: 65,
    target: 58,
    values,
  })

  test.for([
    { name: 'nothing noted', values: [], since: FIRST, expected: null },
    {
      name: 'nearer the target than the start',
      values: [{ day: '2026-12-20', value: 61.5 }],
      since: FIRST,
      expected: { now: 61.5, share: 0.5, moved: true },
    },
    {
      name: 'farther than the last value before the method',
      values: [
        { day: '2026-11-20', value: 63 },
        { day: '2026-12-20', value: 63.5 },
      ],
      since: FIRST,
      expected: { now: 63.5, share: 1.5 / 7, moved: false },
    },
    {
      name: 'nothing since the method began, on its first day included',
      values: [{ day: FIRST, value: 63 }],
      since: FIRST,
      expected: { now: 63, share: 2 / 7, moved: null },
    },
    {
      name: 'no method',
      values: [{ day: '2026-12-20', value: 57 }],
      since: null,
      expected: { now: 57, share: 1, moved: null },
    },
    {
      name: 'past the start the wrong way',
      values: [{ day: '2026-12-20', value: 66 }],
      since: FIRST,
      expected: { now: 66, share: 0, moved: false },
    },
    {
      name: 'past the target, farther from it than before: nothing is left to go',
      values: [
        { day: '2026-11-20', value: 64 },
        { day: '2026-12-20', value: 51 },
      ],
      since: FIRST,
      expected: { now: 51, share: 1, moved: true },
    },
    {
      name: 'past the target before and still: nothing is left to go',
      values: [
        { day: '2026-11-20', value: 57 },
        { day: '2026-12-20', value: 56.5 },
      ],
      since: FIRST,
      expected: { now: 56.5, share: 1, moved: true },
    },
  ] as const)('$name', ({ values, since, expected }) => {
    expect(progressOf(measure(values), since)).toStrictEqual(expected)
  })
})

// A verdict in one word, with the action or the reason it names
const said = (verdict: Verdict) => {
  switch (verdict.kind) {
    case 'adapt': {
      return `adapt:${verdict.action.text}`
    }
    case 'change': {
      return `change:${verdict.because}`
    }
    case 'early':
    case 'unknown':
    case 'keep': {
      return verdict.kind
    }
  }
}

describe('the verdict', () => {
  const action = (name: string, done: number, due: number): ActionAdherence => ({
    action: actionOf(null, { text: name }),
    week: { done, due },
    month: { done, due },
    streak: 0,
    days: [],
    now: null,
  })
  // A method of two actions, its rates over 7 and 28 days as given
  const adherence = (
    week: readonly [number, number],
    month: readonly [number, number],
    days: { readonly age?: number; readonly settled?: number } = {}
  ): Adherence => ({
    actions: [action('Lire', 3, 3), action('Ranger', 1, 3)],
    week: { done: week[0], due: week[1] },
    month: { done: month[0], due: month[1] },
    age: days.age ?? 40,
    settled: days.settled ?? days.age ?? 40,
  })

  test.for([
    {
      name: 'settled 6 days',
      given: adherence([0, 10], [0, 10], { settled: 6 }),
      expected: 'early',
    },
    {
      name: 'settled 7 days, nothing due',
      given: adherence([0, 0], [0, 0], { settled: 7 }),
      expected: 'unknown',
    },
    {
      name: 'both under half, settled 14 days',
      given: adherence([4, 10], [19, 40], { settled: 14 }),
      expected: 'change:not-followed',
    },
    {
      name: 'both under half, settled 13 days',
      given: adherence([4, 10], [19, 40], { settled: 13 }),
      expected: 'adapt:Ranger',
    },
    { name: 'the week at half', given: adherence([5, 10], [19, 40]), expected: 'adapt:Ranger' },
    { name: 'the month at half', given: adherence([4, 10], [20, 40]), expected: 'adapt:Ranger' },
    {
      name: 'followed 28 days, the measure not moved',
      given: adherence([9, 10], [32, 40], { age: 28 }),
      moved: false,
      expected: 'change:no-result',
    },
    {
      name: 'followed 27 days, the measure not moved',
      given: adherence([9, 10], [32, 40], { age: 27 }),
      moved: false,
      expected: 'keep',
    },
    {
      name: 'the month under 80 %, the measure not moved',
      given: adherence([9, 10], [31, 40], { age: 28 }),
      moved: false,
      expected: 'keep',
    },
    {
      name: 'nothing noted since the method began',
      given: adherence([9, 10], [32, 40], { age: 28 }),
      moved: null,
      expected: 'keep',
    },
    { name: 'the week at 80 %', given: adherence([8, 10], [8, 40]), expected: 'keep' },
    { name: 'the week under 80 %', given: adherence([7, 9], [8, 40]), expected: 'adapt:Ranger' },
  ] as const)('$name: $expected', ({ given, moved = true, expected }) => {
    expect(said(verdictOf(given, moved))).toBe(expected)
  })

  test('names the first of the weakest actions, one with nothing due left aside', () => {
    const given = {
      ...adherence([6, 9], [6, 9]),
      actions: [
        action('Rien', 0, 0),
        action('Lire', 1, 3),
        action('Ranger', 1, 3),
        action('Courir', 2, 3),
      ],
    }
    expect(said(verdictOf(given, true))).toBe('adapt:Lire')
    expect(shareOf({ done: 0, due: 0 })).toBeNull()
  })
})

// cspell:disable -- the rows of states, a letter a day
// k kept, m missed, u unknown, o open, b before
const STATES = { k: 'kept', m: 'missed', u: 'unknown', o: 'open', b: 'before' } as const

describe('a calendar week', () => {
  // The week from Monday the 21st, its days so far a letter each; the ones to come are open
  const CASES: ReadonlyArray<readonly [string, number, string, string]> = [
    ['all that was asked', 3, 'kmkmkmm', '3/3 held'],
    ['more than asked', 3, 'kkkkkmm', '3/3 held'],
    ['short of it', 5, 'kmkmkmm', '3/5'],
    ['two kept by Wednesday', 3, 'kmk', '2/3'],
    ['nothing yet, on Monday', 3, 'o', '0/3'],
    ['today still open', 7, 'kko', '2/7'],
    ['begun on Thursday', 7, 'bbbokkm', '2/4'],
    ['ill until Wednesday, kept twice since', 3, 'uuukko', '2/2 held'],
    ['ill all week', 3, 'uuuuuuu', '0/0'],
    ['ill until Thursday, kept on Friday', 3, 'uuuuk', '1/1 held'],
    ['ill until Thursday, every day, kept on Friday alone', 7, 'uuuukmm', '1/3'],
    ['begun on Friday, every day, kept that day alone', 7, 'bbbbkmm', '1/3'],
    ['begun on Saturday, every day', 7, 'bbbbbko', '1/2'],
    ['begun on Saturday, once a week', 1, 'bbbbbko', '1/1 held'],
  ]
  test.for(CASES)('%s', ([, perWeek, letters, expected]) => {
    const days = Arr.map(Str.split(letters, ''), (letter, index) => ({
      day: addDays('2026-12-21', index),
      state: STATES[letter as keyof typeof STATES],
    }))
    const { done, due, held } = tallyOf(perWeek, '2026-12-21', days)
    expect(`${done}/${due}${held ? ' held' : ''}`).toBe(expected)
  })
})

describe('the days drawn', () => {
  // Two rows of 7 from two strings of states, the 11th to the 24th; drawn back, f is free
  const LETTERS = { kept: 'k', missed: 'm', unknown: 'u', open: 'o', before: 'b', free: 'f' }
  const daysOf = (rows: ReadonlyArray<string>) =>
    Arr.map(Str.split(Arr.join(rows, ''), ''), (letter, index) => ({
      day: `2026-12-${Str.padStart(2, '0')(String(11 + index))}`,
      state: STATES[letter as keyof typeof STATES],
    }))
  const drawn = (perWeek: number, rows: ReadonlyArray<string>) =>
    Arr.map(weeksOf(perWeek, daysOf(rows)), (week) => ({
      states: Arr.join(
        Arr.map(week.days, (day) => LETTERS[day.state]),
        ''
      ),
      rate: `${week.rate.done}/${week.rate.due}`,
    }))

  test.for([
    {
      // Five a week, five kept: the two other days were never asked; today, still open, may be
      // the fifth of this week
      name: 'all that was asked',
      perWeek: 5,
      states: ['kmkmkkk', 'kmkmkko'],
      expected: [
        { states: 'kfkfkkk', rate: '5/5' },
        { states: 'kfkfkko', rate: '4/5' },
      ],
    },
    {
      // Five a week, three kept: two misses count, the oldest of the four is free
      name: 'short of the week',
      perWeek: 5,
      states: ['mmkmkmk', 'kkkkkkk'],
      expected: [
        { states: 'ffkmkmk', rate: '3/5' },
        { states: 'kkkkkkk', rate: '7/5' },
      ],
    },
    {
      // Once a week, kept three times: counted as drawn, the misses free
      name: 'more than asked',
      perWeek: 1,
      states: ['kmkmkmm', 'mmmmmmm'],
      expected: [
        { states: 'kfkfkff', rate: '3/1' },
        { states: 'ffffffm', rate: '0/1' },
      ],
    },
    {
      // Every day asked: a miss stays a miss
      name: 'every day',
      perWeek: 7,
      states: ['kkkmkkk', 'kkkkkko'],
      expected: [
        { states: 'kkkmkkk', rate: '6/7' },
        { states: 'kkkkkko', rate: '6/7' },
      ],
    },
    {
      // Too little known to count: nothing was judged, the miss is left as it is
      name: 'too little known',
      perWeek: 2,
      states: ['uuuuumk', 'bbbbbbo'],
      expected: [
        { states: 'uuuuumk', rate: '1/0' },
        { states: 'bbbbbbo', rate: '0/0' },
      ],
    },
  ] as const)('$name', ({ perWeek, states, expected }) => {
    expect(drawn(perWeek, states)).toStrictEqual(expected)
  })
})
// cspell:enable
