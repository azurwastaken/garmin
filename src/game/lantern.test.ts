import { Array as Arr, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import type { DayState } from '../goals/adherence.ts'
import { awayDays, restingDays } from '../goals/facts.ts'
import type { Goal } from '../goals/goal.ts'
import { knownOn, methodOf, pianoGoal, PLAY, playing, SING, ticksFrom } from '../goals/testing.ts'
import type { StatusKind, StatusPeriod } from '../morning/status.ts'

import { lanternOf, litDays } from './lantern.ts'
import type { LanternReads } from './lantern.ts'

const TODAY = '2026-12-24'
const kept = (count: number) => Arr.replicate<DayState>('kept', count)
const NOON = { day: TODAY, clock: '12:00' }
const nothing: LanternReads = { wall: NOON, goals: [], meals: new Set(), statuses: [] }

describe('the lantern', () => {
  test('grows at one, three, six and twelve days, and says them', () => {
    const at = (days: number) => lanternOf(days === 0 ? [] : kept(days))
    expect(Arr.map([0, 1, 2, 3, 5, 6, 11, 12, 40], (days) => at(days).stage)).toStrictEqual([
      0, 1, 1, 2, 2, 3, 3, 4, 4,
    ])
    expect(Arr.map([0, 1, 2, 3, 6, 12, 40], (days) => at(days).sentence)).toStrictEqual([
      'Ta lanterne attend son premier jour.',
      'Un jour tenu, la lanterne s’allume.',
      'Deux jours tenus de suite.',
      'Trois jours tenus de suite.',
      'Six jours tenus de suite.',
      '12 jours tenus de suite.',
      '40 jours tenus de suite.',
    ])
  })

  test('keeps its ember after a miss, today still to do breaks nothing', () => {
    expect(lanternOf([...kept(3), 'missed'])).toStrictEqual({
      days: 0,
      stage: 0,
      sentence: 'Ta lanterne attend ton prochain jour.',
    })
    const row = ['missed', 'kept', 'saved', 'unknown', 'unknown', 'kept', 'open'] as const
    expect(lanternOf(row).days).toBe(3)
  })
})

describe('the days of the lantern', () => {
  // Monday the 23rd of November: five times a week
  const read = (letters: string, today = TODAY) => ({
    goal: pianoGoal({ ticks: ticksFrom('2026-11-23', letters) }),
    known: knownOn(today),
  })

  test('passes over what a week leaves free, and ends at a miss past it', () => {
    const held = litDays({ ...nothing, goals: [read('kkkkk.. kkkkk.. kkkkk.. kkkkk.. kkk')] })
    expect(lanternOf(held).days).toBe(23)
    const missed = litDays({ ...nothing, goals: [read('kkkkk.. kk..... kkkkk.. kkkkk.. kkk')] })
    expect(lanternOf(missed).days).toBe(13)
    // On a Friday, its Monday alone done: Thursday is past it, and held by a meal; the two before are free
    const FRIDAY = '2026-12-25'
    const underWay = litDays({
      ...nothing,
      wall: { day: FRIDAY, clock: '12:00' },
      goals: [read('kkkkk.. kkkkk.. kkkkk.. kkkkk.. k', FRIDAY)],
      meals: new Set([TODAY]),
    })
    expect(lanternOf(underWay).days).toBe(22)
  })

  test('has no miss in a week too short to ask for anything', () => {
    // Once a week, begun on a Thursday: the three days left of that week do not ask for it
    const from = '2026-12-17'
    const begun = {
      goal: pianoGoal({ method: methodOf([playing({ id: SING, from, per_week: 1 })], { from }) }),
      known: knownOn(TODAY),
    }
    const goals = [read('kkkkk.. kkkkk.. kkkkk.. kkkkk.. kkk'), begun]
    expect(lanternOf(litDays({ ...nothing, goals })).days).toBe(23)
  })

  test('asks nothing of the first day of an action, gone by undone', () => {
    // Every day from a Monday on, chosen that evening; a meal on its eve
    const from = '2026-12-14'
    const begun = pianoGoal({
      method: methodOf([playing({ from, per_week: 7 })], { from }),
      ticks: ticksFrom(from, '.kkkkkk kkk'),
    })
    const goals = [{ goal: begun, known: knownOn(TODAY) }]
    expect(lanternOf(litDays({ ...nothing, goals, meals: new Set(['2026-12-13']) })).days).toBe(10)
  })

  test('counts a day once, a meal as an action, and an ill day only when it is held', () => {
    const goals = [read('kkkkk.. kkkkk.. kkkkk.. kk')]
    const days = (reads: Partial<LanternReads>) =>
      lanternOf(litDays({ ...nothing, goals, ...reads })).days
    expect(days({})).toBe(0)
    // From the last of them to yesterday
    const lasting = (kind: StatusKind) => [
      { kind, from: '2026-12-16', to: '2026-12-23', note: 'repos' },
    ]
    expect(days({ statuses: lasting('ill') })).toBe(17)
    expect(days({ statuses: lasting('travel') })).toBe(17)
    expect(days({ statuses: lasting('injured') })).toBe(0)
    // A meal on one of them, and on a day already held
    const meals = new Set(['2026-12-15', '2026-12-18'])
    expect(days({ statuses: lasting('ill'), meals })).toBe(18)
  })

  test('holds a day by its short version, never by less', () => {
    // Every day from Monday the 14th: whole, ten minutes, then ten or five on the Wednesday
    const from = '2026-12-14'
    const days = (amount: number) => {
      const goal = pianoGoal({
        method: methodOf([playing({ from, per_week: 7 })], { from }),
        ticks: [...ticksFrom(from, 'ks'), { action: PLAY, day: '2026-12-16', amount }],
      })
      const wall = { day: '2026-12-17', clock: '12:00' }
      const goals = [{ goal, known: knownOn(wall.day) }]
      return lanternOf(litDays({ ...nothing, wall, goals })).days
    }
    expect([days(10), days(5)]).toStrictEqual([3, 0])
  })

  test('asks of a week only its days at home, at whichever end a trip falls', () => {
    // Two weeks held at five a week; the third away but for two days, which ask for one of them
    const days = (letters: string, from: string, to: string) => {
      const statuses = [{ kind: 'travel' as const, from, to, note: 'repos' }]
      const goal = pianoGoal({ ticks: ticksFrom('2026-11-30', `kkkkk.. kkkkk.. ${letters}`) })
      const wall = { day: '2026-12-21', clock: '12:00' }
      const known = knownOn(wall.day, { away: awayDays(statuses, { from, to }) })
      return lanternOf(litDays({ ...nothing, wall, goals: [{ goal, known }], statuses })).days
    }
    const first = (letters: string) => days(letters, '2026-12-14', '2026-12-18')
    const last = (letters: string) => days(letters, '2026-12-16', '2026-12-20')
    expect([first('.....k.'), last('k......')]).toStrictEqual([11, 11])
    expect([first('.......'), last('.......')]).toStrictEqual([0, 0])
  })

  test('passes over a day an injury rests its action on, or the data cannot tell', () => {
    // Its action needs the body: the injury rests it from Wednesday to yesterday
    const injured = [
      { kind: 'injured' as const, from: '2026-12-16', to: '2026-12-23', note: 'repos' },
    ]
    const resting = restingDays(injured, { from: '2026-11-30', to: TODAY }, true)
    const goal = pianoGoal({
      needs_body: true,
      ticks: ticksFrom('2026-11-30', 'kkkkk.. kkkkk.. kk'),
    })
    const rested = [{ goal, known: knownOn(TODAY, { resting }) }]
    expect(lanternOf(litDays({ ...nothing, goals: rested, statuses: injured })).days).toBe(12)
    // Steps every day from a Sunday: Monday too few, Tuesday enough, Wednesday unread, Thursday
    // enough; on the Friday, a week short already
    const from = '2026-12-13'
    const FRIDAY = '2026-12-18'
    const check = { metric: 'steps' as const, at_least: 8000 }
    const walking = pianoGoal({
      method: methodOf([playing({ from, per_week: 7, dose: null, check })], { from }),
    })
    const steps = new Map([
      ['2026-12-14', 3000],
      ['2026-12-15', 9000],
      ['2026-12-17', 9000],
    ])
    const known = knownOn(FRIDAY, { facts: new Map([['steps' as const, steps]]) })
    const wall = { day: FRIDAY, clock: '12:00' }
    const unread = litDays({ ...nothing, wall, goals: [{ goal: walking, known }] })
    expect(lanternOf(unread).days).toBe(2)
  })

  test('leaves yesterday its evening, until five in the morning', () => {
    // Nothing on Tuesday, Wednesday nor Thursday: one too many of a week that asks five
    const FRIDAY = '2026-12-25'
    const days = (clock: string, letters: string) =>
      lanternOf(
        litDays({ ...nothing, wall: { day: FRIDAY, clock }, goals: [read(letters, FRIDAY)] })
      ).days
    const row = 'kkkkk.. kkkkk.. kkkkk.. kkkkk.. k...'
    expect([days('04:59', row), days('05:00', row)]).toStrictEqual([21, 0])
    // Friday's own is counted at once
    expect([days('04:59', `${row}k`), days('05:00', `${row}k`)]).toStrictEqual([22, 1])
    // With nothing but meals too
    const meals = new Set(['2026-12-22', '2026-12-23'])
    const fed = (clock: string) => litDays({ ...nothing, wall: { day: FRIDAY, clock }, meals })
    expect([lanternOf(fed('04:59')).days, lanternOf(fed('05:00')).days]).toStrictEqual([2, 0])
  })

  test('counts what was done on the day its method gave way to another', () => {
    // Done on Thursday morning, its method replaced that afternoon
    const given = {
      ...pianoGoal(),
      past: [
        {
          ...methodOf([playing({ from: '2026-12-07', per_week: 7 })], { from: '2026-12-07' }),
          until: '2026-12-16',
          ended: 'replaced' as const,
        },
      ],
      method: methodOf([playing({ id: SING, from: '2026-12-17', per_week: 7 })], {
        from: '2026-12-17',
      }),
      ticks: [
        ...ticksFrom('2026-12-07', 'kkkkkkk kkkk'),
        ...ticksFrom('2026-12-18', 'kkk kkk', SING),
      ],
    }
    const days = litDays({ ...nothing, goals: [{ goal: given, known: knownOn(TODAY) }] })
    expect(lanternOf(days).days).toBe(17)
  })

  // On a Monday, the week before it that of a method replaced, or not: two weeks were held before
  const MONDAY = '2026-12-21'
  const FIRST = '2026-11-30'
  interface At {
    readonly day?: string
    readonly clock?: string
    readonly statuses?: ReadonlyArray<StatusPeriod>
  }
  const rowOf = (
    goal: Partial<Goal>,
    { day = MONDAY, clock = '12:00', statuses = [] }: At = {}
  ): number => {
    const known = knownOn(day, { away: awayDays(statuses, { from: FIRST, to: day }) })
    const goals = [{ goal: pianoGoal(goal), known }]
    return lanternOf(litDays({ ...nothing, wall: { day, clock }, goals, statuses })).days
  }

  test('counts once the week a method gives way in, or each over its own days when it is short', () => {
    const WEDNESDAY = '2026-12-16'
    const before = ticksFrom(FIRST, 'kkkkk.. kkkkk..')
    const same = (letters: string) => ({
      ticks: [...before, ...ticksFrom('2026-12-14', letters)],
    })
    const other = (letters: string, per_week = 5) => ({
      past: [{ ...methodOf([playing()]), until: '2026-12-15', ended: 'replaced' as const }],
      method: methodOf([playing({ id: SING, from: WEDNESDAY, per_week })], { from: WEDNESDAY }),
      ticks: [
        ...before,
        ...ticksFrom('2026-12-14', Str.slice(0, 2)(letters)),
        ...ticksFrom(WEDNESDAY, Str.slice(2)(letters), SING),
      ],
    })
    const both = (letters: string, at?: At) => [rowOf(same(letters), at), rowOf(other(letters), at)]
    // Its five sessions done, whichever method they were of
    expect([both('kkkkk..'), both('..kkkkk')]).toStrictEqual([
      [15, 15],
      [15, 15],
    ])
    // Four: the days of the first one asked for one, and it was not done
    expect(both('..kkkk.')).toStrictEqual([0, 4])
    // Until five that morning, its Sunday can still be held
    expect(both('..kkkk.', { clock: '04:59' })).toStrictEqual([14, 14])
    // On the Saturday of that week, when it can still be made
    expect(both('..kkk', { day: '2026-12-19' })).toStrictEqual([13, 13])
    // Away on its Monday, it asks for four of the six days at home
    const trip = { kind: 'travel' as const, from: '2026-12-14', to: '2026-12-14', note: 'repos' }
    expect(both('.kkkk..', { statuses: [trip] })).toStrictEqual([14, 14])
    // Nothing on the day of the change; then done that morning, under the first one
    const late = other('kk.kk..')
    expect(both('kk.kk..')).toStrictEqual([0, 0])
    expect(rowOf({ ...late, ticks: [...late.ticks, { action: PLAY, day: WEDNESDAY }] })).toBe(15)
    // The second one asks for every day: five held are not enough, and it missed its Sunday
    expect(rowOf(other('.kkkkk.', 7))).toBe(0)
  })

  test('judges that week action by action', () => {
    const THURSDAY = '2026-12-17'
    const [PLAY_NOW, SING_NOW] = [instantOf(1), instantOf(2)]
    // Five times a week and three
    const two = (play: Instant, sing: Instant, from: string) =>
      methodOf([playing({ id: play, from }), playing({ id: sing, from, per_week: 3 })], { from })
    const both = (play: string, sing: string) => {
      const ticks = [
        ...ticksFrom(FIRST, `kkkkk.. kkkkk.. ${play}`),
        ...ticksFrom(FIRST, `kkk.... kkk.... ${sing}`, SING),
      ]
      return [
        rowOf({ method: two(PLAY, SING, FIRST), ticks }),
        rowOf({
          past: [{ ...two(PLAY, SING, FIRST), until: '2026-12-16', ended: 'replaced' }],
          method: two(PLAY_NOW, SING_NOW, THURSDAY),
          ticks: Arr.map(ticks, (tick) =>
            tick.day < THURSDAY
              ? tick
              : { ...tick, action: tick.action === PLAY ? PLAY_NOW : SING_NOW }
          ),
        }),
      ]
    }
    // Each has its number, on days of its own; then each is short of it, over five days all the same
    expect([both('kkkkk..', 'k.k.k..'), both('kkk....', '...kk..')]).toStrictEqual([
      [15, 15],
      [0, 0],
    ])
  })

  test('reads a goal closed as of its last day, opened again since or not', () => {
    // Closed on a Wednesday with nothing since Monday, read the day after, when it is opened again or not
    const THURSDAY = '2026-12-17'
    const ticks = ticksFrom(FIRST, 'kkkkk.. kkkkk..')
    const closed = rowOf({ ticks, state: { kind: 'reached', on: '2026-12-16' } }, { day: THURSDAY })
    // Its method of before was replaced at the end of a week: each one ended its own way
    const second = methodOf([playing({ from: '2026-12-07' })], { from: '2026-12-07' })
    const past = [
      { ...methodOf(), until: '2026-12-06', ended: 'replaced' as const },
      { ...second, until: '2026-12-16', ended: 'closed' as const },
    ]
    const method = methodOf([playing({ id: SING, from: THURSDAY })], { from: THURSDAY })
    expect([closed, rowOf({ ticks, past, method }, { day: THURSDAY })]).toStrictEqual([10, 10])
  })

  test('ends when nothing is asked nor noted any more', () => {
    const closed = pianoGoal({
      ticks: ticksFrom('2026-11-23', 'kkkkk..'),
      state: { kind: 'reached', on: '2026-11-29' },
    })
    const read = (day: string, ...goals: ReadonlyArray<Goal>) =>
      litDays({
        ...nothing,
        wall: { day, clock: '12:00' },
        goals: Arr.map(goals, (goal) => ({ goal, known: knownOn(day) })),
      })
    const days = read(TODAY, closed)
    expect(Arr.takeRight(days, 2)).toStrictEqual(['missed', 'open'])
    expect(lanternOf(days).stage).toBe(0)
    // Another one begun on the Wednesday after: nothing was asked of its Monday
    const from = '2026-12-02'
    const begun = pianoGoal({
      method: methodOf([playing({ from })], { from }),
      ticks: ticksFrom(from, 'kk'),
    })
    expect(lanternOf(read('2026-12-03', closed, begun)).days).toBe(2)
  })
})
