import { Array as Arr, Option } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import type { Read } from '../goals/adherence.ts'
import type { Goal } from '../goals/goal.ts'
import { DOSE, knownOn, methodOf, PIANO, pianoGoal, PLAY, playing } from '../goals/testing.ts'
import type { ListedRace } from '../races/races.ts'
import { SlugSchema } from '../races/slug.ts'

import { bossesOf, choicesOf, nextBoss } from './bosses.ts'
import type { BossReads, BossSeen, RunDone } from './bosses.ts'
import type { BossRef, Season } from './season.ts'

// The tests of « Cap sur l’hiver », from Monday the 2nd of November 2026 to Sunday the 24th of January
// 2027, read most often on Saturday the 26th of December

const TODAY = '2026-12-26'
const idOf = (at: string) => instantOf(Date.parse(at))
const slug = SlugSchema.make('quais-2027')
const QUAYS: BossRef = { kind: 'race', slug }
const STUDY = idOf('2026-10-06T08:00:00Z')
const YIELD = { kind: 'milestone', goal: PIANO, milestone: STUDY } as const

const winter = (extra: Partial<Season> = {}): Season => ({
  id: idOf('2026-10-30T18:00:00Z'),
  name: 'Cap sur l’hiver',
  from: '2026-11-02',
  to: '2027-01-24',
  focus_goals: [],
  bosses: [QUAYS],
  note: null,
  review: null,
  ...extra,
})

const race = (
  date = '2027-01-03',
  extra: { readonly slug?: typeof slug; readonly km?: number } = {}
): ListedRace => ({
  _tag: 'Race',
  slug,
  name: '10 km des quais',
  date,
  km: 10,
  d_plus: 20,
  d_minus: 20,
  km_effort: 10,
  planned: false,
  predicted_s: null,
  ...extra,
})

const run = (day: string, km: number | null = 8, elapsed_s: number | null = 2700): RunDone => ({
  day,
  km,
  elapsed_s,
})

const reads = (extra: Partial<BossReads> = {}): BossReads => ({
  today: TODAY,
  races: [race()],
  goals: [],
  runs: [],
  planned: [],
  ...extra,
})

const seen = (extra: Partial<BossReads> = {}, season: Partial<Season> = {}): BossSeen =>
  Option.getOrThrow(Arr.head(bossesOf(winter(season), reads(extra))))

describe('a race', () => {
  const WARM_UP = run('2027-01-03', 2.1, 800)
  const RACED = run('2027-01-03', 9.9, 2978)

  test('is ahead until it is run, with its days left', () => {
    expect(seen()).toMatchObject({
      ref: QUAYS,
      state: 'ahead',
      in_days: 8,
      name: '10 km des quais',
      day: '2027-01-03',
      of: { kind: 'race', km: 10 },
    })
    expect(seen({ today: '2027-01-02' })).toMatchObject({ state: 'ahead', in_days: 1 })
    expect(seen({ today: '2027-01-03' })).toMatchObject({ state: 'ahead', in_days: 0 })
    expect(seen({ today: '2027-01-03', runs: [WARM_UP] })).toMatchObject({ state: 'ahead' })
    expect(seen({ today: '2027-01-04', runs: [WARM_UP] })).toMatchObject({ state: 'missed' })
  })

  test('is won by the run of its day closest to its distance, from 90 % of it on', () => {
    const won = { state: 'defeated', on: '2027-01-03', time_s: 2978 }
    expect(seen({ today: '2027-01-03', runs: [WARM_UP, RACED] })).toMatchObject(won)
    expect(seen({ today: '2027-02-10', runs: [RACED, WARM_UP] })).toMatchObject(won)
    // The way there and back run too, on one file
    const long = run('2027-01-03', 14, 5000)
    expect(seen({ today: '2027-01-04', runs: [long, RACED] })).toMatchObject(won)
    const on = (km: number | null) =>
      seen({ today: '2027-01-04', runs: [run('2027-01-03', km)] }).state
    expect(on(9)).toBe('defeated')
    expect(on(8.9)).toBe('missed')
    expect(on(null)).toBe('missed')
    // Another day's
    expect(seen({ today: '2027-01-04', runs: [run('2027-01-02', 10)] }).state).toBe('missed')
  })

  test('says no time when the watch gave none', () => {
    const runs = [run('2027-01-03', 10, null)]
    expect(seen({ today: '2027-01-04', runs })).toMatchObject({ state: 'defeated', time_s: null })
  })

  test('moves with its day', () => {
    const races = [race('2027-02-14')]
    expect(seen({ races })).toMatchObject({ state: 'ahead', in_days: 50, day: '2027-02-14' })
    // Out of the season: whatever is run that day is no test of this one
    expect(seen({ races, today: '2027-01-24' })).toMatchObject({ state: 'ahead', in_days: 21 })
    expect(seen({ races, today: '2027-01-25' }).state).toBe('missed')
    const runs = [run('2027-02-14', 10)]
    expect(seen({ races, runs, today: '2027-02-15' }).state).toBe('missed')
    // On the season's last day, it still is one
    const last = { races: [race('2027-01-24')], runs: [run('2027-01-24', 10)] }
    expect(seen({ ...last, today: '2027-01-25' }).state).toBe('defeated')
    // Won before the season's first day, put later since
    const early = { races: [race('2026-11-08')], runs: [run('2026-11-08', 10)] }
    expect(seen(early, { from: '2026-11-09' })).toMatchObject({
      state: 'defeated',
      on: '2026-11-08',
    })
  })

  test('is missing once it is deleted or does not read, the others stand', () => {
    const broken: ListedRace = { _tag: 'Broken', slug, problem: 'illisible' }
    expect(seen({ races: [broken] })).toStrictEqual({ ref: QUAYS, state: 'missing' })
    const other = SlugSchema.make('lac-2027')
    const bosses: ReadonlyArray<BossRef> = [QUAYS, { kind: 'race', slug: other }]
    const races = [race('2027-01-17', { slug: other })]
    expect(
      Arr.map(bossesOf(winter({ bosses }), reads({ races })), ({ state }) => state)
    ).toStrictEqual(['ahead', 'missing'])
  })
})

describe('the preparation of a race', () => {
  // Eighteen days run from the 2nd of November on, one of them in three files
  const DAYS = Arr.makeBy(17, (nth) => addDays('2026-11-02', 3 * nth))
  const runs = [
    run('2026-11-01'),
    ...Arr.map(DAYS, (day) => run(day)),
    run('2026-11-05', 2),
    run('2026-11-05', null),
    run(TODAY),
  ]
  const planned = [TODAY, '2026-12-28', '2026-12-30', '2027-01-03']
  const prep = (extra: Partial<BossReads>, season: Partial<Season> = {}) => {
    const boss = seen({ runs, planned, ...extra }, season)
    return boss.state === 'missing' ? null : boss.prep
  }

  test('is the days run since the first, out of these and the ones planned before its eve', () => {
    expect(prep({})).toStrictEqual({ state: 'counted', unit: 'runs', done: 18, asked: 20 })
    // Planned today and not run yet
    expect(prep({ runs: Arr.dropRight(runs, 1) })).toMatchObject({ done: 17, asked: 20 })
    expect(prep({ planned: [] })).toStrictEqual({
      state: 'counted',
      unit: 'runs',
      done: 18,
      asked: null,
    })
    // The race's own run and what comes after it are none of it
    expect(prep({ planned: ['2027-01-03', '2027-01-05'] })).toMatchObject({ asked: null })
  })

  test('stops with the season, whatever is run or planned for a race put off past its end', () => {
    const races = [race('2027-02-14')]
    const after = [...runs, run('2027-01-24'), run('2027-01-28'), run('2027-02-08')]
    const later = ['2027-01-29', '2027-02-05', '2027-02-12']
    const over = { state: 'counted', unit: 'runs', done: 19, asked: null }
    expect(prep({ races, runs: after, planned: later, today: '2027-01-24' })).toStrictEqual(over)
    expect(prep({ races, runs: after, planned: later, today: '2027-01-25' })).toStrictEqual(over)
    expect(prep({ races, runs: after, planned: [], today: '2027-02-20' })).toStrictEqual(over)
  })

  test('stops on the eve, once the race is run', () => {
    const after = [...runs, run('2027-01-02'), run('2027-01-03', 10), run('2027-01-06')]
    expect(prep({ today: '2027-01-08', runs: after, planned: ['2027-01-10'] })).toStrictEqual({
      state: 'counted',
      unit: 'runs',
      done: 19,
      asked: null,
    })
  })

  test('is of one day at least: none for a race on the season’s first', () => {
    expect(prep({ races: [race('2026-11-03')] })).toMatchObject({ state: 'counted', done: 1 })
    expect(prep({ races: [race('2026-11-02')] })).toBeNull()
  })

  test('is still to come before the season', () => {
    const later = { from: '2026-12-27', to: '2027-03-20' }
    expect(prep({}, later)).toStrictEqual({ state: 'later' })
    expect(prep({ today: '2026-12-27' }, later)).toMatchObject({ state: 'counted', done: 0 })
  })
})

describe('a milestone', () => {
  // Twenty minutes five times a week, fourteen hours noted in 42 days of the season
  const noted = (days: number, action: Goal['id'] = PLAY): Goal['ticks'] =>
    Arr.makeBy(days, (nth) => ({ action, day: addDays('2026-11-02', nth) }))
  const goalWith = (
    milestone: { readonly by?: string | null; readonly done?: string | null },
    goal: Partial<Goal> = {}
  ) =>
    pianoGoal({
      method: methodOf([playing({ dose: { ...DOSE, target: 20 } })]),
      ticks: [{ action: PLAY, day: '2026-11-01' }, ...noted(42)],
      milestones: [{ id: STUDY, text: 'Une étude', by: '2027-01-10', done: null, ...milestone }],
      ...goal,
    })
  const readOn = (goal: Goal, today: string): Read => ({ goal, known: knownOn(today) })
  const at = (goal: Goal, today = TODAY, season: Partial<Season> = {}) =>
    seen({ today, goals: [readOn(goal, today)] }, { bosses: [YIELD], ...season })

  test('is ahead until it is reached or its date is gone', () => {
    const open = goalWith({})
    expect(at(open)).toStrictEqual({
      ref: YIELD,
      state: 'ahead',
      in_days: 15,
      name: 'Une étude',
      day: '2027-01-10',
      of: { kind: 'milestone', goal: 'Apprendre le piano' },
      prep: { state: 'counted', unit: 'minutes', done: 840, asked: 1000 },
    })
    expect(at(open, '2027-01-10')).toMatchObject({ state: 'ahead', in_days: 0 })
    expect(at(open, '2027-01-11')).toMatchObject({ state: 'missed' })
  })

  test('is won the day it is reached, early or late, while the season lasts', () => {
    const reached = (done: string, by: string | null = '2027-01-10', today = TODAY) =>
      at(goalWith({ by, done }), today)
    expect(reached(TODAY, '2026-12-30')).toMatchObject({
      state: 'defeated',
      on: TODAY,
      day: '2026-12-30',
      time_s: null,
      // Its 55 days asked 786 minutes
      prep: { state: 'counted', unit: 'minutes', done: 840, asked: null },
    })
    expect(reached('2027-01-15', '2027-01-10', '2027-01-15')).toMatchObject({
      state: 'defeated',
      on: '2027-01-15',
    })
    expect(reached('2027-01-24', '2027-01-10', '2027-02-10')).toMatchObject({ state: 'defeated' })
    expect(reached('2027-01-30', '2027-01-10', '2027-02-10')).toMatchObject({ state: 'missed' })
  })

  test('without a date, is to win until the last day of the season', () => {
    const undated = goalWith({ by: null })
    // It has no day to count to
    expect(at(undated)).toMatchObject({ state: 'ahead', in_days: null, day: null })
    expect(at(undated, '2027-01-24')).toMatchObject({ state: 'ahead', in_days: null })
    expect(at(undated, '2027-01-25')).toMatchObject({ state: 'missed', day: null })
    expect(at(goalWith({ by: null, done: TODAY }))).toMatchObject({
      state: 'defeated',
      on: TODAY,
      day: null,
    })
  })

  test('is missing once it is taken away, with its goal or alone', () => {
    const missing = { ref: YIELD, state: 'missing' }
    expect(at(goalWith({}, { milestones: [] }))).toStrictEqual(missing)
    expect(seen({}, { bosses: [YIELD] })).toStrictEqual(missing)
  })

  test('is prepared by the times of its goal when nothing has a length', () => {
    const goal = goalWith({}, { method: methodOf([playing({ dose: null })]) })
    expect(at(goal)).toMatchObject({
      prep: { state: 'counted', unit: 'times', done: 42, asked: 50 },
    })
  })

  test('is prepared up to the end of the season, put off past it', () => {
    const later = goalWith({ by: '2027-02-15' }, { ticks: noted(120) })
    // 84 days, 60 times twenty minutes; 84 noted
    const prep = { state: 'counted', unit: 'minutes', done: 1680, asked: null }
    expect(at(later, '2027-01-25')).toMatchObject({ state: 'missed', prep })
    expect(at(later, '2027-02-15')).toMatchObject({ state: 'missed', prep })
    expect(at(goalWith({ by: '2027-02-15' }), '2027-02-15')).toMatchObject({
      prep: { done: 840, asked: 1200 },
    })
  })

  test('has nothing left to ask once it has more than asked, or its goal is closed', () => {
    // 57 days, 814 minutes; then 59, 843
    expect(at(goalWith({ by: '2026-12-28' }))).toMatchObject({ prep: { done: 840, asked: null } })
    expect(at(goalWith({ by: '2026-12-30' }))).toMatchObject({ prep: { done: 840, asked: 843 } })
    const state = { kind: 'dropped' as const, on: '2026-12-20' }
    expect(at(goalWith({}, { state, ticks: noted(20) }))).toMatchObject({
      prep: { done: 400, asked: 700 },
    })
  })

  test('has no preparation without a method, and one to come before the season', () => {
    expect(at(goalWith({}, { method: null, ticks: [] }))).toMatchObject({ prep: null })
    const later = { from: '2026-12-27', to: '2027-03-20' }
    expect(at(goalWith({}), TODAY, later)).toMatchObject({ prep: { state: 'later' } })
  })
})

describe('the tests of a season', () => {
  const lake = SlugSchema.make('lac-2027')
  const later = idOf('2026-10-07T08:00:00Z')
  const goal = pianoGoal({
    milestones: [
      { id: STUDY, text: 'Une étude', by: null, done: null },
      { id: later, text: 'Une sonate', by: '2027-01-10', done: '2026-12-15' },
    ],
  })
  const bosses: ReadonlyArray<BossRef> = [
    { kind: 'race', slug: SlugSchema.make('perdue-2027') },
    YIELD,
    { kind: 'race', slug: lake },
    { ...YIELD, milestone: later },
    QUAYS,
  ]
  const all = {
    races: [race(), race('2027-01-17', { slug: lake })],
    goals: [{ goal, known: knownOn(TODAY) }],
  }
  const listed = (extra: Partial<BossReads> = {}) =>
    bossesOf(winter({ bosses }), reads({ ...all, ...extra }))
  const days = (list: ReadonlyArray<BossSeen>) =>
    Arr.map(list, (boss) => (boss.state === 'missing' ? 'missing' : boss.day))

  test('are by day, without one after, gone last', () => {
    expect(days(listed())).toStrictEqual([
      '2027-01-03',
      '2027-01-10',
      '2027-01-17',
      null,
      'missing',
    ])
  })

  test('are left out with their part', () => {
    expect(days(listed({ races: null }))).toStrictEqual(['2027-01-10', null])
    expect(days(listed({ goals: null }))).toStrictEqual(['2027-01-03', '2027-01-17', 'missing'])
    expect(listed({ goals: null, races: null })).toStrictEqual([])
  })

  test('the next one is the first still ahead', () => {
    const nameOf = (extra: Partial<BossReads> = {}) =>
      Option.getOrNull(Option.map(nextBoss(listed(extra)), ({ day }) => day))
    expect(nameOf()).toBe('2027-01-03')
    // The race is gone by, the sonata was won
    expect(nameOf({ today: '2027-01-04' })).toBe('2027-01-17')
    expect(Option.isSome(nextBoss(listed({ today: '2027-01-20' })))).toBe(true)
    expect(Option.isNone(nextBoss(listed({ today: '2027-01-25' })))).toBe(true)
  })

  test('are chosen among the races and the milestones, open or not', () => {
    const broken: ListedRace = { _tag: 'Broken', slug: lake, problem: 'illisible' }
    const closed = pianoGoal({
      state: { kind: 'dropped', on: '2026-08-10' },
      milestones: goal.milestones ?? [],
    })
    expect(
      choicesOf({ races: [race(), broken], goals: [{ goal: closed, known: knownOn(TODAY) }] })
    ).toStrictEqual({
      goals: [{ ref: PIANO, name: 'Apprendre le piano', until: '2026-08-10' }],
      // A race is over once its day is
      races: [{ ref: QUAYS, name: '10 km des quais', day: '2027-01-03', until: '2027-01-03' }],
      milestones: [
        { ref: YIELD, name: 'Une étude', day: null, until: '2026-08-10' },
        {
          ref: { ...YIELD, milestone: later },
          name: 'Une sonate',
          day: '2027-01-10',
          until: '2026-12-15',
        },
      ],
    })
    expect(choicesOf({ races: null, goals: null })).toStrictEqual({
      goals: null,
      races: null,
      milestones: null,
    })
  })
})
