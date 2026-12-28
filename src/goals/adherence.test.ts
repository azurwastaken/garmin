import { Array as Arr, Option, Record as Rec, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'

import {
  adherenceOf,
  adviceOf,
  finishedWeeks,
  followedIn,
  judgedOf,
  longestRowOf,
  progressOf,
  ratesOf,
  seriesOf,
  shareOf,
  shortOf,
  statesOf,
  stepDown,
  streakOf,
  sumOf,
  verdictOf,
  weakestFirst,
  weeksOf,
} from './adherence.ts'
import type { ActionAdherence, Adherence, DayState, Known, Span, Verdict } from './adherence.ts'
import { formsOf } from './goal.ts'
import type { Action, Check, Dose, Goal, Measure, Method } from './goal.ts'
import { pianoGoal } from './testing.ts'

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
  resting: ReadonlyArray<string> = [],
  away: ReadonlyArray<string> = []
): Known => ({
  today: TODAY,
  facts: new Map(
    Arr.map(Rec.toEntries(facts), ([metric, days]) => [
      metric as Check['metric'],
      new Map(Rec.toEntries(days)),
    ])
  ),
  resting: new Set(resting),
  away: new Map(Arr.map(away, (day) => [day, 'travel'])),
  hard: new Map(),
})

const ticked = (...days: ReadonlyArray<string>) => Arr.map(days, (day) => ({ action: ID, day }))

// 45 minutes, ten on a bad day, moved five at a time
const DOSE: Dose = { unit: 'min', target: 45, short: 10, step: 5 }

// Days of December, each with the minutes noted, or null for a tick alone
const minutes = (days: Readonly<Record<number, number | null>>): Goal['ticks'] =>
  Arr.map(Rec.toEntries(days), ([day, amount]) => ({
    action: ID,
    day: `2026-12-${Str.padStart(2, '0')(day)}`,
    ...(amount === null ? {} : { amount }),
  }))

// The days of an action that never had another form
const statesFor = (action: Action, ticks: Goal['ticks'], known: Known, span: Span) =>
  statesOf([{ action, since: action.from, until: null }], ticks, known, span)

// A method of one action, its former forms before it
const methodOf = (action: Action, former: Method['former'] = []): Method => ({
  name: 'Lire',
  why: null,
  from: FIRST,
  actions: [action],
  former,
})

describe('a day’s state', () => {
  test.for([
    { name: 'today, not ticked yet', check: null, day: TODAY, ticks: [], expected: 'open' },
    { name: 'today, ticked', check: null, day: TODAY, ticks: [TODAY], expected: 'kept' },
    // Chosen in the evening, it asks nothing of that day
    { name: 'the first day, not ticked', check: null, day: FIRST, ticks: [], expected: 'before' },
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
      const states = statesFor(actionOf(check), ticked(...ticks), knownOf(facts, resting), {
        from: day,
        to: day,
      })
      expect(states).toStrictEqual([expected])
    }
  )
})

describe('a day with a dose', () => {
  const DAY = '2026-12-10'
  test.for([
    ['ticked alone, a whole one', null, DAY, [], 'kept'],
    ['the target', 45, DAY, [], 'kept'],
    ['past the target', 60, DAY, [], 'kept'],
    ['a minute under the target', 44, DAY, [], 'saved'],
    ['the short version', 10, DAY, [], 'saved'],
    ['a minute under the short version', 9, DAY, [], 'missed'],
    ['the short version, ill', 10, DAY, [DAY], 'saved'],
    ['a minute under it, ill', 9, DAY, [DAY], 'unknown'],
    ['a minute under it, today', 9, TODAY, [], 'open'],
  ] as const)('%s: %s', ([, amount, day, resting, expected]) => {
    const ticks = [{ action: ID, day, ...(amount === null ? {} : { amount }) }]
    const states = statesFor(actionOf(null, { dose: DOSE }), ticks, knownOf({}, resting), {
      from: day,
      to: day,
    })
    expect(states).toStrictEqual([expected])
  })
})

describe('a week with a dose', () => {
  // Five times a week: Friday the 18th, Saturday and Wednesday whole, Monday short, today still open
  const FOUR = { 18: 45, 19: null, 21: 10, 23: 45 }
  const study = (extra: Partial<Action> = {}) =>
    actionOf(null, { per_week: 5, dose: DOSE, ...extra })
  const rowOf = (method: Method, ticks: Goal['ticks'], known = knownOf()) =>
    Arr.headNonEmpty(
      Arr.map(adherenceOf(method, ticks, known).actions, (row) => row) as [ActionAdherence]
    )

  test('says its days and its minutes apart', () => {
    const row = rowOf(methodOf(study()), minutes(FOUR))
    // Three whole and one short: 4 of 5; 45 + 45 + 10 + 45 minutes of 5 times 45
    expect(Arr.last(weeksOf(5, row.days))).toMatchObject({ value: { rate: { done: 4, due: 5 } } })
    expect(row.week).toStrictEqual({ done: 4, due: 5 })
    expect(row.week_volume).toStrictEqual({ done: 145, due: 225, unit: 'min' })
    expect(
      Arr.map(Arr.takeRight(row.days, 7), ({ state, amount }) => [state, amount])
    ).toStrictEqual([
      ['kept', 45],
      ['kept', 45],
      ['missed', null],
      ['saved', 10],
      ['missed', null],
      ['kept', 45],
      ['open', null],
    ])
  })

  test('counts six minutes in its volume, though they save nothing', () => {
    const row = rowOf(methodOf(study()), minutes({ ...FOUR, 22: 6 }))
    expect(row.week).toStrictEqual({ done: 4, due: 5 })
    expect(row.week_volume).toStrictEqual({ done: 151, due: 225, unit: 'min' })
  })

  test('asks no volume of the days ill', () => {
    const ill = knownOf({}, ['2026-12-20', '2026-12-22'])
    // Five days known, today's too: four times 45
    const row = rowOf(methodOf(study()), minutes(FOUR), ill)
    expect(row.week_volume).toStrictEqual({ done: 145, due: 180, unit: 'min' })
  })

  test('adds up tenths', () => {
    const km = study({ dose: { unit: 'km', target: 0.4, short: 0.1, step: 0.1 } })
    const row = rowOf(methodOf(km), minutes({ 21: 0.1, 22: 0.2 }))
    expect(row.week_volume).toStrictEqual({ done: 0.3, due: 2, unit: 'km' })
  })

  test('has no volume without a dose, nor once it is given up', () => {
    expect(rowOf(methodOf(actionOf(null)), minutes({ 18: null })).week_volume).toBeNull()
    const plain = study({ from: '2026-12-22', dose: null })
    const row = rowOf(methodOf(plain, [{ ...study(), until: '2026-12-21' }]), minutes(FOUR))
    expect(row.week).toStrictEqual({ done: 4, due: 5 })
    expect(row.week_volume).toBeNull()
  })

  test('given a dose today, asks nothing of the days before it', () => {
    const plain = { ...study({ dose: null }), until: '2026-12-23' }
    const row = rowOf(
      methodOf(study({ from: TODAY }), [plain]),
      ticked('2026-12-18', '2026-12-19', '2026-12-21', '2026-12-23')
    )
    expect(row.week).toStrictEqual({ done: 4, due: 5 })
    // Five times the mean of one day at 45 and six at nothing
    expect(row.week_volume).toStrictEqual({ done: 0, due: 32.14, unit: 'min' })
  })

  test('raised today, leaves every day before as it was', () => {
    const before = rowOf(methodOf(study()), minutes(FOUR))
    const raised = study({ from: TODAY, dose: { ...DOSE, target: 50 } })
    const method = methodOf(raised, [{ ...study(), until: '2026-12-23' }])
    const adherence = adherenceOf(method, minutes(FOUR), knownOf())
    const [after] = adherence.actions
    expect(after).toMatchObject({
      since: FIRST,
      week: before.week,
      month: before.month,
      streak: before.streak,
      series: before.series,
      // Six days at 45 and today at 50, their mean five times
      week_volume: { done: 145, due: 228.57 },
    })
    expect(Arr.dropRight(after?.days ?? [], 1)).toStrictEqual(Arr.dropRight(before.days, 1))
    // The verdict waits for nothing: the action went on
    expect(adherence.settled).toBe(23)
  })

  test('told in pages from today, starts again', () => {
    const pages = study({ from: TODAY, dose: { unit: 'pages', target: 10, short: 2, step: 2 } })
    const method = methodOf(pages, [{ ...study(), until: '2026-12-23' }])
    const adherence = adherenceOf(method, minutes({ ...FOUR, 24: 12 }), knownOf())
    const [row] = adherence.actions
    expect(row).toMatchObject({ since: TODAY, week: { done: 1, due: 1 } })
    expect(row?.week_volume).toStrictEqual({ done: 12, due: 0, unit: 'pages' })
    expect(adherence.settled).toBe(0)
  })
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
    const states = statesFor(action, ticked(...ticks), knownOf({}, resting), { from, to: TODAY })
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
    expect([days.length, days[0]]).toStrictEqual([
      14,
      { day: '2026-12-11', state: 'before', dose: null, amount: null },
    ])
    expect(Arr.map(Arr.takeRight(days, 7), ({ day, state }) => [day, state])).toStrictEqual([
      ['2026-12-18', 'before'],
      ['2026-12-19', 'before'],
      ['2026-12-20', 'before'],
      ['2026-12-21', 'kept'],
      ['2026-12-22', 'kept'],
      ['2026-12-23', 'missed'],
      ['2026-12-24', 'open'],
    ])
    expect(adherence.actions[1]?.now).toBeNull()
  })
})

describe('a streak', () => {
  const CASES: ReadonlyArray<readonly [string, ReadonlyArray<DayState>, number]> = [
    ['kept up to today', ['missed', 'kept', 'kept', 'kept'], 3],
    ['a day saved by its short version', ['missed', 'kept', 'saved', 'kept'], 3],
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
    since: FIRST,
    week: { done, due },
    month: { done, due },
    streak: 0,
    days: [],
    now: null,
    week_volume: null,
    this_week: { days: [], rate: { done, due }, judged: true },
    series: { weeks: 0, jokers: 0, last: null },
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
    {
      name: 'a result expected after 90 days, followed 89, the measure not moved',
      given: adherence([9, 10], [32, 40], { age: 89 }),
      moved: false,
      resultAfter: 90,
      expected: 'keep',
    },
    {
      name: 'a result expected after 90 days, followed 90, the measure not moved',
      given: adherence([9, 10], [32, 40], { age: 90 }),
      moved: false,
      resultAfter: 90,
      expected: 'change:no-result',
    },
    { name: 'the week at 80 %', given: adherence([8, 10], [8, 40]), expected: 'keep' },
    { name: 'the week under 80 %', given: adherence([7, 9], [8, 40]), expected: 'adapt:Ranger' },
  ] as const)('$name: $expected', ({ given, moved = true, resultAfter = 28, expected }) => {
    expect(said(verdictOf(given, moved, resultAfter))).toBe(expected)
  })

  test('names the first of the weakest actions, those with nothing due left aside', () => {
    const given = {
      ...adherence([6, 9], [6, 9]),
      actions: [
        action('Rien', 0, 0),
        action('Lire', 1, 3),
        action('Ranger', 1, 3),
        action('Courir', 2, 3),
      ],
    }
    expect(said(verdictOf(given, true, 28))).toBe('adapt:Lire')
    expect(Arr.map(weakestFirst(given.actions), (row) => row.action.text)).toStrictEqual([
      'Lire',
      'Ranger',
      'Courir',
    ])
    expect(shareOf({ done: 0, due: 0 })).toBeNull()
  })
})

describe('a goal judged', () => {
  // Three times a week, always held since the 1st of November: the method is 53 days old
  const held = Arr.flatMap(
    Arr.makeBy(7, (week) => addDays('2026-11-03', 7 * week)),
    (first) => ticked(first, addDays(first, 2), addDays(first, 4))
  )
  const goal: Goal = {
    id: ID,
    title: 'Lire vingt livres',
    why: null,
    by: null,
    state: { kind: 'open' },
    measure: null,
    method: { ...methodOf(actionOf(null, { from: '2026-11-01' })), from: '2026-11-01' },
    past: [],
    ticks: [...held, ...ticked('2026-12-22', TODAY)],
  }
  const measure = { label: 'Livres finis', unit: 'livres', start: 0, target: 20 }
  const stuck: Goal = { ...goal, measure: { ...measure, values: [{ day: TODAY, value: 0 }] } }
  const milestone = (done: string | null): NonNullable<Goal['milestones']> => [
    { id: ID, text: 'Le premier livre', by: '2027-03-01', done },
  ]
  const verdict = (one: Goal) => judgedOf(one, knownOf())?.verdict

  test('without a result once its method had the days for one', () => {
    expect(verdict(stuck)).toStrictEqual({ kind: 'change', because: 'no-result' })
    expect(verdict({ ...stuck, result_after_days: 90 })).toStrictEqual({ kind: 'keep' })
  })

  test('a milestone reached since the method began is a result', () => {
    // On its first day at the earliest, the next one still to reach
    const one = [...milestone('2026-11-01'), ...milestone(null)]
    expect(verdict({ ...stuck, milestones: one })).toStrictEqual({ kind: 'keep' })
    // Whatever moment its action was given since
    const action = actionOf(null, { from: '2026-11-10', cue: 'le soir' })
    const former = [{ ...actionOf(null, { from: '2026-11-01' }), until: '2026-11-09' }]
    const method = { ...methodOf(action, former), from: '2026-11-01' }
    expect(verdict({ ...stuck, method, milestones: one })).toStrictEqual({ kind: 'keep' })
    // Reached before it, or not yet, it says nothing: the measure does
    expect(verdict({ ...stuck, milestones: milestone('2026-10-31') })).toMatchObject({
      because: 'no-result',
    })
    expect(verdict({ ...stuck, milestones: milestone(null) })).toMatchObject({
      because: 'no-result',
    })
    // None reached and no measure: its date may be months away
    expect(verdict({ ...goal, milestones: milestone(null) })).toStrictEqual({ kind: 'keep' })
  })

  test('closed, as of its last day and without a verdict', () => {
    const closed = judgedOf({ ...goal, state: { kind: 'reached', on: '2026-12-13' } }, knownOf())
    expect(closed).toMatchObject({ known: { today: '2026-12-13' }, verdict: null })
    expect(closed?.adherence.week).toStrictEqual({ done: 3, due: 3 })
    expect(judgedOf({ ...goal, method: null }, knownOf())).toBeNull()
  })
})

// cspell:disable -- the rows of states, a letter a day
// A week drawn back, a letter a day
const LETTERS = {
  kept: 'k',
  saved: 's',
  missed: 'm',
  unknown: 'u',
  open: 'o',
  before: 'b',
  free: 'f',
}
const STATES = {
  k: 'kept',
  s: 'saved',
  m: 'missed',
  u: 'unknown',
  o: 'open',
  b: 'before',
} as const
// The last day drawn a Sunday, each day a letter of the rows
const daysOf = (rows: ReadonlyArray<string>, first: string) =>
  Arr.map(Str.split(Arr.join(rows, ''), ''), (letter, index) => ({
    day: addDays(first, index),
    state: STATES[letter as keyof typeof STATES],
    dose: null,
    amount: null,
  }))

describe('the methods followed among some days', () => {
  const span = { from: '2026-12-07', to: '2026-12-20' }
  const reading = methodOf(actionOf(null))
  const followed = (goal: Partial<Goal>, over: Span = span) =>
    Arr.map(
      followedIn(pianoGoal({ method: reading, ...goal }), over),
      (one) => `${one.method.name} ${one.span.from} ${one.span.to}`
    )

  test('each with its own of them, the present one to the last', () => {
    expect(followed({})).toStrictEqual(['Lire 2026-12-07 2026-12-20'])
    expect(followed({}, { from: '2026-11-01', to: '2026-12-01' })).toStrictEqual([
      'Lire 2026-12-01 2026-12-01',
    ])
    expect(followed({}, { from: '2026-11-01', to: '2026-11-30' })).toStrictEqual([])
    expect(followed({ method: null })).toStrictEqual([])
    const past = [{ ...reading, name: 'Avant', until: '2026-12-13', ended: 'replaced' as const }]
    const now = { ...reading, from: '2026-12-14' }
    expect(followed({ past, method: now })).toStrictEqual([
      'Avant 2026-12-07 2026-12-13',
      'Lire 2026-12-14 2026-12-20',
    ])
    // Replaced once these days are over
    const later = [{ ...reading, until: '2027-01-31', ended: 'replaced' as const }]
    expect(followed({ past: later, method: { ...reading, from: '2027-02-01' } })).toStrictEqual([
      'Lire 2026-12-07 2026-12-20',
    ])
  })

  test('up to the goal’s own last day once it is closed', () => {
    const reached = (on: string) => ({ state: { kind: 'reached' as const, on } })
    expect(followed(reached('2026-12-10'))).toStrictEqual(['Lire 2026-12-07 2026-12-10'])
    expect(followed(reached('2026-12-06'))).toStrictEqual([])
    expect(followed(reached('2026-12-24'))).toStrictEqual(['Lire 2026-12-07 2026-12-20'])
  })
})

test('a dose goes down a step at a time, never under its short version and a step', () => {
  const under = (target: number, short: number, step: number) =>
    stepDown({ unit: 'min', target, short, step })
  expect(under(45, 10, 5)).toBe(40)
  expect(under(20, 10, 8)).toBe(18)
  expect(under(0.4, 0.1, 0.1)).toBe(0.3)
  expect(under(15, 10, 5)).toBeNull()
  expect(under(12, 10, 5)).toBeNull()
})

describe('the days drawn', () => {
  // Rows of 7 from strings of states, drawn back: f is free
  const drawn = (perWeek: number, rows: ReadonlyArray<string>) =>
    Arr.map(
      weeksOf(perWeek, daysOf(rows, '2026-12-11')),
      ({ days, rate }) =>
        `${Arr.join(
          Arr.map(days, (day) => LETTERS[day.state]),
          ''
        )} ${rate.done}/${rate.due}`
    )

  test.for([
    // Five a week, five kept: the two other days were never asked; today, still open, may be the
    // fifth of this week
    ['all that was asked', 5, ['kmkmkkk', 'kmkmkko'], ['kfkfkkk 5/5', 'kfkfkko 4/5']],
    // Five a week, three kept: two misses count, the oldest of the four are free
    ['short of the week', 5, ['mmkmkmk', 'kkkkkkk'], ['ffkmkmk 3/5', 'kkkkkkk 7/5']],
    ['one saved by its short version', 5, ['kskmkmk'], ['kskfkfk 5/5']],
    // Once a week, kept three times: the misses free
    ['more than asked', 1, ['kmkmkmm', 'mmmmmmm'], ['kfkfkff 3/1', 'ffffffm 0/1']],
    // Every day asked: a miss stays a miss
    ['every day', 7, ['kkkmkkk', 'kkkkkko'], ['kkkmkkk 6/7', 'kkkkkko 6/7']],
    // Too little known to count: nothing was judged, the miss is left as it is
    ['too little known', 2, ['uuuuumk', 'bbbbbbo'], ['uuuuumk 1/0', 'bbbbbbo 0/0']],
    ['two days begun, every day asked', 7, ['bbbbbko'], ['bbbbbko 1/0']],
  ] as const)('%s', ([, perWeek, rows, expected]) => {
    expect(drawn(perWeek, rows)).toStrictEqual(expected)
  })
})

describe('the calendar weeks', () => {
  // Today is Thursday the 24th: the week from Monday the 21st runs, the others are over
  const weekly = (perWeek: number, days: ReadonlyArray<string>, extra: Partial<Method> = {}) => {
    const [row] = adherenceOf(
      { ...methodOf(actionOf(null, { per_week: perWeek })), ...extra },
      ticked(...Arr.map(days, (day) => `2026-12-${day}`)),
      knownOf()
    ).actions
    return {
      this_week: row?.this_week.rate,
      last: row?.series.last?.rate ?? null,
      weeks: row?.series.weeks,
    }
  }

  test('ask the running one whole, the days to come still open', () => {
    // Three kept at the end of the week before are not this one's
    expect(weekly(3, ['18', '19', '20', '22'])).toStrictEqual({
      this_week: { done: 1, due: 3 },
      last: { done: 3, due: 3 },
      weeks: 1,
    })
    expect(weekly(3, ['21', '22', '23']).this_week).toStrictEqual({ done: 3, due: 3 })
  })

  test('are over from the Monday after, not from their Sunday', () => {
    const held = ticked('2026-12-14', '2026-12-16', '2026-12-18')
    const rowOn = (today: string) =>
      adherenceOf(methodOf(actionOf(null)), held, { ...knownOf(), today }).actions[0]?.series.weeks
    expect(rowOn('2026-12-20')).toBe(0)
    expect(rowOn('2026-12-21')).toBe(1)
  })

  test('draw the running one, a day missed only once it is out of reach', () => {
    // From Monday to Wednesday, then four days to come: « kffoooo » is a day kept and two let go
    const running = (perWeek: number, days: ReadonlyArray<string>) => {
      const [row] = adherenceOf(
        methodOf(actionOf(null, { per_week: perWeek })),
        ticked(...Arr.map(days, (day) => `2026-12-${day}`)),
        knownOf()
      ).actions
      const week = row?.this_week ?? { days: [], rate: { done: 0, due: 0 } }
      return `${Arr.join(
        Arr.map(week.days, ({ state }) => LETTERS[state]),
        ''
      )} ${shortOf(week)}`
    }
    expect(running(5, ['21'])).toBe('kffoooo 0')
    // None done, four days left for five times: one of the misses can no longer be made up for
    expect(running(5, [])).toBe('ffmoooo 1')
    expect(running(7, ['22'])).toBe('mkmoooo 2')
    // Held already, four days before its end
    expect(running(3, ['21', '22', '23'])).toBe('kkkoooo -4')
  })

  test('go on over the forms the action had, a week asking the least of them', () => {
    // Five a week until Wednesday the 16th, then three at another moment; ten kept before it, then
    // Monday, Wednesday and Friday
    const former = [{ ...actionOf(null, { per_week: 5 }), until: '2026-12-16' }]
    const actions = [actionOf(null, { from: '2026-12-17', per_week: 3, cue: 'au lit' })]
    const kept = ['01', '02', '03', '04', '05', '07', '08', '09', '10', '11', '14', '16', '18']
    expect(weekly(3, kept, { former, actions })).toStrictEqual({
      this_week: { done: 0, due: 3 },
      last: { done: 3, due: 3 },
      weeks: 3,
    })
  })

  test('ask of a week over what its own form asked, and of the running one what is asked now', () => {
    // Three a week, then five at another moment from Thursday the 17th
    const former = [{ ...actionOf(null, { per_week: 3 }), until: '2026-12-16' }]
    const actions = [actionOf(null, { from: '2026-12-17', per_week: 5, cue: 'au lit' })]
    const kept = ['01', '03', '05', '07', '09', '11', '14', '16', '18']
    expect(weekly(5, kept, { former, actions })).toStrictEqual({
      this_week: { done: 0, due: 5 },
      last: { done: 3, due: 3 },
      weeks: 3,
    })
  })

  test('ask nothing of the first day when it was not done', () => {
    // Every day, chosen in the evening of Monday the 14th
    const actions = [actionOf(null, { from: '2026-12-14', per_week: 7 })]
    const since = ['15', '16', '17', '18', '19', '20']
    const every = weekly(7, since, { actions })
    expect(every).toMatchObject({ last: { done: 6, due: 6 }, weeks: 1 })
    const missed = weekly(
      7,
      Arr.filter(since, (day) => day !== '17'),
      { actions }
    )
    expect(missed).toMatchObject({ last: { done: 5, due: 6 }, weeks: 0 })
  })

  test('are judged from half of their days known, and never ask less than was done', () => {
    const illTo = (last: number) =>
      adherenceOf(
        methodOf(actionOf(null, { from: '2026-12-14', per_week: 3 })),
        ticked('2026-12-18', '2026-12-19'),
        knownOf(
          {},
          Arr.map(Arr.range(14, last), (day) => `2026-12-${day}`)
        )
      ).actions[0]?.series
    // Four days known of seven ask two times, three days one
    expect(illTo(16)).toMatchObject({ weeks: 1, last: { stands: 'held', rate: { due: 2 } } })
    expect(illTo(17)).toMatchObject({
      weeks: 0,
      last: { stands: 'passed', rate: { done: 2, due: 2 } },
    })
  })

  test('has no week over yet for an action of this one', () => {
    const actions = [actionOf(null, { from: '2026-12-22' })]
    expect(weekly(3, ['22'], { actions })).toStrictEqual({
      this_week: { done: 1, due: 3 },
      last: null,
      weeks: 0,
    })
  })
})

describe('the weeks of an action over by a day', () => {
  test('are whole, from the Monday of its first form to the last Sunday, that day included', () => {
    const daily = actionOf(null, { from: '2026-12-09', per_week: 3 })
    const weeks = (last: string) =>
      Arr.map(
        finishedWeeks(
          formsOf(methodOf(daily), daily),
          ticked('2026-12-09', '2026-12-10', '2026-12-15'),
          knownOf(),
          last
        ),
        ({ days, rate }) => [days[0]?.day, days.length, rate.done]
      )
    expect(weeks('2026-12-23')).toStrictEqual([
      ['2026-12-07', 7, 2],
      ['2026-12-14', 7, 1],
    ])
    expect(weeks('2026-12-20')).toHaveLength(2)
    expect(weeks('2026-12-19')).toHaveLength(1)
    expect(weeks('2026-12-09')).toStrictEqual([])
  })
})

describe('the weeks in a row', () => {
  // Each finished week as « done/due », the oldest first; then the row, the jokers left, and how the
  // last week stands
  const four = '5/5 5/5 5/5 5/5'
  const CASES: ReadonlyArray<readonly [string, string, string]> = [
    ['none', '', '0 0 -'],
    ['three held', '5/5 5/5 5/5', '3 0 held'],
    ['more than was asked of a week half ill', '5/5 4/3', '2 0 held'],
    ['one not held ends the row', '5/5 5/5 3/5', '0 0 lost'],
    ['nothing to end before the first one held', '3/5', '0 0 missed'],
    ['nor right after a row ended', '5/5 3/5 3/5', '0 0 missed'],
    ['another begins after it', '5/5 5/5 3/5 5/5', '1 0 held'],
    ['four earn a joker', four, '4 1 held'],
    ['it stands in for the next one, one time short', `${four} 4/5`, '4 0 joker'],
    ['as for one missed', `${four} 1/5`, '4 0 joker'],
    ['once: the one after ends the row', `${four} 1/5 1/5`, '0 0 lost'],
    ['the row goes on after it', `${four} 1/5 5/5`, '5 0 held'],
    ['the next one takes four more', `${four} 5/5 5/5 5/5`, '7 1 held'],
    ['two at most', `${four} ${four} ${four}`, '12 2 held'],
    ['two weeks missed on two jokers', `${four} ${four} 1/5 1/5`, '8 0 joker'],
    ['earned by the very week it saves, at 80 %', '5/5 5/5 5/5 4/5', '3 0 joker'],
    ['none spent without a row to save', '4/5 4/5 4/5 4/5 4/5', '0 1 missed'],
    ['none earned at three of four', '3/4 3/4 3/4 3/4', '0 0 missed'],
    ['under 80 %, the four begin again', '5/5 5/5 5/5 3/5 5/5 5/5 5/5', '3 0 held'],
    ['a week nobody judged is passed over', '5/5 5/5 0/0 5/5 5/5', '4 1 held'],
    ['after a joker, it stands by none', `${four} 1/5 0/0`, '4 0 passed'],
  ]
  const weeksOver = (written: string) =>
    Arr.map(Arr.filter(Str.split(written, ' '), Str.isNonEmpty), (week) => {
      const [done, due = ''] = Str.split(week, '/')
      const rate = { done: Number(done), due: Number(due) }
      return { days: [], rate, judged: rate.due > 0 }
    })
  test.for(CASES)('%s', ([, written, expected]) => {
    const over = weeksOver(written)
    const { weeks, jokers, last } = seriesOf(over)
    expect(`${weeks} ${jokers} ${last?.stands ?? '-'}`).toBe(expected)
    expect(last?.rate).toStrictEqual(Arr.last(over).pipe(Option.getOrUndefined)?.rate)
  })

  test('the most there ever were, not those of the row that runs', () => {
    expect(longestRowOf(weeksOver('5/5 5/5 5/5 1/5 5/5'))).toBe(3)
    // Saved by its joker, the week missed adds nothing
    expect(longestRowOf(weeksOver(`${four} 1/5 5/5 1/5`))).toBe(5)
    expect(longestRowOf(weeksOver('1/5 0/0'))).toBe(0)
    expect(longestRowOf([])).toBe(0)
  })
})

describe('a dose’s next step', () => {
  // The 14 days before today, from Thursday the 10th to Wednesday the 23rd, five times a week
  const daysAt = (letters: string) =>
    Arr.flatMap(Str.split(letters, ''), (letter, index) => {
      const day = addDays('2026-12-10', index)
      if (letter === '.') {
        return []
      }
      return [{ action: ID, day, ...(letter === 's' ? { amount: 10 } : {}) }]
    })
  const TEN = 'kkkkk..kkkkk..'
  const EIGHT = 'kkkk...kkkk...'
  const THREE = 'kk.....k......'

  interface Asked {
    readonly days: string
    readonly dose?: Dose
    readonly from?: string
    // A form it had before, and its last day
    readonly former?: readonly [Dose, string]
    readonly away?: ReadonlyArray<string>
    readonly ill?: ReadonlyArray<string>
  }
  const CASES: ReadonlyArray<readonly [string, Asked, string | null]> = [
    ['every time whole', { days: TEN }, 'up 50, 10/10'],
    ['eight of ten', { days: EIGHT }, 'up 50, 8/10'],
    ['seven of ten', { days: 'kkkk...kkk....' }, null],
    ['four of ten', { days: 'kk.....kk.....' }, null],
    ['three of ten', { days: THREE }, 'down 40, 3/10'],
    ['the short version is no whole one', { days: 'sssss..sssss..' }, 'down 40, 0/10'],
    [
      'a dose of 13 days',
      { days: TEN, from: '2026-12-11', former: [{ ...DOSE, target: 40 }, '2026-12-10'] },
      null,
    ],
    [
      'a dose of 14 days',
      { days: TEN, from: '2026-12-10', former: [{ ...DOSE, target: 40 }, '2026-12-09'] },
      'up 50, 10/10',
    ],
    [
      'the step given up within eight weeks',
      { days: TEN, from: '2026-12-10', former: [{ ...DOSE, target: 50 }, '2026-12-09'] },
      null,
    ],
    [
      'a step beyond the present one given up',
      { days: TEN, from: '2026-12-10', former: [{ ...DOSE, target: 60 }, '2026-12-09'] },
      null,
    ],
    [
      'one step less stays over the short version',
      { days: THREE, dose: { ...DOSE, target: 15 } },
      null,
    ],
    [
      'never under a step over the short version',
      { days: THREE, dose: { unit: 'min', target: 20, short: 10, step: 8 } },
      'down 18, 3/10',
    ],
    [
      'one step over the short version already, in tenths',
      { days: THREE, dose: { unit: 'km', target: 1.8, short: 1.2, step: 0.6 } },
      null,
    ],
    [
      'tenths taken away',
      { days: THREE, dose: { unit: 'km', target: 0.4, short: 0.1, step: 0.1 } },
      'down 0.3, 3/10',
    ],
    [
      'tenths add up',
      { days: TEN, dose: { unit: 'km', target: 0.2, short: 0.1, step: 0.1 } },
      'up 0.3, 10/10',
    ],
    [
      'the days of a trip say nothing',
      { days: 'kkkkk..kk.....', away: Arr.makeBy(7, (index) => addDays('2026-12-17', index)) },
      'up 50, 5/5',
    ],
    [
      'nor what was done all the same on days in bed',
      { days: 'sssss..kkk....', ill: Arr.makeBy(7, (index) => addDays('2026-12-10', index)) },
      null,
    ],
    [
      'a week in bed in the middle: the days around it read together',
      { days: 'k..........kkk', ill: Arr.makeBy(7, (index) => addDays('2026-12-14', index)) },
      'up 50, 4/5',
    ],
    [
      'two days back from a trip are too few',
      { days: '............kk', away: Arr.makeBy(12, (index) => addDays('2026-12-10', index)) },
      null,
    ],
    [
      'fifty pages given up are not fifty minutes',
      {
        days: TEN,
        from: '2026-12-10',
        former: [{ ...DOSE, unit: 'pages', target: 50 }, '2026-12-09'],
      },
      'up 50, 10/10',
    ],
  ]
  test.for(CASES)('%s', ([, asked, expected]) => {
    const { days, dose = DOSE, from = FIRST, former, away = [], ill = [] } = asked
    const action = actionOf(null, { per_week: 5, dose, from })
    const had =
      former === undefined ? [] : [{ ...action, from: FIRST, dose: former[0], until: former[1] }]
    // Whether today is noted already changes nothing
    for (const ticks of [daysAt(days), [...daysAt(days), ...minutes({ 24: 45 })]]) {
      const advice = adviceOf(methodOf(action, had), ticks, knownOf({}, ill, away))
      expect(
        Arr.map(advice, ({ way, to, whole }) => `${way} ${to}, ${whole.done}/${whole.due}`)
      ).toStrictEqual(expected === null ? [] : [expected])
    }
  })

  test('may go up again once eight weeks have passed', () => {
    const since = (until: string) => {
      const action = actionOf(null, { per_week: 5, dose: DOSE, from: addDays(until, 1) })
      const former = [
        { ...action, from: addDays(until, -30), dose: { ...DOSE, target: 50 }, until },
      ]
      return adviceOf(methodOf(action, former), daysAt(TEN), knownOf())
    }
    expect(since(addDays(TODAY, -56))).toStrictEqual([])
    expect(since(addDays(TODAY, -57))).toMatchObject([{ action: ID, way: 'up', to: 50 }])
  })
})
// cspell:enable
