import { Array as Arr, Option, Record as Rec, Result, Schema, String as Str } from 'effect'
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
import type { ActionInput, Form, Goal } from './goal.ts'
import {
  acceptedLever,
  adaptQuestion,
  factsSpan,
  goalViews,
  lastDaysOf,
  planQuestion,
  variantAsked,
} from './plans.ts'
import {
  DOSE,
  goalView,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from './testing.ts'

// A goal as the page and Claude see it: a closed one as of its last day, the methods tried with
// their share, and the question that asks for three plans

const READ = instantOf(Date.parse('2026-11-01T08:00:00.000Z'))
const NIGHT = instantOf(Date.parse('2026-12-01T08:00:00.000Z'))

// A second goal beside the piano, and its action
const LIST = instantOf(Date.parse('2026-10-06T08:00:00.000Z'))
const READING = instantOf(Date.parse('2026-10-06T08:00:00.001Z'))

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
  away: new Map(),
  hard: new Map(),
}

// What leaves for Claude, read back from its question
const sentIn = (text: string) =>
  Result.getOrThrow(
    Schema.decodeResult(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)))(
      Str.slice(Option.getOrElse(Str.indexOf('{')(text), () => 0))(text)
    )
  )

describe('goalView', () => {
  test('an open goal: its measure, its method followed with a verdict, the ones tried', () => {
    const view = goalView(goal, known)
    expect(view.measure?.progress).toStrictEqual({ now: 3, share: 0.15, moved: true })
    // 17-23: 1 kept of 7 due; 10-16: 0 of 7; before the 10th nothing is known
    expect(view.followed?.adherence.week).toStrictEqual({ done: 1, due: 7 })
    expect(view.followed?.adherence.month).toStrictEqual({ done: 1, due: 14 })
    expect(view.followed?.verdict).toStrictEqual({ kind: 'change', because: 'not-followed' })
    expect(view.followed?.adherence.actions[0]?.now).toBe(700)
    // Never said: neither in front nor only kept going, a result in four weeks, no step written
    expect([view.priority, view.result_after_days]).toStrictEqual([null, 28])
    expect([view.milestones, view.next_step, view.pace]).toStrictEqual([[], null, null])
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
    expect(view.followed?.adherence.actions[0]?.this_week.rate).toStrictEqual({ done: 0, due: 7 })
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
    away: new Map(),
    hard: new Map(),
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
    const shared = { cue: 'après le café', per_week: 7, dose: null }
    const missedForm = {
      ...shared,
      action: missed,
      text: 'Ratée',
      from: dayOf(0),
      until: dayOf(20),
      share: 0,
      last: { from: dayOf(7), to: dayOf(20), rate: { done: 0, due: 14 } },
    }
    const followed = goalView(adapted, none(dayOf(21)))
    // Every form, the present ones too, action by action
    expect(followed.followed?.forms).toStrictEqual([
      {
        ...shared,
        action: kept,
        text: 'Tenue',
        from: dayOf(0),
        until: null,
        share: 1,
        last: { from: dayOf(7), to: dayOf(20), rate: { done: 14, due: 14 } },
      },
      missedForm,
      {
        ...shared,
        action: missed,
        text: 'Ratée, plus facile',
        from: dayOf(21),
        until: null,
        share: null,
        last: null,
      },
    ])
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
        former: [missedForm],
        from: dayOf(0),
        until: dayOf(20),
        share: 0.5,
      },
    ])
    for (const asked of [followed, view]) {
      const { id: _id, state: _state, ...goal } = asked
      const { text } = planQuestion(goal, METRICS)
      expect(text).toContain('"text": "Ratée",')
      // The present one is told with its rates, no form with its last two weeks
      expect(Str.split('"text": "Ratée, plus facile"')(text).length).toBe(
        asked === followed ? 2 : 1
      )
      expect(text).not.toContain('"last"')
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
    away: new Map(),
    hard: new Map(),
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

  test('adapted: the last day of the form before was a whole one, its miss counts', () => {
    // Kept the 2nd to the 7th, missed the 8th, adapted the 9th
    const followed = ticked(1, 2, 3, 4, 5, 6)
    const action = followed.method?.actions[0]?.id ?? followed.id
    const to = { ...READING, cue: 'au lit' }
    const adapted = Result.getOrThrow(withAction(open(followed), action, to, at(8)))
    expect(goalView(adapted, none(dayOf(8))).followed?.forms[0]?.share).toBe(6 / 7)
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
      goalView({ ...studied, result_after_days: 90, ...change }, known).followed?.nudge
    const step = { action: STUDY, way: 'up', to: 50, whole: { done: 13, due: 14 } }
    expect(proposed({})).toStrictEqual({ kind: 'step', step })
    expect(proposed({ priority: 'focus' })).toStrictEqual({ kind: 'step', step })
    expect(proposed({ priority: 'maintain' })).toBeNull()
    expect(proposed({ state: { kind: 'reached', on: '2026-12-24' } })).toBeNull()
    // Followed without a result: the method is what changes, not its dose
    expect(proposed({ result_after_days: 28 })).toBeNull()
  })

  test('proposes one step at a time, the one down first', () => {
    // Beside it, another action held by its short version alone; only kept going, no lever comes first
    const short = { ...action, id: READ, text: 'Revoir', from: '2026-12-01' }
    const both: Goal = {
      ...studied,
      priority: 'maintain',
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
      nudge: {
        kind: 'step',
        step: { action: READ, way: 'down', to: 40, whole: { done: 0, due: 14 } },
      },
    })
  })

  test('tells Claude the dose and its amounts, now and before, never a day’s', () => {
    const { id: _id, state: _state, ...said } = goalView(studied, known)
    const { text, instructions } = planQuestion(said, METRICS)
    expect(sentIn(text)).toMatchObject({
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

describe('the forms of an action, side by side', () => {
  // After the coffee for 27 days, then at forty minutes for twelve, in the evening since the 11th
  const evening = playing({ from: '2026-12-11', cue: 'le soir' })
  const method = methodOf([evening], {
    from: '2026-11-02',
    former: [
      { ...playing({ from: '2026-11-02' }), until: '2026-11-28' },
      {
        ...playing({ from: '2026-11-29', dose: { ...DOSE, target: 40 } }),
        until: '2026-12-10',
      },
    ],
  })
  const ticks = [
    ...ticksFrom('2026-11-15', 'kk..... kkkkkk.'),
    // Chosen on the evening of the 11th: nothing that day
    ...ticksFrom('2026-12-11', '.kkkk.. kkkk...'),
  ]
  const formsOn = (today: string, more: Partial<Known> = {}) =>
    goalView(pianoGoal({ method, ticks }), knownOn(today, more)).followed?.forms ?? []

  test('over their last fourteen whole days, the first one of a form included', () => {
    expect(
      Arr.map(formsOn('2026-12-25'), ({ cue, until, last }) => ({ cue, until, last }))
    ).toStrictEqual([
      {
        cue: 'après le café',
        until: '2026-11-28',
        // Two then six: eight of ten, not two of five and five of five
        last: { from: '2026-11-15', to: '2026-11-28', rate: { done: 8, due: 10 } },
      },
      // Twelve days say less than fourteen, though the run is older
      { cue: 'après le café', until: '2026-12-10', last: null },
      {
        cue: 'le soir',
        until: null,
        last: { from: '2026-12-11', to: '2026-12-24', rate: { done: 8, due: 10 } },
      },
    ])
    // Thirteen whole days of the present one: today is not over
    expect(formsOn('2026-12-24')[2]?.last).toBeNull()
  })

  test('nothing of the night before a form was chosen', () => {
    // In bed by eleven every night, asked from the 7th of December, a fortnight and no more
    const night = (from: string, before: string) =>
      playing({ from, per_week: 7, dose: null, check: { metric: 'bedtime', before } })
    const nights = daysIn({ from: '2026-11-23', to: '2026-12-21' })
    const facts = new Map([
      ['bedtime', new Map(Arr.map(nights, (day) => [day, 600] as const))],
    ] as const)
    const former = [{ ...night('2026-11-23', '22:45'), until: '2026-12-06' }]
    const bed = methodOf([night('2026-12-07', '23:00')], { from: '2026-11-23', former })
    const seen = goalView(pianoGoal({ method: bed }), knownOn('2026-12-21', { facts }))
    expect(seen.followed?.forms[1]).toMatchObject({
      share: 1,
      last: { rate: { done: 13, due: 13 } },
    })
  })

  test('its first day read by the form of that day, forms read as one or not', () => {
    const nights = daysIn({ from: '2026-12-07', to: '2026-12-21' })
    const known = knownOn('2026-12-21', {
      facts: new Map([['bedtime', new Map(Arr.map(nights, (day) => [day, 600] as const))]]),
    })
    const read = playing({
      from: '2026-12-07',
      per_week: 7,
      dose: null,
      check: { metric: 'bedtime', before: '23:00' },
    })
    const ticked = playing({ from: '2026-12-14', per_week: 7, dose: null })
    const last = (forms: Arr.NonEmptyReadonlyArray<Form>, ticks: Goal['ticks'] = []) =>
      lastDaysOf(forms, ticks, known)?.rate
    // Read from the nights, then ticked: the night to the first day was over before it was chosen
    expect(
      last(
        [
          { action: read, since: '2026-12-07', until: '2026-12-13' },
          { action: ticked, since: '2026-12-14', until: null },
        ],
        ticksFrom('2026-12-14', 'kkkkkkk')
      )
    ).toStrictEqual({ done: 13, due: 13 })
    // Ticked, then read: the first day gone by undone was asked for
    expect(
      last([
        { action: { ...ticked, from: '2026-12-07' }, since: '2026-12-07', until: '2026-12-07' },
        { action: { ...read, from: '2026-12-08' }, since: '2026-12-08', until: null },
      ])
    ).toStrictEqual({ done: 12, due: 13 })
  })

  test('nothing of two weeks nobody can tell', () => {
    const bed = daysIn({ from: '2026-11-15', to: '2026-11-28' })
    const week = Arr.drop(bed, 7)
    // One in bed or away: the other alone
    const other = { done: 2, due: 5 }
    expect(formsOn('2026-12-25', { resting: new Set(week) })[0]?.last?.rate).toStrictEqual(other)
    const away = new Map(Arr.map(week, (day) => [day, 'travel'] as const))
    expect(formsOn('2026-12-25', { away })[0]?.last?.rate).toStrictEqual(other)
    const none = pianoGoal({ method })
    const known = knownOn('2026-12-25', { resting: new Set(bed) })
    expect(goalView(none, known).followed?.forms[0]?.last).toBeNull()
  })
})

describe('what a goal’s card has besides', () => {
  test('its milestones, its next step and where its pace leads', () => {
    const milestones = [{ id: SING, text: 'La première page', by: '2027-02-01', done: null }]
    const view = goalView(
      pianoGoal({
        by: '2027-06-30',
        milestones,
        next_step: 'Relire la page deux.',
        ticks: ticksFrom('2026-11-26', 'kk.s... kk.s... kk.s... kk.s...'),
      }),
      knownOn('2026-12-24')
    )
    expect(view).toMatchObject({
      milestones,
      next_step: 'Relire la page deux.',
      pace: { kind: 'volume', amount: 2685.71, unit: 'min' },
    })
  })
})

describe('a holiday between two steady rhythms', () => {
  // Four of five every week at the piano, then two weeks away with nothing done, home on Monday the
  // 30th of November
  const HOME = '2026-11-30'
  const trip = daysIn({ from: '2026-11-16', to: '2026-11-29' })
  const away = new Map(Arr.map(trip, (day) => [day, 'holiday'] as const))
  const nudgeOn = (today: string, extra: Partial<Goal>) =>
    goalView(pianoGoal(extra), knownOn(today, { away })).followed?.nudge ?? null
  const before = ticksFrom('2026-10-05', 'kkkk... kkkk... kkkk... kkkk... kkkk... kkkk...')

  test('no first step to choose on the return', () => {
    const milestones = [{ id: SING, text: 'La première page', by: '2027-02-01', done: null }]
    const ticks = [...before, ...ticksFrom(HOME, 'kk')]
    expect(nudgeOn('2026-12-01', { ticks, milestones })).toBeNull()
    // The same two days after two weeks at home with nothing done
    const known = knownOn('2026-12-01')
    expect(goalView(pianoGoal({ ticks, milestones }), known).followed?.nudge).toMatchObject({
      lever: { kind: 'define_next_step' },
    })
  })

  test('no other goal to put aside: nothing was missed at home', () => {
    const rows = [
      [PIANO, PLAY, 5, 'kkkk...'],
      [LIST, READING, 2, 'kk.....'],
    ] as const
    const kindsOn = (today: string, more: Partial<Known>) => {
      const goals = Arr.map(rows, ([id, action, per_week, week]) =>
        pianoGoal({
          id,
          priority: 'focus',
          method: methodOf([playing({ id: action, per_week })]),
          ticks: Arr.filter(
            [
              ...ticksFrom('2026-10-05', Str.repeat(6)(week), action),
              ...ticksFrom(HOME, Str.repeat(2)(week), action),
            ],
            ({ day }) => day <= today
          ),
        })
      )
      return Arr.map(
        goalViews(goals, () => knownOn(today, more)),
        ({ followed }) => (followed?.nudge?.kind === 'lever' ? followed.nudge.lever.kind : null)
      )
    }
    const back = daysIn({ from: HOME, to: addDays(HOME, 13) })
    const said = (more: Partial<Known>) =>
      Arr.filter(back, (today) => Arr.contains(kindsOn(today, more), 'narrow_focus'))
    expect(said({ away })).toStrictEqual([])
    // Two weeks at home with nothing done, and it is said, until the week holds again
    expect(said({})).toStrictEqual(['2026-11-30', '2026-12-01', '2026-12-02'])
  })

  test('no rhythm found again two weeks later: it was never lost', () => {
    const ticks = [...before, ...ticksFrom(HOME, 'kkkk... kkkk... k')]
    const challenges = [
      { id: SING, action: PLAY, lever: 'anchor_cue', idea: 'Prépare tout la veille.', from: HOME },
    ]
    expect(nudgeOn('2026-12-15', { ticks, challenges })?.kind).not.toBe('comeback')
    const known = knownOn('2026-12-15')
    expect(goalView(pianoGoal({ ticks, challenges }), known).followed?.nudge?.kind).toBe('comeback')
  })
})

describe('a proposal', () => {
  // As of Thursday the 24th of December: twice a week at the piano of the five asked for, 45 minutes a
  // time, and three hours of reading asked beside it, all held
  const TODAY = '2026-12-24'
  const piano = (extra: Partial<Goal> = {}) =>
    pianoGoal({
      priority: 'focus',
      ticks: ticksFrom('2026-11-23', 'kk..... kk..... kk..... kk..... kk.....'),
      ...extra,
    })
  const reading = pianoGoal({
    id: LIST,
    title: 'Lire vingt livres',
    priority: 'focus',
    method: methodOf([playing({ id: READING, text: 'Lire', per_week: 4 })]),
    ticks: ticksFrom('2026-11-23', 'kkkk... kkkk... kkkk... kkkk... kkk....', READING),
  })
  const knownOf = () => knownOn(TODAY)
  const nudgeOf = (goals: ReadonlyArray<Goal>) =>
    Arr.map(goalViews(goals, knownOf), ({ followed }) => followed?.nudge ?? null)

  test('reads the goals together: what one asks is said of the other', () => {
    expect(nudgeOf([piano(), reading])).toMatchObject([
      {
        kind: 'lever',
        lever: { kind: 'narrow_focus', change: { of: 'goal', id: LIST, priority: 'maintain' } },
      },
      { kind: 'step', step: { way: 'up' } },
    ])
    expect(nudgeOf([piano()])).toStrictEqual([null])
  })

  const said: Goal['skips'] = Arr.map(['2026-12-09', '2026-12-10', '2026-12-16'], (day) => ({
    action: PLAY,
    day,
    why: 'no_time',
  }))
  const busy = piano({ skips: said })
  const READ_THEN = { action: PLAY, lever: 'move_slot', idea: 'Essaie après le déjeuner.' }
  const accepted = (
    goals: ReadonlyArray<Goal>,
    asked: Partial<typeof READ_THEN> = {},
    id = PIANO
  ) => acceptedLever(goals, knownOf, id, { ...READ_THEN, ...asked })
  const CHANGED = Result.fail('Cette proposition a changé. Relis-la avant de lancer le défi.')

  test('waits behind the question of a lost week, there for /semaine', () => {
    const lost = piano({
      skips: said,
      ticks: ticksFrom('2026-11-23', 'kk..... kk..... kk..... kk.....'),
    })
    const [view] = goalViews([lost], knownOf)
    expect(view?.followed).toMatchObject({ nudge: { kind: 'ask' }, lever: { kind: 'move_slot' } })
    // Nothing to try on a day in bed, nor of a goal only kept going
    const leverWith = (extra: Partial<Goal>, known: Partial<Known> = {}) =>
      goalView({ ...lost, ...extra }, knownOn(TODAY, known)).followed?.lever
    expect(leverWith({ priority: 'maintain' })).toBeNull()
    expect(leverWith({}, { resting: new Set([TODAY]) })).toBeNull()
  })

  test('is accepted as it was read, worked out again', () => {
    expect(Result.getOrThrow(accepted([busy, reading]))).toMatchObject({
      kind: 'move_slot',
      action: PLAY,
      change: { of: 'action', to: { cue: 'après le déjeuner', per_week: 5, dose: DOSE } },
    })
    // One that is read of the two goals together
    const idea = 'Passe «\u00A0Lire vingt livres\u00A0» en entretien.'
    const aside = accepted([piano(), reading], { lever: 'narrow_focus', idea })
    expect(Result.getOrThrow(aside)).toMatchObject({ change: { of: 'goal', id: LIST } })
  })

  test('comes back when most of its seven days were spent in bed', () => {
    const skips = Arr.map(['2026-12-09', '2026-12-10', '2026-12-11'], (day) => ({
      action: PLAY,
      day,
      why: 'no_time' as const,
    }))
    const tried = piano({ skips, challenges: [{ id: SING, ...READ_THEN, from: '2026-12-14' }] })
    const nudgeWith = (more: Partial<Known>) =>
      goalView(tried, knownOn(TODAY, more)).followed?.nudge
    expect(nudgeWith({})).toMatchObject({ kind: 'challenge', challenge: { state: 'expired' } })
    const resting = new Set(daysIn({ from: '2026-12-16', to: '2026-12-19' }))
    expect(nudgeWith({ resting })).toMatchObject({ kind: 'lever', lever: { kind: 'move_slot' } })
  })

  test('is refused once it is another one, or none', () => {
    expect(accepted([busy], { idea: 'Essaie après le dîner.' })).toStrictEqual(CHANGED)
    expect(accepted([busy], { lever: 'cut_dose' })).toStrictEqual(CHANGED)
    expect(accepted([busy], { action: SING })).toStrictEqual(CHANGED)
    // Said of the piano: another lever comes first now, or nothing does any more
    expect(accepted([piano(), reading])).toStrictEqual(CHANGED)
    expect(accepted([piano()])).toStrictEqual(CHANGED)
    // Its week lost meanwhile, the question comes first
    const lost = piano({
      skips: said,
      ticks: ticksFrom('2026-11-23', 'kk..... kk..... kk..... kk.....'),
    })
    expect(accepted([lost])).toStrictEqual(CHANGED)
  })

  test('is refused of a goal closed or gone', () => {
    const closed = piano({ skips: said, state: { kind: 'dropped', on: TODAY } })
    expect(accepted([closed])).toStrictEqual(
      Result.fail('Cet objectif est terminé. Rouvre-le d’abord.')
    )
    expect(accepted([busy], {}, SING)).toStrictEqual(Result.fail('Cet objectif n’existe plus.'))
  })

  describe('three variants of an action, asked of Claude', () => {
    const asking = (goals: ReadonlyArray<Goal>, action = PLAY) =>
      variantAsked(goals, knownOf, PIANO, action)
    const lost = piano({
      skips: said,
      next_step: 'Relire la page deux.',
      ticks: ticksFrom('2026-11-23', 'kk..... kk..... kk..... kk.....'),
    })

    test('with the causes counted and the lever, even while the question comes first', () => {
      const asked = Result.getOrThrow(asking([lost]))
      expect(asked).toMatchObject({
        action: { id: PLAY, cue: 'après le café' },
        causes: [{ why: 'no_time', times: 3 }],
        lever: { kind: 'move_slot' },
      })
      const { text } = adaptQuestion(asked, METRICS)
      for (const sent of [
        '"next_step": "Relire la page deux."',
        '"why": "no_time"',
        '"times": 3',
        'Trois fois en 28 jours, tu as manqué de temps.',
        '"cue": "après le café"',
        'Apprendre le piano',
      ]) {
        expect(text).toContain(sent)
      }
      // What is sent for three plans, then what the note beside the button names, and no more
      expect(Arr.join(Rec.keys(sentIn(text)), ' ')).toBe(
        'goal measure followed tried next_step action causes lever'
      )
      // Never the day of a session or of a skip, nor an id
      for (const kept of ['2026-12-16', '2026-12-14', '"id"', PLAY]) {
        expect(text).not.toContain(kept)
      }
    })

    test('never with the title of another goal, though it is what to try', () => {
      const asked = Result.getOrThrow(asking([piano(), reading]))
      expect(adaptQuestion(asked, METRICS).text).not.toContain(reading.title)
    })

    test('not of a goal closed', () => {
      const state = { kind: 'dropped', on: TODAY } as const
      expect(Result.isFailure(asking([piano({ state })]))).toBe(true)
    })

    test('without the lever of another action, nor of one that is gone', () => {
      const both = methodOf([playing(), playing({ id: SING, text: 'Chanter', per_week: 1 })])
      const [play, sing] = [
        asking([piano({ skips: said, method: both })]),
        asking([piano({ skips: said, method: both })], SING),
      ]
      expect(Result.getOrThrow(play).lever?.kind).toBe('move_slot')
      expect(Result.getOrThrow(sing)).toMatchObject({ lever: null, causes: [] })
      expect(asking([busy], SING)).toStrictEqual(
        Result.fail('Cette action n’est plus dans la méthode suivie.')
      )
    })

    test('holds Claude to three of them, each an action it could propose and its reason', () => {
      const question = adaptQuestion(Result.getOrThrow(asking([busy])), ['steps'])
      const decode = Schema.decodeUnknownResult(question.answer)
      const variant = {
        to: { text: 'Jouer', cue: 'au réveil', per_week: 5, check: null, dose: DOSE },
        why: 'Le matin est libre.',
      }
      expect(Result.isSuccess(decode({ variants: [variant, variant, variant] }))).toBe(true)
      expect(Result.isFailure(decode({ variants: [variant, variant] }))).toBe(true)
      const metered = {
        ...variant,
        to: { ...variant.to, check: { metric: 'steps', at_least: 8000 } },
      }
      expect(Result.isFailure(decode({ variants: [variant, variant, metered] }))).toBe(true)
      expect(question.instructions).toContain('three variants')
      expect(question.instructions).toContain('steps:')
      expect(question.instructions).not.toContain('protein_g')
    })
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
    // Nothing else the person wrote: neither its milestones nor its next step
    const { goal: first, ...rest } = sentIn(question.text)
    expect(first).toStrictEqual({ title: goal.title, why: goal.why, obstacle: null, by: null })
    expect(Rec.keys(rest)).toStrictEqual(['measure', 'followed', 'tried'])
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
