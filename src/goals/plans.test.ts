import { Array as Arr, Option, Result, Schema, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'

import { daysIn } from './adherence.ts'
import type { Known } from './adherence.ts'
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
    // As of its last day: the 1st and the 14th open, 2-13 counted, 7-13 4 kept of 7 due, 2-6 3 of 5
    expect(view.tried).toStrictEqual([
      {
        name: 'Un chapitre chaque soir',
        actions: ['Lire un chapitre'],
        from: '2026-11-01',
        until: '2026-11-14',
        share: 7 / 12,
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
