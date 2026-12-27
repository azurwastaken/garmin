import { Array as Arr, Option, Result, Schema, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { jsonSchemaOf } from '../json-schema.ts'

import { daysIn } from './adherence.ts'
import type { Known } from './adherence.ts'
import {
  createdGoal,
  METRICS,
  openOf,
  withAction,
  withMethod,
  withState,
  withTick,
} from './goal.ts'
import type { ActionInput, Goal } from './goal.ts'
import { factsSpan, goalView, planQuestion } from './plans.ts'

// A goal as the page and Claude see it: a closed one as of its last day, the methods tried with
// their share, and the question that asks for three plans

const READ = instantOf(Date.parse('2026-11-01T08:00:00.000Z'))
const NIGHT = instantOf(Date.parse('2026-12-01T08:00:00.000Z'))

const goal: Goal = {
  id: instantOf(Date.parse('2026-10-01T08:00:00.000Z')),
  title: 'Lire vingt livres',
  why: 'je dors mieux sans écran',
  by: null,
  state: { kind: 'open' },
  measure: {
    label: 'Livres finis',
    unit: 'livres',
    start: 0,
    target: 20,
    values: [{ day: '2026-12-10', value: 3 }],
  },
  method: {
    name: 'Au lit tôt',
    why: null,
    from: '2026-12-01',
    actions: [
      {
        id: NIGHT,
        from: '2026-12-01',
        text: 'Être au lit',
        cue: 'quand l’alarme sonne',
        per_week: 7,
        check: { metric: 'bedtime', before: '23:30' },
      },
    ],
    former: [],
  },
  past: [
    {
      name: 'Un chapitre chaque soir',
      why: null,
      from: '2026-11-01',
      until: '2026-11-14',
      actions: [
        {
          id: READ,
          from: '2026-11-01',
          text: 'Lire un chapitre',
          cue: 'au lit',
          per_week: 7,
          check: null,
        },
      ],
      former: [],
      ended: 'replaced',
    },
  ],
  // Days the question never carries
  ticks: Arr.map(['02', '03', '05', '07', '09', '11', '13'], (day) => ({
    action: READ,
    day: `2026-11-${day}`,
  })),
}

// In bed after 23:30 every night from the 10th but the 20th's; last night at 23:40
const known: Known = {
  today: '2026-12-24',
  facts: new Map([
    [
      'bedtime',
      new Map([
        ...Arr.map(daysIn({ from: '2026-12-10', to: '2026-12-23' }), (day) => [day, 750] as const),
        ['2026-12-20', 650],
        ['2026-12-24', 700],
      ]),
    ],
  ]),
  resting: new Set(),
  away: new Set(),
}

describe('goalView', () => {
  test('an open goal: its measure, its method followed with a verdict, the ones tried', () => {
    const view = goalView(goal, known)
    expect(view.measure?.progress).toStrictEqual({ now: 3, share: 0.15, moved: true })
    // 17-23: 1 kept of 7 due; 10-16: 0 of 7; before the 10th nothing is known
    expect(view.followed?.adherence.week).toStrictEqual({ done: 1, due: 7 })
    expect(view.followed?.adherence.month).toStrictEqual({ done: 1, due: 14 })
    expect(view.followed?.verdict).toStrictEqual({ kind: 'change', because: 'not-followed' })
    expect(view.followed?.adherence.actions[0]?.now).toBe(700)
    // Never said: neither in front nor only kept going, a result in four weeks
    expect([view.priority, view.result_after_days]).toStrictEqual([null, 28])
    // Replaced the next day: the 1st open, 2-14 counted, 8-14 3 kept of 7 due, 2-7 4 of 6
    expect(view.tried).toStrictEqual([
      {
        name: 'Un chapitre chaque soir',
        actions: ['Lire un chapitre'],
        from: '2026-11-01',
        until: '2026-11-14',
        former: [],
        share: 7 / 13,
      },
    ])
  })

  test('a closed goal as of its last day, without a verdict', () => {
    const view = goalView({ ...goal, state: { kind: 'reached', on: '2026-12-20' } }, known)
    expect(view.followed?.verdict).toBeNull()
    expect(Arr.last(view.followed?.adherence.actions[0]?.days ?? [])).toStrictEqual(
      Option.some({ day: '2026-12-20', state: 'kept', dose: null, amount: null })
    )
    expect(view.followed?.adherence.age).toBe(19)
  })

  test('a goal closed in the middle of a week: nothing after that day counts', () => {
    // In bed in time on Sunday the 20th, four days after
    const view = goalView({ ...goal, state: { kind: 'dropped', on: '2026-12-16' } }, known)
    expect(view.followed?.adherence.actions[0]?.this_week).toStrictEqual({ done: 0, due: 7 })
  })

  test('the facts from the oldest method’s first day, the ones tried included', () => {
    expect(factsSpan([goal], '2026-12-24')).toStrictEqual({ from: '2026-11-01', to: '2026-12-24' })
    expect(factsSpan([], '2026-12-24')).toStrictEqual({ from: '2026-12-24', to: '2026-12-24' })
  })
})

describe('a method tried', () => {
  // From 1 March, noon in Paris
  const dayOf = (n: number) => addDays('2026-03-01', n)
  const at = (n: number) => Date.parse(`${dayOf(n)}T11:00:00.000Z`)
  const hand = (text: string) => ({ text, cue: 'après le café', per_week: 7, check: null })
  const none = (today: string): Known => ({
    today,
    facts: new Map(),
    resting: new Set(),
    away: new Set(),
  })
  const open = (one: Goal) => Result.getOrThrow(openOf(one))
  const created = Result.getOrThrow(
    createdGoal([], { title: 'Lire', why: null, by: null, measure: null }, at(0))
  ).answer

  test('counts every form its actions had, each over its own days, and tells Claude of each', () => {
    const begun = withMethod(
      open(created),
      { name: 'A', why: null, actions: [hand('Tenue'), hand('Ratée')] },
      at(0)
    )
    const [kept = created.id, missed = created.id] = Arr.map(
      begun.method?.actions ?? [],
      (action) => action.id
    )
    // The first kept every day from the 2nd to the 21st, the second never
    const ticked = Arr.reduce(Arr.range(1, 20), begun, (one, n) =>
      Result.getOrThrow(withTick(open(one), { action: kept, day: dayOf(n), done: true }, at(n)))
    )
    // The second adapted on the 22nd, then the method replaced that same day
    const adapted = Result.getOrThrow(
      withAction(open(ticked), missed, hand('Ratée, plus facile'), at(21))
    )
    const former = [
      {
        text: 'Ratée',
        cue: 'après le café',
        per_week: 7,
        dose: null,
        from: dayOf(0),
        until: dayOf(20),
        share: 0,
      },
    ]
    const followed = goalView(adapted, none(dayOf(21)))
    expect(followed.followed?.former).toStrictEqual(former)
    const replaced = withMethod(
      open(adapted),
      { name: 'C', why: null, actions: [hand('Autre')] },
      at(21)
    )
    const view = goalView(replaced, none(dayOf(21)))
    // 20 kept of 20 due, and 0 of 20 in the form the second had: 20 of 40
    expect(view.tried).toStrictEqual([
      {
        name: 'A',
        actions: ['Tenue', 'Ratée, plus facile'],
        former,
        from: dayOf(0),
        until: dayOf(20),
        share: 0.5,
      },
    ])
    for (const asked of [followed, view]) {
      const { id: _id, state: _state, ...goal } = asked
      expect(planQuestion(goal, METRICS).text).toContain('"text": "Ratée",')
    }
  })

  test('tells Claude what has stopped the person so far', () => {
    const view = goalView(goal, { ...known, facts: new Map() })
    // A goal written before it was asked has none
    expect(view.obstacle).toBeNull()
    const { id: _id, state: _state, ...said } = view
    const asked = planQuestion({ ...said, obstacle: 'Je m’endors sur mon téléphone.' }, METRICS)
    expect(asked.text).toContain('"obstacle": "Je m’endors sur mon téléphone."')
  })
})

describe('the last day of a method tried', () => {
  const dayOf = (n: number) => addDays('2026-03-01', n)
  const at = (n: number) => Date.parse(`${dayOf(n)}T11:00:00.000Z`)
  const none = (today: string): Known => ({
    today,
    facts: new Map(),
    resting: new Set(),
    away: new Set(),
  })
  const open = (one: Goal) => Result.getOrThrow(openOf(one))
  const READING = { text: 'Lire dix pages', cue: 'après le café', per_week: 7, check: null }
  const plan = (name: string, action: ActionInput = READING) => ({
    name,
    why: null,
    actions: [action],
  })
  // A goal whose method, of one action, begins the 1st
  const begunWith = (action: ActionInput) => {
    const { answer } = Result.getOrThrow(
      createdGoal([], { title: 'Lire', why: null, by: null, measure: null }, at(0))
    )
    return withMethod(open(answer), plan('A', action), at(0))
  }
  // Begun the 1st, ticked the given days
  const ticked = (...days: ReadonlyArray<number>) => {
    const begun = begunWith(READING)
    const action = begun.method?.actions[0]?.id ?? begun.id
    return Arr.reduce(days, begun, (one, n) =>
      Result.getOrThrow(withTick(open(one), { action, day: dayOf(n), done: true }, at(n)))
    )
  }

  test('replaced: its last day was a whole one, its miss counts, its rate the one on its card', () => {
    // Kept the 2nd to the 7th, missed the 8th; the 9th, today, it shows 6 of 7
    const followed = ticked(1, 2, 3, 4, 5, 6)
    const card = goalView(followed, none(dayOf(8))).followed?.adherence.month
    expect(card).toStrictEqual({ done: 6, due: 7 })
    const replaced = withMethod(open(followed), plan('B'), at(8))
    for (const today of [dayOf(8), dayOf(9)]) {
      expect(goalView(replaced, none(today)).tried[0]?.share).toBe(6 / 7)
    }
  })

  test('replaced once its target was raised: its rate still the one on its card', () => {
    const dose = { unit: 'min', target: 45, short: 10, step: 5 }
    const studying = { ...READING, per_week: 5, dose }
    const begun = begunWith(studying)
    const id = begun.method?.actions[0]?.id ?? begun.id
    const tick = (one: Goal, n: number) =>
      Result.getOrThrow(withTick(open(one), { action: id, day: dayOf(n), done: true }, at(n)))
    // Five a week: kept the 1st to the 5th, raised on the 5th, then kept the 8th to the 12th. Counted
    // each form apart, its first four days would ask three times and the ten others seven
    const days = Arr.reduce(Arr.range(0, 3), begun, tick)
    const to = { ...studying, dose: { ...dose, target: 50 } }
    const raised = Result.getOrThrow(withAction(open(days), id, to, at(4)))
    const kept = Arr.reduce([4, 7, 8, 9, 10, 11], raised, tick)
    const card = goalView(kept, none(dayOf(14))).followed?.adherence.month
    expect(card).toStrictEqual({ done: 10, due: 10 })
    const [tried] = goalView(withMethod(open(kept), plan('B'), at(14)), none(dayOf(14))).tried
    expect(tried).toMatchObject({
      share: 1,
      // Its last target; the one before among its former forms, over its own days
      actions: ['Lire dix pages, 50 min'],
      former: [{ dose, share: 1 }],
    })
  })

  test('closed with its goal: that day was not over, open unless kept', () => {
    // Kept the 2nd to the 4th, closed the 5th before it was kept, opened again the 11th
    const closed = Result.getOrThrow(withState(ticked(1, 2, 3), 'reached', at(4)))
    expect(goalView(closed, none(dayOf(10))).followed?.adherence.month).toStrictEqual({
      done: 3,
      due: 3,
    })
    const reopened = Result.getOrThrow(withState(closed, 'open', at(10)))
    expect(goalView(reopened, none(dayOf(10))).tried[0]?.share).toBe(1)
  })
})

describe('a goal with a dose', () => {
  const STUDY = instantOf(Date.parse('2026-11-01T08:00:00.002Z'))
  const DOSE = { unit: 'min', target: 45, short: 10, step: 5 }
  const action = {
    id: STUDY,
    from: '2026-12-01',
    text: 'Étudier',
    cue: 'après le café',
    per_week: 7,
    check: null,
    dose: DOSE,
  }
  // Every day of the last four weeks, 45 minutes but on the 20th, ten; two more under a target of 30
  // before the 1st. The measure where it was
  const studied: Goal = {
    ...goal,
    measure: {
      label: 'Chapitres lus',
      unit: '',
      start: 0,
      target: 12,
      values: [
        { day: '2026-10-30', value: 3 },
        { day: '2026-12-10', value: 3 },
      ],
    },
    method: {
      name: 'Une séance par jour',
      why: null,
      from: '2026-11-01',
      actions: [action],
      former: [
        { ...action, from: '2026-11-01', until: '2026-11-30', dose: { ...DOSE, target: 30 } },
      ],
    },
    past: [],
    ticks: Arr.map(daysIn({ from: '2026-11-26', to: '2026-12-23' }), (day) => ({
      action: STUDY,
      day,
      amount: day === '2026-12-20' ? 10 : 45,
    })),
  }

  test('waits for its result as long as it was told to', () => {
    const verdictOf = (one: Goal) => goalView(one, known).followed?.verdict
    expect(verdictOf(studied)).toStrictEqual({ kind: 'change', because: 'no-result' })
    expect(verdictOf({ ...studied, result_after_days: 90 })).toStrictEqual({ kind: 'keep' })
  })

  test('proposes a step up while the method holds, and none to a goal closed or only kept going', () => {
    const proposed = (change: Partial<Goal>) =>
      goalView({ ...studied, result_after_days: 90, ...change }, known).followed?.advice
    const up = { action: STUDY, way: 'up', to: 50, whole: { done: 13, due: 14 } }
    expect(proposed({})).toStrictEqual(up)
    expect(proposed({ priority: 'focus' })).toStrictEqual(up)
    expect(proposed({ priority: 'maintain' })).toBeNull()
    expect(proposed({ state: { kind: 'reached', on: '2026-12-24' } })).toBeNull()
    // Followed without a result: the method is what changes, not its dose
    expect(proposed({ result_after_days: 28 })).toBeNull()
  })

  test('proposes one step at a time, the one down first', () => {
    // Beside it, another action held by its short version alone
    const short = { ...action, id: READ, text: 'Revoir', from: '2026-12-01' }
    const both: Goal = {
      ...studied,
      result_after_days: 90,
      method: studied.method && { ...studied.method, actions: [action, short] },
      ticks: [
        ...studied.ticks,
        ...Arr.map(daysIn({ from: '2026-12-01', to: '2026-12-23' }), (day) => ({
          action: READ,
          day,
          amount: 10,
        })),
      ],
    }
    expect(goalView(both, known).followed).toMatchObject({
      verdict: { kind: 'keep' },
      advice: { action: READ, way: 'down', to: 40, whole: { done: 0, due: 14 } },
    })
  })

  test('tells Claude the dose and its amounts, now and before, never a day’s', () => {
    const { id: _id, state: _state, ...said } = goalView(studied, known)
    const { text, instructions } = planQuestion(said, METRICS)
    const asked = Schema.decodeResult(Schema.fromJsonString(Schema.Unknown))(
      Str.slice(Option.getOrElse(Str.indexOf('{')(text), () => 0))(text)
    )
    expect(Result.getOrThrow(asked)).toMatchObject({
      followed: {
        actions: [
          {
            dose: DOSE,
            last_7_days: { done: 7, due: 7 },
            // Five times 45 and ten, today still to come; seven times 45 asked
            volume_7_days: { done: 235, due: 315, unit: 'min' },
          },
        ],
        former: [{ text: 'Étudier', dose: { target: 30 } }],
      },
    })
    expect(text).not.toContain('"amount"')
    expect(instructions).toContain('dose')
  })
})

describe('planQuestion', () => {
  const { id: _id, state: _state, ...asked } = goalView(goal, known)
  const question = planQuestion(asked, ['steps', 'sleep_h', 'bedtime', 'active_min'])

  test('sends the goal, the measure, the method followed and the ones tried, never a single day', () => {
    expect(question.files).toStrictEqual([])
    for (const said of [
      'Lire vingt livres',
      'je dors mieux sans écran',
      'Un chapitre chaque soir',
      '2026-11-14',
      '"share"',
      '2026-12-10',
    ]) {
      expect(question.text).toContain(said)
    }
    // A tick's day, a day's state, a value of one day
    for (const unsaid of ['2026-11-13', '"state"', '"kept"', '"now"']) {
      expect(question.text).not.toContain(unsaid)
    }
  })

  test('offers the metrics of the parts on, and holds Claude to three plans of them', () => {
    expect(question.instructions).toContain('bedtime:')
    expect(question.instructions).not.toContain('protein_g')
    const plan = {
      name: 'Le livre sur l’oreiller',
      why: null,
      actions: [{ text: 'Lire deux pages', cue: 'au lit', per_week: 7, check: null, dose: null }],
    }
    const decode = Schema.decodeUnknownResult(question.answer)
    expect(Result.isSuccess(decode({ plans: [plan, plan, plan] }))).toBe(true)
    expect(Result.isFailure(decode({ plans: [plan, plan] }))).toBe(true)
    const protein = {
      ...plan,
      actions: [{ ...plan.actions[0], check: { metric: 'protein_g', at_least: 100 } }],
    }
    expect(Result.isFailure(decode({ plans: [plan, plan, protein] }))).toBe(true)
    // A dose for one ticked by hand; with a check it could not be started
    const DOSE = { unit: 'pages', target: 10, short: 2, step: 2 }
    const dosed = { ...plan, actions: [{ ...plan.actions[0], dose: DOSE }] }
    expect(Result.isSuccess(decode({ plans: [plan, plan, dosed] }))).toBe(true)
    const both = {
      ...plan,
      actions: [{ ...plan.actions[0], dose: DOSE, check: { metric: 'steps', at_least: 8000 } }],
    }
    expect(Result.isFailure(decode({ plans: [plan, plan, both] }))).toBe(true)
    expect(Str.includes(question.instructions, 'three methods')).toBe(true)
  })

  test('says in the schema it is held to that a check goes without a dose', () => {
    expect(jsonSchemaOf(question.answer)).toMatchObject({
      properties: {
        plans: {
          items: {
            properties: {
              actions: {
                items: {
                  anyOf: [
                    { properties: { dose: { type: 'null' } } },
                    { properties: { check: { type: 'null' } } },
                  ],
                },
              },
            },
          },
        },
      },
    })
  })
})
