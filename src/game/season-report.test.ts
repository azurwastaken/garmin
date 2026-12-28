import { Array as Arr, Record as Rec } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { daysIn } from '../goals/adherence.ts'
import type { Known, Read } from '../goals/adherence.ts'
import type { Action, Goal } from '../goals/goal.ts'
import {
  DOSE,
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

// The times held in each week, from its Monday on
const heldWeeks = (
  counts: ReadonlyArray<number>,
  first = WINTER.from,
  action = PLAY
): Goal['ticks'] =>
  Arr.flatMap(counts, (count, week) =>
    Arr.flatMap(daysIn({ from: first, to: addDays(first, 6) }), (day, index) =>
      index < count ? [{ action, day: addDays(day, 7 * week) }] : []
    )
  )
const FIVES = Arr.replicate(5, 12)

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
    // Without its length for a while
    const from = '2026-12-07'
    const former = [{ ...pages, until: '2026-12-06' }]
    expect(unitOf({ method: methodOf([playing({ from })], { former }) })).toStrictEqual(['days'])
    // It had none before the season, it has none since
    const past = [{ ...pages, until: '2026-10-31' }]
    const session = methodOf([playing({ from: '2026-11-01' })], { former: past })
    expect(unitOf({ method: session })).toStrictEqual(['sessions'])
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
    const days = ['2026-12-10', '2027-01-12', '2027-01-15', '2027-01-22', '2027-01-25']
    const since = (extra: Partial<Action>) =>
      Arr.map(days, (from) => {
        const now = playing({ from, cue: LUNCH.cue, ...extra })
        const moved = { ...LUNCH, until: addDays(from, -1) }
        return changes({ method: methodOf([now], { former: [COFFEE, moved] }) })
      })
    const said = Arr.map(days, () => MOVED)
    expect(since({ dose: { ...DOSE, short: 5 } })).toStrictEqual(said)
    expect(since({ dose: { ...DOSE, step: 10 } })).toStrictEqual(said)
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

  test('is not said when the last form is too young, or was there before', () => {
    const late = playing({ from: '2027-01-15', cue: 'le soir' })
    const former = [COFFEE, { ...LUNCH, until: '2027-01-14' }]
    expect(changes({ method: methodOf([late], { former }) })).toStrictEqual([])
    const october = playing({ from: '2026-10-26', cue: 'le soir' })
    const coffee = { ...playing(), until: '2026-10-25' }
    const held = [...heldWeeks([5, 5, 5], '2026-10-05'), ...heldWeeks(FIVES)]
    expect(
      changes({ method: methodOf([october], { former: [coffee] }), ticks: held })
    ).toStrictEqual([])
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
    const days = { '2026-10-05': 60, '2027-01-12': 80, '2027-01-25': 90 }
    const best = [
      { kind: 'week', title, times: 1, minutes: 80 },
      { kind: 'longest', title, minutes: 80 },
    ]
    expect(records({ ticks: noted(days) })).toStrictEqual(best)
    expect(records({ ticks: noted(days) }, A_YEAR_AFTER)).toStrictEqual(best)
    // Its best was before the season
    expect(records({ ticks: noted({ '2026-10-05': 60, '2026-12-01': 50 }) })).toStrictEqual([])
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

  test('are the heaviest loads, the heaviest first, up to the last day', () => {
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
      lift('Tractions', { '2026-10-01': 10, '2026-12-01': 15 }),
      lift('Squat', { '2026-10-01': 80, '2027-01-15': 82.5, '2027-01-26': 85 }),
      lift('Développé', { '2026-10-01': 60, '2026-12-01': 60 }),
      lift('Gainage', { '2026-10-01': null, '2026-12-01': 5 }),
    ]
    const on = (today: string) => reportOf(WINTER, { ...NOTHING, today, lifts }).records
    const best = [
      { kind: 'lift', title: 'Squat', kg: 82.5 },
      { kind: 'lift', title: 'Tractions', kg: 15 },
    ]
    expect(on(NEXT_DAY)).toStrictEqual(best)
    expect(on(A_YEAR_AFTER)).toStrictEqual(best)
  })
})

describe('the draft asked of Claude', () => {
  const slug = SlugSchema.make('quais-2027')
  const season: Season = { ...WINTER, bosses: [{ kind: 'race', slug }] }
  const one = { goal: pianoGoal({ ticks: heldWeeks(FIVES) }), known: knownOn(NEXT_DAY) }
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

  test('has the figures of the season', () => {
    expect(text).toContain('"name":"Cap sur l’hiver"')
    expect(text).toContain('"weeks":12')
    expect(text).toContain('"done":60')
    expect(text).toContain('"name":"10 km des quais"')
    expect(text).toContain('"state":"defeated"')
  })

  test('has neither an id, nor the note, nor the review already written', () => {
    expect(text).not.toContain(WINTER.id)
    expect(text).not.toContain(PIANO)
    expect(text).not.toContain('quais-2027')
    expect(text).not.toContain('Courir léger')
    expect(text).not.toContain('Une bonne saison')
  })
})
