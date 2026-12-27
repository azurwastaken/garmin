import { Array as Arr, Result } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'

import {
  actionTyped,
  createdGoal,
  editedGoal,
  goalTyped,
  needsBody,
  openOf,
  planTyped,
  typedAction,
  withAction,
  withMethod,
  withState,
  withTick,
  withValue,
} from './goal.ts'
import type { Action, Goal, Method, OpenGoal, Plan, TypedAction } from './goal.ts'

// A goal's changes, without I/O: its states, its methods, its ticks and values, and its forms

// 11:00 in Paris on the 24th, and a later day
const AT = Date.parse('2026-12-24T10:00:00.000Z')
const LATER = Date.parse('2027-01-05T10:00:00.000Z')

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
    ...extra,
  })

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
        : { text: 'Lire dix pages', cue: 'après le café', per_week: 5, ...expected }
    )
  })

  test('shows an action as typed, and reads it back', () => {
    const action = {
      text: 'Couché',
      cue: 'quand l’alarme sonne',
      per_week: 5,
      check: { metric: 'bedtime', before: '23:30' },
    } as const
    expect(succeeded(actionTyped(typedAction(action)))).toStrictEqual(action)
  })

  test('reads a plan: an empty action left out, none at all refused', () => {
    const empty = typed({ text: '', cue: '' })
    expect(
      succeeded(planTyped({ name: ' Le soir ', actions: [empty, typed({}), empty] }))
    ).toStrictEqual({
      name: 'Le soir',
      why: null,
      actions: [{ text: 'Lire dix pages', cue: 'après le café', per_week: 5, check: null }],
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
})
