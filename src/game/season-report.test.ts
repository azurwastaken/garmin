import { Array as Arr, Option, Record as Rec, Schema, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { daysIn } from '../goals/adherence.ts'
import type { Known, Read } from '../goals/adherence.ts'
import type { Action, Goal } from '../goals/goal.ts'
import {
  DOSE,
  FIVES,
  heldWeeks,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from '../goals/testing.ts'
import { SlugSchema } from '../races/slug.ts'
import type { Progression } from '../strength/history.ts'

import type { BossReads } from './bosses.ts'
import { draftQuestion, reportOf } from './season-report.ts'
import type { SeasonReport } from './season-report.ts'
import type { Season } from './season.ts'

// The review of « Cap sur l’hiver », from Monday the 2nd of November 2026 to Sunday the 24th of January
// 2027: read the next day, a year after, or once more has happened, it says the same

const NEXT_DAY = '2027-01-25'
const A_YEAR_AFTER = '2028-01-25'
const idOf = (at: string) => instantOf(Date.parse(at))

const WINTER: Season = {
  id: idOf('2026-10-30T18:00:00Z'),
  name: 'Cap sur l’hiver',
  from: '2026-11-02',
  to: '2027-01-24',
  focus_goals: [PIANO],
  bosses: [],
  note: 'Courir léger, dormir',
  review: { written_on: NEXT_DAY, summary: 'Une bonne saison.' },
}

const NOTHING: BossReads & { readonly lifts: ReadonlyArray<Progression> } = {
  today: NEXT_DAY,
  races: [],
  goals: [],
  runs: [],
  planned: [],
  lifts: [],
}

const reported = (
  goal: Partial<Goal>,
  today = NEXT_DAY,
  {
    season = {},
    known = {},
  }: {
    readonly season?: Partial<Season>
    readonly known?: Partial<Known>
  } = {}
): SeasonReport => {
  const one: Read = { goal: pianoGoal(goal), known: knownOn(today, known) }
  return reportOf({ ...WINTER, ...season }, { ...NOTHING, today, goals: [one] })
}

describe('the review of a season', () => {
  test('is its weeks, and nothing else of a season without goals, tests nor records', () => {
    expect(reportOf(WINTER, NOTHING)).toStrictEqual({
      season: WINTER,
      weeks: 12,
      focus: [],
      held: [],
      bosses: [],
      records: [],
    })
    expect(reportOf(WINTER, { ...NOTHING, goals: null, races: null })).toMatchObject({ held: [] })
  })

  test('has how its goals in front were held, whenever it is read', () => {
    const ticks = heldWeeks([5, 4, 4, 5, 3, 4, 5, 4, 3, 4, 4, 3])
    const { focus, held } = reported({ ticks })
    expect(focus).toStrictEqual(['Apprendre le piano'])
    expect(held).toStrictEqual([
      { title: 'Apprendre le piano', unit: 'sessions', rate: { done: 48, due: 60 }, changes: [] },
    ])
    const more = { ticks: [...ticks, ...heldWeeks([7, 7], NEXT_DAY)] }
    expect(reported(more, A_YEAR_AFTER).held).toStrictEqual(held)
    // Not one of those in front
    expect(reported({ ticks }, NEXT_DAY, { season: { focus_goals: [] } })).toMatchObject({
      focus: [],
      held: [],
    })
  })

  test('names a goal of which nothing was asked, without a figure', () => {
    expect(reported({ method: null })).toMatchObject({ focus: ['Apprendre le piano'], held: [] })
  })

  test('counts sessions, days or times, by what was followed then', () => {
    const unitOf = (goal: Partial<Goal>) => Arr.map(reported(goal).held, ({ unit }) => unit)
    const pages = playing({ dose: null })
    expect(unitOf({ method: methodOf([pages]) })).toStrictEqual(['days'])
    expect(unitOf({ method: methodOf([playing(), playing({ id: SING })]) })).toStrictEqual([
      'sessions',
    ])
    expect(unitOf({ method: methodOf([playing(), { ...pages, id: SING }]) })).toStrictEqual([
      'times',
    ])
    // One action, then two
    const one = { ...methodOf([pages]), until: '2026-12-13', ended: 'replaced' as const }
    const next = { ...pages, from: '2026-12-14' }
    const two = methodOf([next, { ...next, id: SING }], { from: next.from })
    expect(unitOf({ past: [one], method: two })).toStrictEqual(['times'])
    // Without its length for a while
    const from = '2026-12-07'
    const former = [{ ...pages, until: '2026-12-06' }]
    expect(unitOf({ method: methodOf([playing({ from })], { former }) })).toStrictEqual(['days'])
    // Without it up to a day, and again from another on: what it was out of the season says nothing
    const without = (until: string, again: string) => {
      const timed = { ...playing({ from: addDays(until, 1) }), until: addDays(again, -1) }
      const method = methodOf([{ ...pages, from: again }], {
        former: [{ ...pages, until }, timed],
      })
      return unitOf({ method })
    }
    expect(without('2026-11-01', '2027-01-25')).toStrictEqual(['sessions'])
    expect(without('2026-11-02', '2027-01-25')).toStrictEqual(['days'])
    expect(without('2026-11-01', '2027-01-24')).toStrictEqual(['days'])
  })
})

describe('the change of an action', () => {
  const LUNCH = playing({ from: '2026-12-07', cue: 'après le déjeuner' })
  const COFFEE = { ...playing(), until: '2026-12-06' }
  // Six of ten on the fourteen days before the 7th of December, eight of ten on the last fourteen
  const ticks = [
    ...ticksFrom('2026-11-02', 'kkkkk.. kkkkk.. kkkkk.. kkk.... kkk....'),
    ...ticksFrom('2026-12-07', 'kkkkk.. kkkkk.. kkkkk.. kkkkk.. kkkkk.. kkkk... kkkk...'),
  ]
  const changes = (goal: Partial<Goal>, today = NEXT_DAY) =>
    Arr.flatMap(reported({ ticks, ...goal }, today).held, (held) =>
      Arr.map(held.changes, ({ before, after }) => [
        [before.cue, before.rate.done, before.rate.due],
        [after.cue, after.rate.done, after.rate.due],
      ])
    )
  const MOVED = [
    [
      ['après le café', 6, 10],
      ['après le déjeuner', 8, 10],
    ],
  ]

  test('is said over the last fourteen days of each form', () => {
    expect(changes({ method: methodOf([LUNCH], { former: [COFFEE] }) })).toStrictEqual(MOVED)
  })

  test('is the last one, of each action', () => {
    const evening = playing({ from: '2027-01-08', cue: 'le soir' })
    const former = [COFFEE, { ...LUNCH, until: '2027-01-07' }]
    // From the 25th of December to the 7th of January, ten of ten
    expect(changes({ method: methodOf([evening], { former }) })).toStrictEqual([
      [
        ['après le déjeuner', 10, 10],
        ['le soir', 8, 10],
      ],
    ])
    const both = methodOf([LUNCH, { ...LUNCH, id: SING }], {
      former: [COFFEE, { ...COFFEE, id: SING }],
    })
    expect(changes({ method: both })).toHaveLength(2)
  })

  test('does not move with what comes after the season', () => {
    const again = (from: string): Partial<Goal> => ({
      method: methodOf([playing({ from, cue: 'le soir' })], {
        former: [COFFEE, { ...LUNCH, until: addDays(from, -1) }],
      }),
    })
    expect(changes(again('2027-01-25'), '2027-03-25')).toStrictEqual(MOVED)
    expect(changes(again('2027-02-01'), '2027-03-25')).toStrictEqual(MOVED)
    expect(changes(again('2027-02-01'), A_YEAR_AFTER)).toStrictEqual(MOVED)
  })

  test('stays, whatever day no word can tell of came after it', () => {
    const days = ['2026-12-10', '2027-01-12', '2027-01-15', '2027-01-24', '2027-01-25']
    const since = (extra: Partial<Action>) =>
      Arr.map(days, (from) => {
        const now = playing({ from, cue: LUNCH.cue, ...extra })
        const moved = { ...LUNCH, until: addDays(from, -1) }
        return changes({ method: methodOf([now], { former: [COFFEE, moved] }) })
      })
    const said = Arr.map(days, () => MOVED)
    expect(since({ dose: { ...DOSE, short: 5 } })).toStrictEqual(said)
    expect(since({ dose: { ...DOSE, step: 10 } })).toStrictEqual(said)
    // Lowered once the season is over: it is told with the short version it had
    const heldBy = (method: Goal['method']) => reported({ ticks, method }, A_YEAR_AFTER).held
    const lower = { ...LUNCH, from: '2027-02-01', dose: { ...DOSE, short: 5 } }
    const former = [COFFEE, { ...LUNCH, until: '2027-01-31' }]
    expect(heldBy(methodOf([lower], { former }))).toStrictEqual(
      heldBy(methodOf([LUNCH], { former: [COFFEE] }))
    )
  })

  test('is not another check alone, each day judged by the one it had', () => {
    const over = (at_least: number) => ({
      dose: null,
      per_week: 7,
      check: { metric: 'steps' as const, at_least },
    })
    const steps = new Map(Arr.map(daysIn(WINTER), (day) => [day, 6000] as const))
    const former = [
      { ...COFFEE, ...over(8000) },
      { ...LUNCH, ...over(8000), until: '2027-01-17' },
    ]
    const method = methodOf([{ ...LUNCH, ...over(5000), from: '2027-01-18' }], { former })
    const known = { facts: new Map([['steps' as const, steps]]) }
    // Six thousand a day: none of the week before the 18th of January, all of the week from it
    expect(
      Arr.flatMap(reported({ method }, NEXT_DAY, { known }).held, ({ changes: said }) => said)
    ).toMatchObject([{ before: { rate: { done: 0 } }, after: { rate: { done: 7, due: 14 } } }])
  })

  test('has on each side all that it asked, each day judged by its own', () => {
    const sides = (goal: Partial<Goal>, known: Partial<Known> = {}) =>
      Arr.flatMap(reported(goal, NEXT_DAY, { known }).held, ({ changes: some }) => some)
    // Seven minutes a time, under a short version of ten then of five
    const minutes = Arr.map(heldWeeks(FIVES), (tick) => ({ ...tick, amount: 7 }))
    const lower = { ...LUNCH, dose: { ...DOSE, short: 5 } }
    expect(
      sides({ ticks: minutes, method: methodOf([lower], { former: [COFFEE] }) })
    ).toMatchObject([
      {
        before: { dose: { short: 10 }, check: null, rate: { done: 0, due: 10 } },
        after: { dose: { short: 5 }, check: null, rate: { done: 10, due: 10 } },
      },
    ])
    // Six thousand steps a day, eight thousand asked then five
    const [asked, since] = [
      { metric: 'steps' as const, at_least: 8000 },
      { metric: 'steps' as const, at_least: 5000 },
    ]
    const walk = { dose: null, per_week: 7 }
    const steps = Arr.map(daysIn(WINTER), (day) => [day, 6000] as const)
    expect(
      sides(
        {
          ticks: [],
          method: methodOf([{ ...LUNCH, ...walk, check: since }], {
            former: [{ ...COFFEE, ...walk, check: asked }],
          }),
        },
        { facts: new Map([['steps', new Map(steps)]]) }
      )
    ).toMatchObject([
      {
        before: { check: asked, rate: { done: 0, due: 14 } },
        after: { check: since, rate: { done: 14, due: 14 } },
      },
    ])
  })

  test('tells the side before by what it asked on the first of its days, after on its last', () => {
    const minutes = Arr.map(heldWeeks(FIVES), (tick) => ({ ...tick, amount: 7 }))
    const low = { ...DOSE, short: 5 }
    // Its short version lowered a week before the move: that week alone was held with it. The
    // fifteen minutes it asked before that fortnight are not said
    const eased = methodOf([{ ...LUNCH, dose: low }], {
      former: [
        { ...COFFEE, dose: { ...DOSE, short: 15 }, until: '2026-11-15' },
        { ...COFFEE, from: '2026-11-16', until: '2026-11-29' },
        { ...COFFEE, from: '2026-11-30', dose: low },
      ],
    })
    expect(
      Arr.flatMap(reported({ ticks: minutes, method: eased }).held, ({ changes: some }) => some)
    ).toMatchObject([
      {
        before: { dose: { short: 10 }, rate: { done: 5, due: 10 } },
        after: { dose: { short: 5 }, rate: { done: 10, due: 10 } },
      },
    ])
    // Moved, then its short version lowered alone on the 12th of January: after, the one of its
    // last day
    const lower = playing({ from: '2027-01-12', cue: LUNCH.cue, dose: low })
    const later = methodOf([lower], { former: [COFFEE, { ...LUNCH, until: '2027-01-11' }] })
    expect(
      Arr.flatMap(reported({ ticks, method: later }).held, ({ changes: some }) => some)
    ).toMatchObject([
      {
        before: { dose: { short: 10 }, rate: { done: 6, due: 10 } },
        after: { dose: { short: 5 }, rate: { done: 8, due: 10 } },
      },
    ])
  })

  test('is not said when the last form is too young, or was there before', () => {
    const late = playing({ from: '2027-01-15', cue: 'le soir' })
    const former = [COFFEE, { ...LUNCH, until: '2027-01-14' }]
    expect(changes({ method: methodOf([late], { former }) })).toStrictEqual([])
    const leftOn = (until: string) =>
      changes({
        method: methodOf([playing({ from: addDays(until, 1), cue: 'le soir' })], {
          former: [{ ...playing(), until }],
        }),
      })
    expect(leftOn('2026-11-01')).toStrictEqual([])
    expect(leftOn('2026-11-02')).toHaveLength(1)
  })

  test('of a goal closed before the last day is read on its own last one', () => {
    const method = methodOf([LUNCH], { former: [COFFEE] })
    const until = (on: string) => ({
      ticks: Arr.filter(ticks, ({ day }) => day <= on),
      state: { kind: 'reached' as const, on },
    })
    const reached = [
      [
        ['après le café', 6, 10],
        ['après le déjeuner', 10, 10],
      ],
    ]
    expect(changes({ method, ...until('2027-01-08') })).toStrictEqual(reached)
    expect(changes({ method, ...until('2027-01-08') }, A_YEAR_AFTER)).toStrictEqual(reached)
    // Closed on a Friday it did not play: from Saturday the 9th to that day, eight of ten
    expect(changes({ method, ...until('2027-01-22') })).toStrictEqual(MOVED)
    // Opened again since, with the same plan
    const from = '2027-02-03'
    const { ticks: held } = until('2027-01-08')
    const past = [{ ...method, until: '2027-01-08', ended: 'closed' as const }]
    const again = methodOf([playing({ id: SING, from })], { from })
    expect(changes({ past, method: again, ticks: held }, '2027-03-25')).toStrictEqual(reached)
  })

  test('is said of what is asked, and passes over what no words can tell apart', () => {
    const { short } = DOSE
    const lower = playing({
      from: '2027-01-08',
      cue: 'après le déjeuner',
      dose: { ...DOSE, short: short - 5 },
    })
    const moved = { ...LUNCH, until: '2027-01-07' }
    // The short version alone: the change before it is the last one told
    expect(changes({ method: methodOf([lower], { former: [COFFEE, moved] }) })).toStrictEqual(MOVED)
    expect(
      changes({ method: methodOf([lower], { former: [{ ...moved, from: '2026-10-05' }] }) })
    ).toStrictEqual([])
    // Moved before the season: the short version since is no change to tell
    const october = { ...LUNCH, from: '2026-10-26', until: '2027-01-07' }
    const coffee = { ...playing(), until: '2026-10-25' }
    const held = [...heldWeeks([5, 5, 5], '2026-10-05'), ...heldWeeks(FIVES)]
    expect(
      changes({ method: methodOf([lower], { former: [coffee, october] }), ticks: held })
    ).toStrictEqual([])
    // Typed again, with a capital or a straight apostrophe
    const bed = playing({ from: '2026-12-07', cue: 'avant d’aller au lit' })
    const typed = { ...bed, from: '2027-01-08', text: 'jouer', cue: "Avant d'aller au lit" }
    const sent = methodOf([{ ...typed, dose: { ...DOSE, short: short - 5 } }], {
      former: [COFFEE, { ...bed, until: '2027-01-07' }],
    })
    expect(changes({ method: sent })).toStrictEqual([
      [
        ['après le café', 6, 10],
        ["Avant d'aller au lit", 8, 10],
      ],
    ])
    // Tried a few days, then back to the same
    const tried = { ...LUNCH, until: '2026-12-10' }
    const back = playing({ from: '2026-12-11' })
    expect(changes({ method: methodOf([back], { former: [COFFEE, tried] }) })).toStrictEqual([])
  })

  test('is said of a length, of the times a week or of the words alone', () => {
    const only = (extra: Partial<Action>) =>
      changes({
        method: methodOf([playing({ from: '2026-12-07', ...extra })], { former: [COFFEE] }),
      }).length
    expect(only({ dose: { ...DOSE, target: 30 } })).toBe(1)
    expect(only({ dose: { ...DOSE, unit: 'pages' } })).toBe(1)
    expect(only({ dose: null })).toBe(1)
    expect(only({ per_week: 4 })).toBe(1)
    expect(only({ text: 'Jouer une étude' })).toBe(1)
    expect(only({ dose: { ...DOSE, step: 10 } })).toBe(0)
  })

  test('of a method that was replaced goes with it', () => {
    const past = [
      {
        ...methodOf([LUNCH], { former: [COFFEE] }),
        until: '2027-01-03',
        ended: 'replaced' as const,
      },
    ]
    const from = '2027-01-04'
    const method = methodOf([playing({ id: SING, from })], { from })
    expect(changes({ past, method })).toStrictEqual([])
  })
})

describe('the records of a season', () => {
  const noted = (
    days: Readonly<Record<string, number>>,
    action: Action['id'] = PLAY
  ): Goal['ticks'] => Arr.map(Rec.toEntries(days), ([day, amount]) => ({ action, day, amount }))
  const records = (goal: Partial<Goal>, today = NEXT_DAY, season: Partial<Season> = {}) =>
    reported(goal, today, { season }).records
  const title = 'Apprendre le piano'

  test('are its longest session and its best week, over an earlier one', () => {
    const days = { '2026-10-05': 60, '2027-01-24': 80, '2027-01-25': 90 }
    const best = [
      { kind: 'week', title, times: 1, minutes: 80 },
      { kind: 'longest', title, minutes: 80 },
    ]
    expect(records({ ticks: noted(days) })).toStrictEqual(best)
    expect(records({ ticks: noted(days) }, A_YEAR_AFTER)).toStrictEqual(best)
    // Reached on the season's first day, then on the eve of it
    expect(records({ ticks: noted({ '2026-10-05': 60, '2026-11-02': 80 }) })).toStrictEqual(best)
    const eve = { '2026-10-05': 60, '2026-11-01': 90, '2026-12-01': 80 }
    expect(records({ ticks: noted(eve) })).toStrictEqual([])
    // Equalled, not beaten
    expect(records({ ticks: noted({ '2026-10-05': 60, '2026-12-01': 60 }) })).toStrictEqual([])
  })

  test('count a week by its Monday, and its days up to the last of the season', () => {
    const season = { from: '2026-11-05', to: '2027-01-27' }
    const four = Rec.fromEntries(
      Arr.map(daysIn({ from: '2026-12-07', to: '2026-12-10' }), (day) => [day, 50] as const)
    )
    const three = { '2027-01-25': 60, '2027-01-26': 60, '2027-01-27': 60, '2027-01-28': 45 }
    const ticks = noted({ '2026-10-05': 30, ...four, ...three })
    expect(records({ ticks }, '2027-01-29', season)).toStrictEqual([
      { kind: 'week', title, times: 4, minutes: 200 },
      { kind: 'longest', title, minutes: 60 },
    ])
    // The season's first days are in a week begun before it
    const early = noted({ '2026-10-05': 30, '2026-11-06': 90 })
    expect(records({ ticks: early }, '2027-01-29', season)).toStrictEqual([
      { kind: 'longest', title, minutes: 90 },
    ])
  })

  test('are none of a first week nor of a first session, whatever they were', () => {
    expect(records({ ticks: noted({ '2026-11-10': 60 }) })).toStrictEqual([])
    expect(records({ ticks: noted({ '2026-11-10': 60, '2026-11-18': 70 }) })).toStrictEqual([
      { kind: 'week', title, times: 1, minutes: 70 },
      { kind: 'longest', title, minutes: 70 },
    ])
    // Counted in minutes for the first time
    const from = '2026-11-09'
    const former = [{ ...playing({ dose: null }), until: '2026-11-08' }]
    const method = methodOf([playing({ from })], { former })
    const ticks = [{ action: PLAY, day: '2026-11-03' }, ...noted({ '2026-11-10': 60 })]
    expect(records({ method, ticks })).toStrictEqual([])
  })

  test('are those of every goal, in times too, a closed one’s as well', () => {
    const method = methodOf([playing({ dose: null })])
    const ticks = heldWeeks([2, 3], '2026-11-02')
    const state = { kind: 'reached' as const, on: '2026-12-01' }
    expect(
      reported({ method, ticks, state }, NEXT_DAY, { season: { focus_goals: [] } }).records
    ).toStrictEqual([{ kind: 'week', title, times: 3, minutes: null }])
  })

  test('are then the heaviest loads, the heaviest first, up to the last day', () => {
    const lift = (name: string, loads: Readonly<Record<string, number | null>>): Progression => ({
      key: name,
      name,
      points: Arr.map(Rec.toEntries(loads), ([day, top_kg]) => ({
        day,
        activity_id: 1,
        top_kg,
        e1rm_kg: null,
        reps: 5,
        seconds: 0,
        volume_kg: 0,
        sets: 3,
      })),
    })
    const lifts = [
      lift('Tractions', { '2026-11-01': 10, '2026-11-02': 15 }),
      lift('Squat', { '2026-10-01': 80, '2027-01-24': 82.5, '2027-01-25': 85 }),
      lift('Développé', { '2026-10-01': 50, '2026-11-01': 60, '2026-12-01': 60 }),
      lift('Gainage', { '2026-10-01': null, '2026-12-01': 5 }),
    ]
    const ticks = noted({ '2026-10-05': 60, '2026-12-01': 80 })
    const goals = [{ goal: pianoGoal({ ticks }), known: knownOn(NEXT_DAY) }]
    const on = (today: string) => reportOf(WINTER, { ...NOTHING, today, goals, lifts }).records
    const best = [
      { kind: 'week', title, times: 1, minutes: 80 },
      { kind: 'longest', title, minutes: 80 },
      { kind: 'lift', title: 'Squat', kg: 82.5 },
      { kind: 'lift', title: 'Tractions', kg: 15 },
    ]
    expect(on(NEXT_DAY)).toStrictEqual(best)
    expect(on(A_YEAR_AFTER)).toStrictEqual(best)
  })
})

describe('the draft asked of Claude', () => {
  const slug = SlugSchema.make('quais-2027')
  const gone = SlugSchema.make('perdue-2027')
  const season: Season = {
    ...WINTER,
    bosses: [
      { kind: 'race', slug },
      { kind: 'race', slug: gone },
    ],
  }
  const ticks = [...heldWeeks([3], '2026-10-05'), ...heldWeeks(FIVES)]
  const one = { goal: pianoGoal({ ticks }), known: knownOn(NEXT_DAY) }
  const { text } = draftQuestion(
    reportOf(season, {
      ...NOTHING,
      goals: [one],
      races: [
        {
          _tag: 'Race',
          slug,
          name: '10 km des quais',
          date: '2027-01-03',
          km: 10,
          d_plus: 20,
          d_minus: 20,
          km_effort: 10,
          planned: false,
          predicted_s: null,
        },
      ],
      runs: [{ day: '2027-01-03', km: 10, elapsed_s: 2978 }],
    })
  )

  test('has the season’s figures and nothing else: no id, no note, no review, no race gone', () => {
    const [, figures = ''] = Str.split(text, '\n')
    const title = 'Apprendre le piano'
    expect(
      Option.getOrNull(Schema.decodeOption(Schema.fromJsonString(Schema.Unknown))(figures))
    ).toStrictEqual({
      name: 'Cap sur l’hiver',
      from: '2026-11-02',
      to: '2027-01-24',
      weeks: 12,
      goals_in_front: [title],
      held: [{ title, unit: 'sessions', rate: { done: 60, due: 60 }, changes: [] }],
      tests: [
        {
          name: '10 km des quais',
          day: '2027-01-03',
          of: { kind: 'race', km: 10 },
          prep: { state: 'counted', unit: 'runs', done: 0, asked: null },
          state: 'defeated',
          on: '2027-01-03',
          time_s: 2978,
        },
      ],
      // Three times 45 minutes in a week of October, five in the season's first
      records: [{ kind: 'week', title, times: 5, minutes: 225 }],
    })
  })
})
