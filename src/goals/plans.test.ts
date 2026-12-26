import { Array as Arr, Option, Result, Schema, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'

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
import type { Goal } from './goal.ts'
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
      Option.some({
        day: '2026-12-20',
        state: 'kept',
      })
    )
    expect(view.followed?.adherence.age).toBe(19)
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
  const none = (today: string): Known => ({ today, facts: new Map(), resting: new Set() })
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
    const view = goalView(goal, { today: '2026-12-24', facts: new Map(), resting: new Set() })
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
  const none = (today: string): Known => ({ today, facts: new Map(), resting: new Set() })
  const open = (one: Goal) => Result.getOrThrow(openOf(one))
  const plan = (name: string) => ({
    name,
    why: null,
    actions: [{ text: 'Lire dix pages', cue: 'après le café', per_week: 7, check: null }],
  })
  // Begun the 1st, ticked the given days
  const ticked = (...days: ReadonlyArray<number>) => {
    const created = Result.getOrThrow(
      createdGoal([], { title: 'Lire', why: null, by: null, measure: null }, at(0))
    ).answer
    const begun = withMethod(open(created), plan('A'), at(0))
    const action = begun.method?.actions[0]?.id ?? created.id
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
      actions: [{ text: 'Lire deux pages', cue: 'au lit', per_week: 7, check: null }],
    }
    const decode = Schema.decodeUnknownResult(question.answer)
    expect(Result.isSuccess(decode({ plans: [plan, plan, plan] }))).toBe(true)
    expect(Result.isFailure(decode({ plans: [plan, plan] }))).toBe(true)
    const protein = {
      ...plan,
      actions: [{ ...plan.actions[0], check: { metric: 'protein_g', at_least: 100 } }],
    }
    expect(Result.isFailure(decode({ plans: [plan, plan, protein] }))).toBe(true)
    expect(Str.includes(question.instructions, 'three methods')).toBe(true)
  })
})
