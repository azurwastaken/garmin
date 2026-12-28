import { Array as Arr, Result, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'

import {
  ActionInputJson,
  actionTyped,
  changedGoal,
  createdGoal,
  dayNoteOf,
  editedGoal,
  followable,
  formsOf,
  GoalsJson,
  goalTyped,
  METRICS,
  needsBody,
  openOf,
  planTyped,
  resultAfterTyped,
  typedAction,
  withAction,
  withMethod,
  withMilestone,
  withState,
  withTick,
  withValue,
} from './goal.ts'
import type {
  Action,
  ActionInput,
  Dose,
  Goal,
  Method,
  MilestoneChange,
  OpenGoal,
  Plan,
  Tick,
  TypedAction,
} from './goal.ts'

// A goal's changes, without I/O: its states, its methods, what is said of its days, its values, its
// milestones, and its forms

// 11:00 in Paris on the 24th, and two later days
const AT = Date.parse('2026-12-24T10:00:00.000Z')
const LATER = Date.parse('2027-01-05T10:00:00.000Z')
const LAST = Date.parse('2027-01-12T10:00:00.000Z')
const TODAY = '2026-12-24'

const GOAL_ID = instantOf(Date.parse('2026-11-01T08:00:00.000Z'))
const READ = instantOf(Date.parse('2026-12-01T08:00:00.000Z'))
const WALK = instantOf(Date.parse('2026-12-01T08:00:00.001Z'))

const READING: Action = {
  id: READ,
  from: '2026-12-01',
  text: 'Lire dix pages',
  cue: 'après le café',
  per_week: 5,
  check: null,
}
const WALKING: Action = {
  id: WALK,
  from: '2026-12-01',
  text: 'Marcher',
  cue: 'après le déjeuner',
  per_week: 3,
  check: { metric: 'steps', at_least: 8000 },
}

const METHOD: Method = {
  name: 'Dix pages',
  why: null,
  from: '2026-12-01',
  actions: [READING, WALKING],
  former: [],
}

const goal: OpenGoal = {
  id: GOAL_ID,
  title: 'Lire vingt livres',
  why: 'je dors mieux sans écran',
  by: '2027-03-01',
  state: { kind: 'open' },
  measure: { label: 'Livres finis', unit: 'livres', start: 0, target: 20, values: [] },
  method: METHOD,
  past: [],
  ticks: [{ action: READ, day: '2026-12-20' }],
}

const plan: Plan = {
  name: 'Le livre sur l’oreiller',
  why: 'L’objet te rappelle l’action.',
  actions: [{ text: 'Lire deux pages', cue: 'dès que je suis au lit', per_week: 7, check: null }],
}

const DOSE: Dose = { unit: 'min', target: 45, short: 10, step: 5 }

const succeeded = <A>(result: Result.Result<A, string>): A => Result.getOrThrow(result)
// A change's goal, still open: the next change takes it
const opened = (result: Result.Result<Goal, string>) => succeeded(Result.flatMap(result, openOf))

describe('a goal that needs the body', () => {
  const by = (...actions: ReadonlyArray<Action>): Goal => ({
    ...goal,
    method: { ...METHOD, actions },
  })
  const NIGHT: Action = { ...WALKING, check: { metric: 'bedtime', before: '23:30' } }
  const ACTIVE: Action = { ...WALKING, check: { metric: 'active_min', at_least: 20 } }
  const TRIED: Goal['past'][number] = { ...METHOD, until: '2026-12-10', ended: 'replaced' }
  const ADAPTED: Method = {
    ...METHOD,
    actions: [READING],
    former: [{ ...WALKING, until: '2026-12-10' }],
  }

  test.for([
    ['a walk read from the steps', by(READING, WALKING), true],
    ['active minutes', by(ACTIVE), true],
    ['an action ticked by hand', by(READING), false],
    ['a night', by(NIGHT), false],
    ['no method yet', { ...goal, method: null }, false],
    ['a walk tried before', { ...by(READING), past: [TRIED] }, true],
    ['a walk before it was adapted', { ...by(READING), method: ADAPTED }, true],
    ['by hand, said to need it', { ...by(READING), needs_body: true }, true],
    ['a walk, said not to', { ...by(WALKING), needs_body: false }, false],
  ] as const)('%s', ([, given, expected]) => {
    expect(needsBody(given)).toBe(expected)
  })
})

describe('a goal’s state', () => {
  const reached: Goal = { ...goal, state: { kind: 'reached', on: '2026-12-24' } }
  const dropped: Goal = { ...goal, state: { kind: 'dropped', on: '2026-12-24' } }

  test.for([
    {
      name: 'open to reached',
      from: goal,
      to: 'reached',
      state: { kind: 'reached', on: '2026-12-24' },
    },
    {
      name: 'open to dropped',
      from: goal,
      to: 'dropped',
      state: { kind: 'dropped', on: '2026-12-24' },
    },
    { name: 'open to open', from: goal, to: 'open', state: { kind: 'open' } },
    { name: 'reached to reached', from: reached, to: 'reached', state: reached.state },
    { name: 'reached to open, the same day', from: reached, to: 'open', state: { kind: 'open' } },
    { name: 'dropped to open, the same day', from: dropped, to: 'open', state: { kind: 'open' } },
  ] as const)('$name', ({ from, to, state }) => {
    // The same day nothing is lost: only the state changes
    expect(succeeded(withState(from, to, AT))).toStrictEqual({ ...goal, state })
  })

  test.for([
    { name: 'reached to dropped', from: reached, to: 'dropped' },
    { name: 'dropped to reached', from: dropped, to: 'reached' },
  ] as const)('$name goes through open', ({ from, to }) => {
    expect(withState(from, to, AT)).toStrictEqual(
      Result.fail('Cet objectif est terminé. Rouvre-le d’abord.')
    )
  })

  test('opened again a later day keeps its first try and starts the same method anew', () => {
    const tried = {
      name: 'Avant',
      why: null,
      from: '2026-11-01',
      actions: [READING],
      former: [],
      until: '2026-11-30',
      ended: 'replaced',
    } as const
    const closed: Goal = { ...reached, past: [tried] }
    const reopened = succeeded(withState(closed, 'open', LATER))
    expect(reopened.state).toStrictEqual({ kind: 'open' })
    // The first try, its dates and its ticks untouched, among the ones tried, until it was closed
    // That day was not over: it was closed in the middle of it
    expect(reopened.past).toStrictEqual([
      tried,
      { ...METHOD, until: '2026-12-24', ended: 'closed' },
    ])
    expect(reopened.ticks).toStrictEqual(goal.ticks)
    // The same method from that day, its actions with new ids
    expect(reopened.method).toMatchObject({
      name: 'Dix pages',
      from: '2027-01-05',
      actions: [
        { text: 'Lire dix pages', from: '2027-01-05', per_week: 5, check: null },
        { text: 'Marcher', from: '2027-01-05', check: { metric: 'steps', at_least: 8000 } },
      ],
    })
    const ids = Arr.map(reopened.method?.actions ?? [], (action) => action.id)
    expect(ids).toHaveLength(2)
    expect(ids).not.toContain(READ)
    expect(ids).not.toContain(WALK)
    expect(new Set(ids).size).toBe(2)
  })

  test('opened again without a method, nothing else changes', () => {
    const closed: Goal = { ...dropped, method: null }
    expect(succeeded(withState(closed, 'open', LATER))).toStrictEqual({ ...goal, method: null })
  })

  test('a closed goal changes nothing else before it is opened again', () => {
    expect(openOf(reached)).toStrictEqual(
      Result.fail('Cet objectif est terminé. Rouvre-le d’abord.')
    )
    expect(succeeded(openOf(goal))).toBe(goal)
  })
})

describe('a goal’s method', () => {
  test('a new one closes the one followed yesterday, which stays with its days', () => {
    const next = withMethod(goal, plan, AT)
    // Its last day was a whole one
    expect(next.past).toStrictEqual([{ ...METHOD, until: '2026-12-23', ended: 'replaced' }])
    expect(next.ticks).toStrictEqual(goal.ticks)
    expect(next.method).toMatchObject({
      name: 'Le livre sur l’oreiller',
      why: 'L’objet te rappelle l’action.',
      from: '2026-12-24',
      actions: [{ text: 'Lire deux pages', from: '2026-12-24', per_week: 7 }],
    })
  })

  test('one replaced the very day it began leaves no trace, nor its ticks', () => {
    const begun = opened(Result.succeed(withMethod(goal, plan, AT)))
    const ticked = opened(
      withTick(
        begun,
        { action: begun.method?.actions[0]?.id ?? READ, day: '2026-12-24', done: true },
        AT
      )
    )
    const again = withMethod(ticked, { ...plan, name: 'Autre' }, AT)
    expect(again.past).toStrictEqual(begun.past)
    expect(again.ticks).toStrictEqual(goal.ticks)
    expect(again.method?.name).toBe('Autre')
  })

  test('an action adapted in place counts from today, the method and its ticks kept', () => {
    const to = { text: 'Lire cinq pages', cue: 'au lit', per_week: 4, check: null }
    const adapted = succeeded(withAction(goal, READ, to, AT))
    expect(adapted.method?.from).toBe('2026-12-01')
    expect(adapted.method?.actions).toStrictEqual([
      { id: READ, from: '2026-12-24', ...to },
      WALKING,
    ])
    expect(adapted.ticks).toStrictEqual(goal.ticks)
    // The form it had stays in the method, its last day yesterday
    const former = [{ ...READING, until: '2026-12-23' }]
    expect(adapted.method?.former).toStrictEqual(former)
    // Adapted again the same day: the form begun today leaves no trace
    const again = succeeded(withAction(opened(Result.succeed(adapted)), READ, to, AT))
    expect(again.method?.former).toStrictEqual(former)
    expect(withAction({ ...goal, method: null }, READ, to, AT)).toStrictEqual(
      Result.fail('Cette action n’est plus dans la méthode suivie.')
    )
  })
})

describe('a dose', () => {
  const PAGES: Dose = { unit: 'pages', target: 10, short: 2, step: 2 }
  const isInput = Schema.is(ActionInputJson)

  test.for([
    ['45 min, 10 at the least', DOSE, true],
    ['a short version as long as the target', { ...DOSE, short: 45 }, false],
    ['a target of nothing', { ...DOSE, target: 0, short: 0 }, false],
    ['no unit', { ...DOSE, unit: '' }, false],
    ['a target past what is counted', { ...DOSE, target: 100_001 }, false],
    ['half pages', { unit: 'pages', target: 2.5, short: 0.5, step: 0.5 }, true],
    ['none', null, true],
  ] as const)('%s', ([, dose, expected]) => {
    const { id: _id, from: _from, ...input } = READING
    expect(isInput({ ...input, dose })).toBe(expected)
  })

  test('reads minutes however they are written', () => {
    const { id: _id, from: _from, ...input } = READING
    const read = Schema.decodeResult(ActionInputJson)
    for (const [unit, expected] of [
      ['min', 'min'],
      ['Minutes', 'min'],
      ['mn.', 'min'],
      ['pages', 'pages'],
    ]) {
      expect(read({ ...input, dose: { ...DOSE, unit: unit ?? '' } })).toStrictEqual(
        Result.succeed({ ...input, dose: { ...DOSE, unit: expected } })
      )
    }
  })

  test('is for an action ticked by hand: the data already say how much', () => {
    expect(Result.isSuccess(followable(METRICS, [{ ...READING, dose: DOSE }]))).toBe(true)
    expect(Result.isSuccess(followable(METRICS, [{ ...WALKING, dose: null }]))).toBe(true)
    expect(followable(METRICS, [READING, { ...WALKING, dose: DOSE }])).toStrictEqual(
      Result.fail('La mesure valide cette action : elle n’a pas de durée à noter.')
    )
  })

  const changed = (one: OpenGoal, change: Partial<ActionInput>, at: number) => {
    const [action = READING] = one.method?.actions ?? []
    const { id: _id, from: _from, ...input } = action
    return opened(withAction(one, READ, { ...input, ...change }, at))
  }
  // Reading adapted on the 24th of December, then on the 5th and the 12th of January
  const adapted = (...changes: ReadonlyArray<Partial<ActionInput>>) =>
    Arr.reduce(Arr.zip(changes, [AT, LATER, LAST]), goal, (now, [change, at]) =>
      changed(now, change, at)
    )
  const daysOf = ({ method }: OpenGoal) =>
    Arr.flatMap(method === null ? [] : [method], (one) =>
      Arr.map(
        Arr.flatMap(Arr.take(one.actions, 1), (action) => formsOf(one, action)),
        ({ action, since }) => [action.from, since]
      )
    )

  test.for([
    {
      name: 'a dose given, then raised: the same action goes on',
      changes: [{ dose: DOSE }, { dose: { ...DOSE, target: 50 } }],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-01'],
        ['2027-01-05', '2026-12-01'],
      ],
    },
    {
      name: 'another unit: minutes and pages do not add up',
      changes: [{ dose: DOSE }, { dose: PAGES }],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-01'],
        ['2027-01-05', '2027-01-05'],
      ],
    },
    {
      name: 'another unit after a time without a dose: still two units',
      changes: [{ dose: DOSE }, { dose: null }, { dose: PAGES }],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-01'],
        ['2027-01-05', '2026-12-01'],
        ['2027-01-12', '2027-01-12'],
      ],
    },
    {
      name: 'minutes again after a time without a dose: it goes on',
      changes: [{ dose: DOSE }, { dose: null }, { dose: DOSE }],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-01'],
        ['2027-01-05', '2026-12-01'],
        ['2027-01-12', '2026-12-01'],
      ],
    },
    {
      name: 'saved again as it was, without a dose: it starts again, as before the doses',
      changes: [{}],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-24'],
      ],
    },
    {
      name: 'other words, then its dose: it starts again once',
      changes: [{ dose: DOSE }, { text: 'Lire au lit' }, { dose: { ...DOSE, target: 50 } }],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-01'],
        ['2027-01-05', '2027-01-05'],
        ['2027-01-12', '2027-01-05'],
      ],
    },
    {
      name: 'another moment, fewer times a week',
      changes: [{ dose: DOSE }, { cue: 'au lit' }, { per_week: 3 }],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-01'],
        ['2027-01-05', '2027-01-05'],
        ['2027-01-12', '2027-01-12'],
      ],
    },
    {
      name: 'read from the steps',
      changes: [{ dose: DOSE }, { dose: null, check: { metric: 'steps', at_least: 8000 } }],
      expected: [
        ['2026-12-01', '2026-12-01'],
        ['2026-12-24', '2026-12-01'],
        ['2027-01-05', '2027-01-05'],
      ],
    },
  ] as const)('$name', ({ changes, expected }) => {
    expect(daysOf(adapted(...changes))).toStrictEqual(expected)
  })

  test('keeps the forms of each action apart', () => {
    const walked = opened(withAction(goal, WALK, { ...WALKING, per_week: 5 }, AT))
    expect(daysOf(walked)).toStrictEqual([['2026-12-01', '2026-12-01']])
  })

  test('takes the day’s total, replaced and never added to; without one the day is whole', () => {
    const dosed = adapted({ dose: DOSE })
    const today = { action: READ, day: '2026-12-24', done: true }
    const first = opened(withTick(dosed, { ...today, amount: 30 }, AT))
    expect(first.ticks).toStrictEqual([
      ...goal.ticks,
      { action: READ, day: '2026-12-24', amount: 30 },
    ])
    const second = opened(withTick(first, { ...today, amount: 45 }, AT))
    expect(second.ticks).toStrictEqual([
      ...goal.ticks,
      { action: READ, day: '2026-12-24', amount: 45 },
    ])
    expect(opened(withTick(second, today, AT)).ticks).toStrictEqual([
      ...goal.ticks,
      { action: READ, day: '2026-12-24' },
    ])
    expect(opened(withTick(second, { ...today, done: false }, AT)).ticks).toStrictEqual(goal.ticks)
  })

  test.for([
    ['raised, the same minutes', { ...DOSE, target: 50 }, 45, [{ amount: 45 }]],
    ['in pages, the minutes no page reads', PAGES, 45, []],
    ['given up, a whole time still ticked', null, 45, [{}]],
    ['given up, the short version still ticked', null, 10, [{}]],
    ['given up, six minutes no time at all', null, 6, []],
    ['in pages, a tick alone still a whole one', PAGES, null, [{}]],
  ] as const)('changed the day it was noted: %s', ([, dose, amount, expected]) => {
    const noted = amount === null ? {} : { amount }
    const tick = { action: READ, day: '2026-12-24' }
    const ticked = opened(withTick(adapted({ dose: DOSE }), { ...tick, done: true, ...noted }, AT))
    expect(changed(ticked, { dose }, AT).ticks).toStrictEqual([
      ...goal.ticks,
      ...Arr.map(expected, (left) => ({ ...tick, ...left })),
    ])
  })

  test('in pages, leaves the minutes of the days before and those of the other actions', () => {
    const walk = { action: WALK, day: '2027-01-05', amount: 30 }
    const noted = [{ action: READ, day: '2026-12-24', amount: 45 }, walk]
    const dosed = { ...adapted({ dose: DOSE }), ticks: noted }
    expect(changed(dosed, { dose: PAGES }, LATER).ticks).toStrictEqual(noted)
  })

  test('raised, leaves the days before to be ticked, each by what it asked then', () => {
    const dosed = adapted({ dose: DOSE })
    const before = { action: READ, day: '2026-12-22', done: true }
    expect(Result.isSuccess(withTick(dosed, before, AT))).toBe(true)
    // No dose yet that day: an amount would be kept unseen
    expect(withTick(dosed, { ...before, amount: 45 }, AT)).toStrictEqual(
      Result.fail('Ce jour-là, cette action n’avait pas de durée : coche-la sans durée.')
    )
    // Other words began on the 24th: the days before were not this action's
    expect(withTick(adapted({ text: 'Lire au lit' }), before, AT)).toStrictEqual(
      Result.fail('Ce jour est avant le début de cette action.')
    )
  })
})

describe('the goals in front', () => {
  const input = { title: 'Apprendre à cuisiner', why: null, by: null, measure: null }
  const CROWDED = 'Deux objectifs sont déjà en avant. Passe-en un en entretien d’abord.'
  const numbered = (n: number, extra: Partial<Goal> = {}): Goal => ({
    ...goal,
    id: instantOf(Date.parse('2026-11-01T08:00:00.000Z') + n),
    ...extra,
  })
  const focus = { priority: 'focus' } as const
  const TWO = [numbered(1, focus), numbered(2, focus), numbered(3)]

  test('are two at most when one is created, a closed one not counted', () => {
    expect(createdGoal(TWO, { ...input, ...focus }, AT)).toStrictEqual(Result.fail(CROWDED))
    expect(
      succeeded(createdGoal(TWO, { ...input, priority: 'maintain' }, AT)).answer
    ).toMatchObject({ priority: 'maintain' })
    const closed = [
      numbered(1, focus),
      numbered(2, { ...focus, state: { kind: 'dropped', on: '2026-12-20' } }),
    ]
    expect(Result.isSuccess(createdGoal(closed, { ...input, ...focus }, AT))).toBe(true)
  })

  test('are two at most when one is changed or opened again', () => {
    const third = numbered(3).id
    const forward = (one: Goal) =>
      Result.flatMap(openOf(one), (open) => editedGoal(open, focus, AT))
    expect(changedGoal(TWO, third, forward)).toStrictEqual(Result.fail(CROWDED))
    const closed = numbered(3, { ...focus, state: { kind: 'reached', on: '2026-12-24' } })
    expect(
      changedGoal([...Arr.take(TWO, 2), closed], third, (one) => withState(one, 'open', AT))
    ).toStrictEqual(Result.fail(CROWDED))
  })

  test('a file that already held three still takes every other change', () => {
    const three = [...Arr.take(TWO, 2), numbered(3, focus)]
    const ticked = changedGoal(three, numbered(1).id, (one) =>
      Result.flatMap(openOf(one), (open) =>
        withTick(open, { action: READ, day: '2026-12-24', done: true }, AT)
      )
    )
    expect(Result.isSuccess(ticked)).toBe(true)
  })
})

describe('the file', () => {
  test('of before the doses reads as it was written', () => {
    const before = [{ ...goal, obstacle: 'le téléphone', needs_body: true }]
    expect(Schema.decodeResult(GoalsJson)(before)).toStrictEqual(Result.succeed(before))
  })

  test('keeps a dose, the amounts, the priority and the delay', () => {
    const dosed = { ...READING, dose: { unit: 'min', target: 45, short: 10, step: 5 } }
    const now = [
      {
        ...goal,
        priority: 'focus',
        result_after_days: 90,
        method: { ...METHOD, actions: [dosed] },
        ticks: [{ action: READ, day: '2026-12-20', amount: 10 }],
      },
    ]
    expect(Schema.decodeUnknownResult(GoalsJson)(now)).toStrictEqual(Result.succeed(now))
    const [first] = now
    expect(Schema.is(GoalsJson)([{ ...first, result_after_days: 6 }])).toBe(false)
    expect(Schema.is(GoalsJson)([{ ...first, result_after_days: 366 }])).toBe(false)
  })

  test('keeps the skips, a challenge, the milestones and the next step', () => {
    const now = [
      {
        ...goal,
        next_step: 'Finir le premier chapitre',
        milestones: [{ id: WALK, text: 'Cinq livres', by: '2027-02-01', done: null }],
        skips: [
          { action: READ, day: '2026-12-21', why: 'no_time' },
          { action: READ, day: '2026-12-14', why: null },
        ],
        challenges: [
          {
            id: READ,
            action: READ,
            // A later version may try something this one does not know
            lever: 'something_new',
            idea: 'Essaie après le déjeuner.',
            from: '2026-12-22',
          },
        ],
      },
    ]
    expect(Schema.decodeUnknownResult(GoalsJson)(now)).toStrictEqual(Result.succeed(now))
    const [first] = now
    expect(
      Schema.is(GoalsJson)([{ ...first, skips: [{ action: READ, day: TODAY, why: 'lazy' }] }])
    ).toBe(false)
  })
})

describe('a tick', () => {
  // Reading began on 1 November
  const early: OpenGoal = {
    ...goal,
    method: {
      ...METHOD,
      from: '2026-11-01',
      actions: [{ ...READING, from: '2026-11-01' }, WALKING],
    },
  }

  test.for([
    { name: 'today', day: '2026-12-24', expected: null },
    { name: 'the 28th day before', day: '2026-11-26', expected: null },
    {
      name: 'the 29th day before',
      day: '2026-11-25',
      expected: 'Un jour se coche jusqu’à 28 jours en arrière.',
    },
    { name: 'tomorrow', day: '2026-12-25', expected: 'Un jour à venir ne se coche pas.' },
  ] as const)('$name', ({ day, expected }) => {
    const result = withTick(early, { action: READ, day, done: true }, AT)
    expect(Result.isFailure(result) ? result.failure : null).toBe(expected)
  })

  test('never before the action’s first day', () => {
    expect(withTick(goal, { action: READ, day: '2026-11-30', done: true }, AT)).toStrictEqual(
      Result.fail('Ce jour est avant le début de cette action.')
    )
  })

  test('ticks and unticks a day once, never an action read from the data', () => {
    const ticked = opened(withTick(goal, { action: READ, day: '2026-12-23', done: true }, AT))
    const twice = opened(withTick(ticked, { action: READ, day: '2026-12-23', done: true }, AT))
    expect(twice.ticks).toStrictEqual([...goal.ticks, { action: READ, day: '2026-12-23' }])
    const unticked = opened(withTick(twice, { action: READ, day: '2026-12-20', done: false }, AT))
    expect(unticked.ticks).toStrictEqual([{ action: READ, day: '2026-12-23' }])
    expect(withTick(goal, { action: WALK, day: '2026-12-23', done: true }, AT)).toStrictEqual(
      Result.fail('Cette action se lit dans tes données : elle ne se coche pas.')
    )
  })
})

describe('a day skipped', () => {
  const HAND = { action: READ, day: '2026-12-23' }
  const skipped = (extra: Partial<Tick> = {}): Tick => ({
    ...HAND,
    done: false,
    why: 'no_time',
    ...extra,
  })

  test('keeps why, the one said before replaced, and the other days', () => {
    const first = opened(withTick(goal, skipped(), AT))
    expect(first.skips).toStrictEqual([{ ...HAND, why: 'no_time' }])
    const other = opened(withTick(first, skipped({ day: '2026-12-22', why: 'forgot' }), AT))
    const again = opened(withTick(other, skipped({ why: 'tired' }), AT))
    const before = { action: READ, day: '2026-12-22', why: 'forgot' }
    expect(again.skips).toStrictEqual([before, { ...HAND, why: 'tired' }])
    // Let go by: kept too, so that no other device asks again
    expect(opened(withTick(again, skipped({ why: null }), AT)).skips).toStrictEqual([
      before,
      { ...HAND, why: null },
    ])
    expect(again.ticks).toStrictEqual(goal.ticks)
    // Nothing said of the day any more
    expect(opened(withTick(again, { ...HAND, done: false }, AT)).skips).toStrictEqual([before])
  })

  test('takes the day’s tick away; ticked again, it keeps its cause unseen', () => {
    const ticked = opened(withTick(goal, { ...HAND, done: true }, AT))
    const skip = opened(withTick(ticked, skipped(), AT))
    expect(skip.ticks).toStrictEqual(goal.ticks)
    const late = opened(withTick(skip, { ...HAND, done: true }, AT))
    expect(late.ticks).toStrictEqual([...goal.ticks, HAND])
    expect(late.skips).toStrictEqual([{ ...HAND, why: 'no_time' }])
    expect(dayNoteOf(late, HAND)).toStrictEqual({ done: true })
  })

  test('says what the day held, which puts it back when it is sent again', () => {
    const dosed = opened(withAction(goal, READ, { ...READING, dose: DOSE }, AT))
    const today = { action: READ, day: '2026-12-24' }
    const held = (one: Goal) => dayNoteOf(one, today)
    expect(held(dosed)).toBeNull()
    const short = opened(withTick(dosed, { ...today, done: true, amount: 20 }, AT))
    expect(held(short)).toStrictEqual({ done: true, amount: 20 })
    const passed = opened(withTick(short, { ...today, done: false, why: null }, AT))
    expect(held(passed)).toStrictEqual({ done: false, why: null })
    const back = opened(withTick(passed, { ...today, done: true, amount: 20 }, AT))
    expect(held(back)).toStrictEqual(held(short))
    // The day had nothing: nothing is left of it
    expect(opened(withTick(short, { ...today, done: false }, AT)).ticks).toStrictEqual(goal.ticks)
  })

  test('is said of the days that can be ticked, and of none that is done', () => {
    expect(withTick(goal, skipped({ day: '2026-12-25' }), AT)).toStrictEqual(
      Result.fail('Un jour à venir ne se coche pas.')
    )
    expect(withTick(goal, skipped({ day: '2026-11-30' }), AT)).toStrictEqual(
      Result.fail('Ce jour est avant le début de cette action.')
    )
    expect(withTick(goal, skipped({ action: WALK }), AT)).toStrictEqual(
      Result.fail('Cette action se lit dans tes données : elle ne se coche pas.')
    )
    expect(withTick(goal, skipped({ action: GOAL_ID }), AT)).toStrictEqual(
      Result.fail('Cette action n’est plus dans la méthode suivie.')
    )
    expect(withTick(goal, skipped({ done: true }), AT)).toStrictEqual(
      Result.fail('Une séance faite n’a pas été sautée.')
    )
  })
})

describe('the milestones', () => {
  const chapter = { text: 'Premier chapitre', by: '2026-11-20', done: '2026-11-18' }
  const five = { text: 'Cinq livres', by: '2027-02-15', done: null }
  const someday = { text: 'En parler à un ami', by: null, done: null }
  type Said = Extract<MilestoneChange, { readonly milestone: null }>['to']
  const added = (one: OpenGoal, to: Said) => opened(withMilestone(one, { milestone: null, to }, AT))
  const texts = (one: Goal) => Arr.map(one.milestones ?? [], ({ text }) => text)
  const three = Arr.reduce([someday, five, chapter] satisfies ReadonlyArray<Said>, goal, added)
  const idOf = (index: number) => three.milestones?.[index]?.id ?? GOAL_ID

  test('are sorted by their date, those without one last, each with an id of its own', () => {
    expect(texts(three)).toStrictEqual(['Premier chapitre', 'Cinq livres', 'En parler à un ami'])
    expect(new Set(Arr.map(three.milestones ?? [], ({ id }) => id)).size).toBe(3)
  })

  test('change by what is given of them: an old page puts nothing back', () => {
    // Reworded and moved elsewhere, then ticked on a page read before
    const moved = { text: 'Six livres', by: '2027-03-15' }
    const reworded = opened(withMilestone(three, { milestone: idOf(1), to: moved }, AT))
    const reached = { milestone: idOf(1), to: { done: '2026-12-24' } }
    const ticked = opened(withMilestone(reworded, reached, AT))
    expect(ticked.milestones?.[1]).toStrictEqual({ id: idOf(1), ...moved, done: '2026-12-24' })
    const undone = opened(withMilestone(ticked, { milestone: idOf(1), to: { done: null } }, AT))
    expect(undone.milestones).toStrictEqual(reworded.milestones)
    // Its date taken away, it goes to the end
    const undated = opened(withMilestone(three, { milestone: idOf(1), to: { by: null } }, AT))
    expect(texts(undated)).toStrictEqual(['Premier chapitre', 'En parler à un ami', 'Cinq livres'])
  })

  test('stay in their place once reached or reworded: no row moves under the finger', () => {
    const club = { ...someday, text: 'Rejoindre un club' }
    const four = added(three, club)
    const ids = (one: Goal) => Arr.map(one.milestones ?? [], ({ id }) => id)
    const changed = (to: Partial<Said>) =>
      opened(withMilestone(four, { milestone: idOf(2), to }, AT))
    expect(texts(four)).toStrictEqual([...texts(three), club.text])
    expect(ids(changed({ done: '2026-12-24' }))).toStrictEqual(ids(four))
    expect(ids(changed({ text: 'En parler à deux amis' }))).toStrictEqual(ids(four))
  })

  test('change one at a time: the others stay, those another device added too', () => {
    const reached = { ...five, done: '2026-12-24' }
    const ticked = opened(withMilestone(three, { milestone: idOf(1), to: reached }, AT))
    expect(ticked.milestones).toStrictEqual([
      { id: idOf(0), ...chapter },
      { id: idOf(1), ...reached },
      { id: idOf(2), ...someday },
    ])
    const left = opened(withMilestone(ticked, { milestone: idOf(0), to: null }, AT))
    expect(texts(left)).toStrictEqual(['Cinq livres', 'En parler à un ami'])
    expect(withMilestone(left, { milestone: idOf(0), to: chapter }, AT)).toStrictEqual(
      Result.fail('Ce jalon n’existe plus.')
    )
  })

  test('are not reached on a day to come, and stop at twenty', () => {
    const tomorrow = { ...five, done: '2026-12-25' }
    expect(withMilestone(goal, { milestone: null, to: tomorrow }, AT)).toStrictEqual(
      Result.fail('Un jalon ne s’atteint pas un jour à venir.')
    )
    const full = Arr.reduce(Arr.replicate(five, 20), goal, added)
    expect(withMilestone(full, { milestone: null, to: five }, AT)).toStrictEqual(
      Result.fail('Vingt jalons au plus : retire-en un d’abord.')
    )
    const first = full.milestones?.[0]?.id ?? GOAL_ID
    expect(Result.isSuccess(withMilestone(full, { milestone: first, to: chapter }, AT))).toBe(true)
  })
})

describe('what a change of the action takes with it', () => {
  const challenge = {
    id: instantOf(AT),
    action: READ,
    lever: 'cut_dose',
    idea: 'Essaie 40 minutes.',
    from: TODAY,
  }
  const older = { ...challenge, id: instantOf(AT - 1), from: '2026-12-10' }
  const other = { ...challenge, id: instantOf(AT - 2), action: WALK }
  const tried: OpenGoal = { ...goal, challenges: [older, other, challenge] }

  test('drops the challenge begun that day on it, and no other', () => {
    expect(
      opened(withAction(tried, READ, { ...READING, per_week: 4 }, AT)).challenges
    ).toStrictEqual([older, other])
    expect(withAction(goal, READ, READING, AT)).not.toHaveProperty('success.challenges')
  })

  test('a method begun and replaced the same day leaves nothing of its actions', () => {
    // Said that morning, of the method before
    const before = { action: READ, day: TODAY, why: 'forgot' as const }
    const first = opened(Result.succeed(withMethod({ ...goal, skips: [before] }, plan, AT)))
    const [begun] = first.method?.actions ?? []
    const mine = { action: begun?.id ?? READ, day: TODAY }
    const noted = opened(withTick(first, { ...mine, done: false, why: 'tired' }, AT))
    const left = withMethod(
      { ...noted, challenges: [older, { ...challenge, action: mine.action }] },
      { ...plan, name: 'Encore une autre' },
      AT
    )
    expect(left.skips).toStrictEqual([before])
    expect(left.challenges).toStrictEqual([older])
  })
})

describe('a value', () => {
  test('one a day, the oldest first, never a day to come', () => {
    const first = opened(withValue(goal, { day: '2026-12-20', value: 3 }, AT))
    const second = opened(withValue(first, { day: '2026-12-10', value: 2 }, AT))
    const fixed = opened(withValue(second, { day: '2026-12-20', value: 4 }, AT))
    expect(fixed.measure?.values).toStrictEqual([
      { day: '2026-12-10', value: 2 },
      { day: '2026-12-20', value: 4 },
    ])
    expect(withValue(goal, { day: '2026-12-25', value: 5 }, AT)).toStrictEqual(
      Result.fail('Un jour à venir ne se note pas.')
    )
    expect(
      withValue({ ...goal, measure: null }, { day: '2026-12-20', value: 5 }, AT)
    ).toStrictEqual(Result.fail('Cet objectif n’a pas de mesure.'))
    // Noted by mistake: taken away, the other days left
    expect(
      opened(withValue(fixed, { day: '2026-12-20', value: null }, AT)).measure?.values
    ).toStrictEqual([{ day: '2026-12-10', value: 2 }])
  })
})

describe('a new goal and its fields', () => {
  const input = { title: 'Apprendre à cuisiner', why: null, by: null, measure: null }

  test('is open, with distinct ids at one instant, never by a date already past', () => {
    const first = succeeded(createdGoal(null, input, AT))
    const second = succeeded(createdGoal(first.next, input, AT))
    expect(first.answer).toStrictEqual({
      id: instantOf(AT),
      ...input,
      state: { kind: 'open' },
      method: null,
      past: [],
      ticks: [],
    })
    expect(second.next).toHaveLength(2)
    expect(second.answer.id).not.toBe(first.answer.id)
    expect(createdGoal(null, { ...input, by: '2026-12-23' }, AT)).toStrictEqual(
      Result.fail('Cette date est déjà passée.')
    )
    expect(Result.isSuccess(createdGoal(null, { ...input, by: '2026-12-24' }, AT))).toBe(true)
  })

  test('is edited while open; a date that passed stays as it is', () => {
    const late: OpenGoal = { ...goal, by: '2026-12-01' }
    expect(succeeded(editedGoal(late, { title: 'Lire', by: '2026-12-01' }, AT))).toStrictEqual({
      ...late,
      title: 'Lire',
    })
    expect(succeeded(editedGoal(late, { obstacle: 'Mon téléphone au lit' }, AT))).toStrictEqual({
      ...late,
      obstacle: 'Mon téléphone au lit',
    })
    expect(editedGoal(late, { by: '2026-12-02' }, AT)).toStrictEqual(
      Result.fail('Cette date est déjà passée.')
    )
  })
})

describe('the forms', () => {
  const typed = (extra: Partial<TypedAction>): TypedAction => ({
    text: 'Lire dix pages',
    cue: 'après le café',
    per_week: '5',
    metric: null,
    than: '',
    dose: null,
    ...extra,
  })
  const MINUTES = { unit: ' min ', target: '45', short: '10', step: '5' }

  test.for([
    { name: 'by hand', given: {}, expected: { check: null } },
    {
      name: 'steps',
      given: { metric: 'steps', than: '8000' },
      expected: { check: { metric: 'steps', at_least: 8000 } },
    },
    {
      name: 'hours of sleep, as typed',
      given: { metric: 'sleep_h', than: '7,5' },
      expected: { check: { metric: 'sleep_h', at_least: 7.5 } },
    },
    {
      name: 'a bedtime',
      given: { metric: 'bedtime', than: ' 23:30 ' },
      expected: { check: { metric: 'bedtime', before: '23:30' } },
    },
    {
      name: 'a dose, its unit trimmed',
      given: { dose: MINUTES },
      expected: { check: null, dose: { unit: 'min', target: 45, short: 10, step: 5 } },
    },
    {
      name: 'half pages',
      given: { dose: { unit: 'pages', target: '2,5', short: '0,5', step: '0,5' } },
      expected: { check: null, dose: { unit: 'pages', target: 2.5, short: 0.5, step: 0.5 } },
    },
    {
      name: 'ten thousand steps counted by hand',
      given: { dose: { unit: 'pas', target: '10500', short: '3000', step: '500' } },
      expected: { check: null, dose: { unit: 'pas', target: 10_500, short: 3000, step: 500 } },
    },
    {
      name: 'steps, the dose typed before left out',
      given: { metric: 'steps', than: '8000', dose: MINUTES },
      expected: { check: { metric: 'steps', at_least: 8000 } },
    },
    {
      name: 'a dose without its unit',
      given: { dose: { ...MINUTES, unit: '' } },
      expected: 'Écris l’unité : min, pages.',
    },
    {
      name: 'a target of nothing',
      given: { dose: { ...MINUTES, target: '0' } },
      expected: 'Cible : un nombre, 100\u202F000 au plus.',
    },
    {
      name: 'a step that is no number',
      given: { dose: { ...MINUTES, step: 'cinq' } },
      expected: 'Pas : un nombre, 100\u202F000 au plus.',
    },
    {
      name: 'a short version over the target',
      given: { dose: { ...MINUTES, short: '45' } },
      expected: 'La version courte doit rester sous la cible.',
    },
    { name: 'no action', given: { text: ' ' }, expected: 'Écris l’action.' },
    { name: 'no cue', given: { cue: '' }, expected: 'Écris quand tu la fais : « après … ».' },
    {
      name: 'eight times a week',
      given: { per_week: '8' },
      expected: 'Fois par semaine : de 1 à 7.',
    },
    { name: 'half a time', given: { per_week: '2,5' }, expected: 'Fois par semaine : de 1 à 7.' },
    {
      name: 'a clock that is none',
      given: { metric: 'bedtime', than: '23h' },
      expected: 'Écris l’heure : 23:30.',
    },
    {
      name: 'too many steps',
      given: { metric: 'steps', than: '100001' },
      expected: 'Au moins : de 1 à 100\u202F000.',
    },
    {
      name: 'half a meal',
      given: { metric: 'meals_logged', than: '2,5' },
      expected: 'Au moins : de 1 à 4.',
    },
  ] as const)('reads an action: $name', ({ given, expected }) => {
    const result = actionTyped(typed(given))
    expect(Result.isFailure(result) ? result.failure : result.success).toStrictEqual(
      typeof expected === 'string'
        ? expected
        : { text: 'Lire dix pages', cue: 'après le café', per_week: 5, dose: null, ...expected }
    )
  })

  test.for([
    ['a bedtime', { check: { metric: 'bedtime', before: '23:30' }, dose: null }],
    ['a dose', { check: null, dose: { unit: 'pages', target: 2.5, short: 0.5, step: 0.5 } }],
  ] as const)('shows an action as typed, and reads it back: %s', ([, extra]) => {
    const action: ActionInput = {
      text: 'Lire',
      cue: 'quand l’alarme sonne',
      per_week: 5,
      ...extra,
    }
    expect(succeeded(actionTyped(typedAction(action)))).toStrictEqual(action)
  })

  test('reads a plan: an empty action left out, none at all refused', () => {
    const empty = typed({ text: '', cue: '' })
    expect(
      succeeded(planTyped({ name: ' Le soir ', actions: [empty, typed({}), empty] }))
    ).toStrictEqual({
      name: 'Le soir',
      why: null,
      actions: [
        { text: 'Lire dix pages', cue: 'après le café', per_week: 5, check: null, dose: null },
      ],
    })
    expect(planTyped({ name: 'Le soir', actions: [empty, empty] })).toStrictEqual(
      Result.fail('Écris au moins une action.')
    )
    expect(
      planTyped({ name: 'Le soir', actions: [typed({}), typed({ per_week: '0' })] })
    ).toStrictEqual(Result.fail('Action 2 : Fois par semaine : de 1 à 7.'))
    expect(planTyped({ name: '', actions: [typed({})] })).toStrictEqual(
      Result.fail('Donne un nom à ta méthode.')
    )
  })

  test('reads a goal: its measure left empty, or from a start to another target', () => {
    const fields = {
      title: 'Perdre du poids',
      why: '',
      obstacle: '',
      by: '',
      label: '',
      unit: '',
      start: '',
      target: '',
    }
    expect(succeeded(goalTyped(fields))).toStrictEqual({
      title: 'Perdre du poids',
      why: null,
      obstacle: null,
      by: null,
      measure: null,
    })
    expect(succeeded(goalTyped({ ...fields, obstacle: '  le soir, la fatigue ' })).obstacle).toBe(
      'le soir, la fatigue'
    )
    expect(
      goalTyped({ ...fields, obstacle: Arr.join(Arr.replicate('a', 1001), '') })
    ).toStrictEqual(Result.fail('1000 signes au plus.'))
    expect(
      succeeded(
        goalTyped({
          ...fields,
          by: '2027-03-01',
          label: 'Poids',
          unit: 'kg',
          start: '65',
          target: '58,5',
        })
      )
    ).toStrictEqual({
      title: 'Perdre du poids',
      why: null,
      obstacle: null,
      by: '2027-03-01',
      measure: { label: 'Poids', unit: 'kg', start: 65, target: 58.5 },
    })
    expect(goalTyped({ ...fields, label: 'Poids', start: '65', target: '65' })).toStrictEqual(
      Result.fail('Pour garder ce que tu as déjà, laisse la mesure vide.')
    )
    expect(goalTyped({ ...fields, label: 'Poids', start: '65' })).toStrictEqual(
      Result.fail('La cible est un nombre.')
    )
    expect(goalTyped({ ...fields, title: ' ' })).toStrictEqual(Result.fail('Écris ce que tu veux.'))
    expect(goalTyped({ ...fields, by: '2027-02-30' })).toStrictEqual(
      Result.fail('La date s’écrit AAAA-MM-JJ.')
    )
  })

  test('read after how many days a result is expected, from a week to a year', () => {
    expect(succeeded(resultAfterTyped(' 42 '))).toBe(42)
    expect(succeeded(resultAfterTyped('7'))).toBe(7)
    expect(succeeded(resultAfterTyped('365'))).toBe(365)
    const refused = Result.fail('Résultat attendu : de 7 à 365 jours.')
    expect(Arr.map(['', 'six', '6', '366', '30,5'], resultAfterTyped)).toStrictEqual(
      Arr.replicate(refused, 5)
    )
  })
})
