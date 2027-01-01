import { Array as Arr, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import type { Known } from '../goals/adherence.ts'
import type { Action, Challenge, Goal, Milestone } from '../goals/goal.ts'
import { timesOf } from '../goals/practice.ts'
import { knownOn, methodOf, pianoGoal, PLAY, playing, SING, ticksFrom } from '../goals/testing.ts'
import { dailyWeighIns } from '../nutrition/trend.ts'
import type { Progression } from '../strength/history.ts'

import { goalFeats, ratiosOf, strengthFeats } from './achievements.ts'
import type { Feat } from './achievements.ts'

// The six feats, on made-up days up to Thursday the 24th of December 2026

const TODAY = '2026-12-24'

const read = (goal: Partial<Goal> = {}, known: Partial<Known> = {}) => {
  const one = { goal: pianoGoal(goal), known: knownOn(TODAY, known) }
  return { one, times: timesOf(one) }
}
const featOf = (feats: ReadonlyArray<Feat>, id: Feat['id']) => {
  const found = Arr.filter(feats, (feat) => feat.id === id)
  expect(found).toHaveLength(1)
  return found[0]
}
// The day it was earned, else how far it is, null when nothing measures it
const stands = (feat: Feat | undefined) => {
  switch (feat?.state) {
    case 'earned': {
      return feat.on
    }
    case 'under_way': {
      return feat.now
    }
    case 'unmeasured':
    case undefined: {
      return null
    }
  }
}
const daysFrom = (first: string, count: number) =>
  Arr.map(Arr.range(1, count), (nth) => addDays(first, nth - 1))
const reached = { state: { kind: 'reached' as const, on: TODAY } }

describe('the feats of the goals', () => {
  test('are four, all to do before there is a goal', () => {
    expect(goalFeats([], TODAY)).toStrictEqual([
      {
        id: 'first_boss',
        title: 'Premier jalon',
        detail: 'Valide un premier jalon dans un objectif.',
        state: 'under_way',
        now: 0,
        target: 1,
        unit: 'jalon',
      },
      {
        id: 'habit_anchored',
        title: 'Habitude ancrée',
        detail: 'Tiens au moins 80 % de ton programme pendant quatre semaines de suite.',
        state: 'under_way',
        now: 0,
        target: 4,
        unit: 'semaines',
      },
      {
        id: 'comeback',
        title: 'Retour au sommet',
        detail: 'Après un changement, retrouve ton rythme pendant deux semaines de suite.',
        state: 'under_way',
        now: 0,
        target: 2,
        unit: 'semaines',
      },
      {
        id: 'hours_100',
        title: 'Cent heures',
        detail: 'Cumule 100 h sur un même objectif.',
        state: 'under_way',
        now: 0,
        target: 100,
        unit: 'h',
      },
    ])
  })

  test('the first milestone reached, of any goal, open or closed', () => {
    const milestone = (nth: number, done: string | null): Milestone => ({
      id: instantOf(Date.parse('2026-10-05T09:00:00.000Z') + nth),
      text: 'Une gamme',
      by: null,
      done,
    })
    const feat = (...goals: ReadonlyArray<Partial<Goal>>) =>
      featOf(
        goalFeats(
          Arr.map(goals, (goal) => read(goal)),
          TODAY
        ),
        'first_boss'
      )
    expect(stands(feat({ milestones: [milestone(1, null)] }))).toBe(0)
    const songs = { title: 'Chanter', milestones: [milestone(1, '2026-11-20')] }
    const piano = { milestones: [milestone(1, '2026-12-01'), milestone(2, '2026-11-25')] }
    expect(feat(piano, { ...songs, ...reached })).toStrictEqual({
      id: 'first_boss',
      title: 'Premier jalon',
      detail: 'Tu as validé un premier jalon pour «\u00A0Chanter\u00A0».',
      state: 'earned',
      on: '2026-11-20',
    })
  })

  describe('four weeks at 80 % one after the other', () => {
    const habit = (ticks: Goal['ticks'], known: Partial<Known> = {}, goal: Partial<Goal> = {}) =>
      stands(
        featOf(goalFeats([read({ ticks, ...goal }, known)], known.today ?? TODAY), 'habit_anchored')
      )
    const away = (from: string, days: number): Partial<Known> => ({
      away: new Map(Arr.map(daysFrom(from, days), (day) => [day, 'holiday' as const])),
    })

    test('earned on the last one’s Sunday, four times of five', () => {
      const four = ticksFrom('2026-11-23', 'kkkk... kkkk... kkkk... kkkk...')
      expect(habit(four)).toBe('2026-12-20')
      // Three of five break the row; the week under way does not count, whatever is done of it
      expect(habit(ticksFrom('2026-11-23', 'kkkk... kkk.... kkkk... kkkk... kkkk'))).toBe(2)
      expect(habit(ticksFrom('2026-11-30', 'kkkk... kkkk... kkkk... kkkk'))).toBe(3)
      // From Monday to Sunday, its method begun on a Wednesday
      const from = '2026-11-25'
      const method = methodOf([playing({ from })], { from })
      expect(habit(ticksFrom(from, 'kkkk. kkkk... kkkk... kkkk...'), {}, { method })).toBe(
        '2026-12-20'
      )
    })

    test('a week away neither counts nor breaks it', () => {
      const ticks = ticksFrom('2026-11-16', 'kkkk... kkkk... ....... kkkk... kkkk...')
      expect(habit(ticks, away('2026-11-30', 7))).toBe('2026-12-20')
      // Two days at home of the seven say too little
      expect(habit(ticks, away('2026-12-02', 5))).toBe('2026-12-20')
      expect(habit(ticks)).toBe(2)
      // Nor one in bed, though it was all done
      const four = ticksFrom('2026-11-23', 'kkkk... kkkk... kkkk... kkkk...')
      expect(habit(four, { resting: new Set(daysFrom('2026-11-30', 7)) })).toBe(3)
    })

    // The method to a day, then the same one again from another
    const again = (until: string, from: string, ended: 'closed' | 'replaced') => ({
      past: [{ ...methodOf(), until, ended }],
      method: methodOf([playing({ id: SING, from })], { from }),
    })

    test('a week no method was followed in breaks it, one a goal was closed in does not', () => {
      const [first, last] = ['kkkk... kkkk...', 'kkkk... kkkk...']
      const months = [...ticksFrom('2026-11-16', first), ...ticksFrom('2026-12-07', last, SING)]
      expect(habit(months, {}, again('2026-11-29', '2026-12-07', 'closed'))).toBe(2)
      // Closed on Tuesday the 1st of December, opened again the Monday after
      expect(habit(months, {}, again('2026-12-01', '2026-12-07', 'closed'))).toBe('2026-12-20')
    })

    test('the week a goal was closed in is read up to that day, from four days on', () => {
      const monday = { today: '2026-12-28' }
      const weeks = (fourth: string) => [
        ...ticksFrom('2026-11-23', `kkkk... kkkk... kkkk... ${fourth}`),
        ...ticksFrom('2026-12-21', 'kkkk...', SING),
      ]
      // Nothing from Monday the 14th to the Saturday it was closed: lost
      expect(habit(weeks(''), monday, again('2026-12-19', '2026-12-21', 'closed'))).toBe(1)
      expect(habit(weeks(''), monday, again('2026-12-17', '2026-12-21', 'closed'))).toBe(1)
      // To the Wednesday, three days say too little
      expect(habit(weeks(''), monday, again('2026-12-16', '2026-12-21', 'closed'))).toBe(
        '2026-12-27'
      )
      // Held by its Thursday, closed on the Friday
      expect(habit(weeks('kkkk'), monday, again('2026-12-18', '2026-12-21', 'closed'))).toBe(
        '2026-12-20'
      )
    })

    test('the week a method is replaced in counts once it is held, else is passed over', () => {
      const three = ticksFrom('2026-11-23', 'kkkk... kkkk... kkkk...')
      const four = ticksFrom('2026-12-14', 'kkkk')
      // Held by the Thursday, whatever is taken up on the Friday or on the Sunday, and as soon as it is over
      for (const [until, from] of [
        ['2026-12-17', '2026-12-18'],
        ['2026-12-19', '2026-12-20'],
      ] as const) {
        expect(habit([...three, ...four], {}, again(until, from, 'replaced'))).toBe('2026-12-20')
        expect(habit([...three, ...four], {}, again(until, from, 'closed'))).toBe('2026-12-20')
      }
      // Nothing until the Wednesday, then all another one asks of the four days left: not held by it
      const late = [...three, ...ticksFrom('2026-12-17', 'kkkk', SING)]
      expect(habit(late, {}, again('2026-12-16', '2026-12-17', 'replaced'))).toBe(3)
      expect(habit(late, {}, again('2026-12-16', '2026-12-17', 'closed'))).toBe(3)
      // The same days under one method are a week lost
      expect(habit([...three, ...ticksFrom('2026-12-17', 'kkk.')])).toBe(0)
      // Another one begun on the Sunday itself cuts it too
      const cut = [...three, ...ticksFrom('2026-12-14', 'kkk')]
      expect(habit(cut, {}, again('2026-12-19', '2026-12-20', 'replaced'))).toBe(3)
    })

    // An action given another form on a day: four times a week before it
    const changed = (from: string, to: Partial<Action>, was: Partial<Action> = {}) => ({
      method: methodOf([playing({ per_week: 4, ...was, ...to, from })], {
        former: [{ ...playing({ per_week: 4, ...was }), until: addDays(from, -1) }],
      }),
    })

    test('a week lost stays so whatever its action asks from then on', () => {
      // Three times of four, or of five, on the Sunday evening
      const ticks = ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. kkk....')
      const sunday = '2026-12-20'
      expect(habit(ticks, {}, changed(sunday, { cue: 'après le déjeuner' }))).toBe(0)
      expect(habit(ticks, {}, changed(sunday, { per_week: 3 }, { per_week: 5 }))).toBe(0)
      expect(habit(ticks, {}, changed('2026-12-15', { per_week: 3 }, { per_week: 5 }))).toBe(0)
      // Nothing on the Monday, another cue that evening, then three times of four
      const late = ticksFrom('2026-11-23', 'kkkkk.. kkkkk.. kkkkk.. .kkk...')
      expect(habit(late, {}, changed('2026-12-14', { cue: 'après le déjeuner' }))).toBe(0)
      // From the Monday it asks three
      expect(habit(ticks, {}, changed('2026-12-14', { per_week: 3 }, { per_week: 5 }))).toBe(sunday)
      // Twenty minutes on the Sunday are not the half hour asked that morning, whatever is asked at night
      const long = { unit: 'min', target: 45, short: 30, step: 5 }
      const twenty = [...ticks, ...ticksFrom(sunday, 't')]
      const less = changed(sunday, { dose: { ...long, short: 10 } }, { dose: long })
      expect(habit(twenty, {}, less)).toBe(0)
    })

    test('the night that ends the day of a change is the one of the form before', () => {
      // In bed by 23:00, 660 minutes from noon to noon, every night of three weeks, then five of the fourth
      const by = (before: string) => ({ check: { metric: 'bedtime' as const, before } })
      const nights = (...late: ReadonlyArray<string>) =>
        new Map(Arr.map(daysFrom('2026-11-23', 28), (day) => [day, late.includes(day) ? 675 : 650]))
      const slept =
        (goal: Partial<Goal>) =>
        (...late: ReadonlyArray<string>) =>
          habit([], { facts: new Map([['bedtime', nights(...late)]]) }, goal)
      const asked = { ...by('23:00'), dose: null }
      const midweek = slept(changed('2026-12-16', by('23:30'), { ...asked, per_week: 7 }))
      // On time under both from the day after; on the 16th, a quarter past eleven was late
      expect(midweek('2026-12-14', '2026-12-16')).toBe(0)
      expect(midweek('2026-12-16')).toBe('2026-12-20')
      expect(midweek('2026-12-14', '2026-12-17')).toBe('2026-12-20')
      // On the first day of a week too: with the Monday's, four of the five asked
      const monday = slept(changed('2026-12-14', { cue: 'sans écran' }, { ...asked, per_week: 5 }))
      expect(monday('2026-12-18', '2026-12-19', '2026-12-20')).toBe('2026-12-20')
    })

    test('and one held stays held', () => {
      const ticks = ticksFrom('2026-11-23', 'kkkk... kkkk... kkkk... kkkk...')
      const more = (from: string) => changed(from, { per_week: 7 }, { per_week: 5 })
      expect(habit(ticks, {}, more('2026-12-15'))).toBe('2026-12-20')
      expect(habit(ticks, {}, more('2026-12-20'))).toBe('2026-12-20')
    })

    test('a goal closed has it the day after its week is over, as an open one does', () => {
      const ticks = ticksFrom('2026-11-23', 'kkkk... kkkk... kkkk... kkkk')
      const closed = (on: string, today: string) =>
        habit(ticks, { today }, { state: { kind: 'reached' as const, on } })
      expect(closed('2026-12-20', '2026-12-21')).toBe('2026-12-20')
      // Held by its Thursday, reached on it or on the Friday, seen for good
      expect(closed('2026-12-17', '2026-12-21')).toBe('2026-12-20')
      expect(closed('2026-12-18', '2026-12-21')).toBe('2026-12-20')
      expect(closed('2026-12-18', '2027-03-01')).toBe('2026-12-20')
      // Not before the week is over, and nothing on its way with a closed goal
      expect(closed('2026-12-20', '2026-12-20')).toBe(0)
      // Three days say too little of the last one
      expect(closed('2026-12-16', '2026-12-21')).toBe(0)
      // Opened again later, the same day
      expect(
        habit(ticks, { today: '2027-03-02' }, again('2026-12-18', '2027-03-01', 'closed'))
      ).toBe('2026-12-20')
    })

    test('stays the first ones, once a later week is lost', () => {
      const ticks = ticksFrom('2026-10-12', 'kkkk... kkkk... kkkk... kkkk... kkkk... k......')
      expect(habit(ticks)).toBe('2026-11-08')
    })

    test('is on its way with the open goal the closest to it', () => {
      const three = { ticks: ticksFrom('2026-11-30', 'kkkk... kkkk... kkkk...') }
      const one = { ticks: ticksFrom('2026-12-14', 'kkkk...') }
      const now = (...goals: ReadonlyArray<Partial<Goal>>) =>
        stands(
          featOf(
            goalFeats(
              Arr.map(goals, (goal) => read(goal)),
              TODAY
            ),
            'habit_anchored'
          )
        )
      expect(now(one, three)).toBe(3)
      expect(now(one, { ...three, ...reached })).toBe(1)
    })
  })

  describe('a rhythm found again', () => {
    const LOST = 'k...... k...... k...... k......'
    const tried = (from: string): Challenge => ({
      id: instantOf(Date.parse(`${from}T08:00:00.000Z`)),
      action: PLAY,
      lever: 'change_cue',
      from,
      idea: 'Au réveil',
    })
    const comeback = (goal: Partial<Goal>, known: Partial<Known> = {}) =>
      featOf(goalFeats([read(goal, known)], known.today ?? TODAY), 'comeback')
    // The four weeks up to Wednesday the 9th of December, then those since the change of the 10th
    const since = (written: string, today: string, goal: Partial<Goal> = {}) =>
      stands(
        comeback(
          {
            challenges: [tried('2026-12-10')],
            ticks: ticksFrom('2026-11-12', `${LOST} ${written}`),
            ...goal,
          },
          { today }
        )
      )

    test('the first time it was', () => {
      const method = methodOf([playing({ from: '2026-09-07' })], { from: '2026-09-07' })
      const ticks = [
        ...ticksFrom('2026-09-14', `${LOST} kkkk... kkkk...`),
        ...ticksFrom('2026-11-12', `${LOST} kkkk... kkkk...`),
      ]
      const challenges = [tried('2026-10-12'), tried('2026-12-10')]
      expect(comeback({ challenges, ticks, method })).toStrictEqual({
        id: 'comeback',
        title: 'Retour au sommet',
        detail: 'Après un changement, tu as retrouvé ton rythme pendant deux semaines de suite.',
        state: 'earned',
        on: '2026-10-25',
      })
      // No change, or a rhythm that never was lost
      expect(stands(comeback({ ticks, method }))).toBe(0)
      const four = 'kkkk... kkkk... kkkk... kkkk... kkkk... kkkk...'
      const steady = { challenges: [tried('2026-12-10')], ticks: ticksFrom('2026-11-12', four) }
      expect(stands(comeback(steady))).toBe(0)
    })

    test('not before its second week is over, the goal open or closed in it', () => {
      const [two, last] = ['kkkk... kkkk...', '2026-12-23']
      expect(since(two, '2026-12-24')).toBe(last)
      expect(since(two, last)).toBe(1)
      // Held by its fourth day, the 20th, and reached on the next one
      const closed = { state: { kind: 'reached' as const, on: '2026-12-21' } }
      expect(since(two, '2026-12-24', closed)).toBe(last)
      expect(since(two, last, closed)).toBe(0)
    })

    test('is on its way once the last whole week holds', () => {
      expect(since('kkkk...', '2026-12-17')).toBe(1)
      expect(since('kkkk...', '2026-12-16')).toBe(0)
      expect(since('kkk....', '2026-12-17')).toBe(0)
      expect(since('kkkk... kk.....', '2026-12-23')).toBe(1)
      expect(since('kkkk... kk.....', '2026-12-24')).toBe(0)
    })

    test('two weeks a goal was closed between are not in a row', () => {
      // Another cue on Monday the 2nd of November, held that week
      const from = '2026-11-02'
      const adapted = methodOf([playing({ from, cue: 'le soir' })], {
        former: [{ ...playing(), until: '2026-11-01' }],
      })
      const opened = (until: string, again: string, today: string) =>
        stands(
          comeback(
            {
              past: [{ ...adapted, until, ended: 'closed' }],
              method: methodOf([playing({ id: SING, from: again })], { from: again }),
              ticks: [
                ...ticksFrom('2026-10-05', `${LOST} kkkk...`),
                ...ticksFrom(again, 'kkkk... kkkk...', SING),
              ],
            },
            { today }
          )
        )
      // Closed on the 9th for four weeks: the next one held is the first
      expect(opened('2026-11-09', '2026-12-07', '2026-12-14')).toBe(1)
      expect(opened('2026-11-09', '2026-12-07', '2026-12-21')).toBe('2026-12-20')
      // Nothing from the 9th to the Saturday it was closed, open again on the Monday
      expect(opened('2026-11-14', '2026-11-16', '2026-11-23')).toBe(1)
    })
  })

  test('a hundred hours of one goal, the day they were, once it is over', () => {
    const long = { unit: 'min', target: 300, short: 60, step: 60 }
    const method = methodOf([playing({ dose: long })])
    const hours = (days: number, goal: Partial<Goal> = {}, today = TODAY) =>
      featOf(
        goalFeats(
          [
            read({ method, ticks: ticksFrom('2026-10-05', Str.repeat(days)('k')), ...goal }),
            read({ ticks: ticksFrom('2026-10-05', 'kkkkk') }),
          ],
          today
        ),
        'hours_100'
      )
    expect(hours(20)).toStrictEqual({
      id: 'hours_100',
      title: 'Cent heures',
      detail: 'Tu as cumulé 100 h sur «\u00A0Apprendre le piano\u00A0».',
      state: 'earned',
      on: '2026-10-24',
    })
    expect(stands(hours(25))).toBe('2026-10-24')
    // Ninety-five, never the hours of two goals together
    expect(stands(hours(19))).toBe(95)
    expect(stands(hours(19, reached))).toBe(3)
    // Nor a minute short of it, with an action beside it that has no length
    const beside = methodOf([playing({ dose: long }), playing({ id: SING, dose: null })])
    const nearly = [
      ...ticksFrom('2026-10-05', Str.repeat(19)('k')),
      { action: PLAY, day: '2026-10-24', amount: 299 },
      { action: SING, day: '2026-10-24' },
    ]
    expect(stands(hours(0, { method: beside, ticks: nearly }))).toBe(99)
    // The day the hundredth is noted, what is asked can still change
    expect(stands(hours(20, {}, '2026-10-24'))).toBe(95)
    expect(stands(hours(20, {}, '2026-10-25'))).toBe('2026-10-24')
    // Two actions of five hours a day, added up day by day
    const two = methodOf([playing({ dose: long }), playing({ id: SING, dose: long })])
    const twelve = Str.repeat(12)('k')
    const ticks = [...ticksFrom('2026-10-05', twelve), ...ticksFrom('2026-10-05', twelve, SING)]
    expect(stands(hours(0, { method: two, ticks }))).toBe('2026-10-14')
  })
})

describe('a lift against the weight', () => {
  const point = (day: string, e1rm_kg: number | null) => ({
    day,
    activity_id: 1,
    sets: 1,
    reps: 6,
    top_kg: 100,
    e1rm_kg,
    volume_kg: 0,
    seconds: 0,
  })
  const lift = (key: string, ...points: Progression['points']): Progression => ({
    key,
    name: 'Soulevé de terre',
    points,
  })
  const weighIns = (...days: ReadonlyArray<readonly [day: string, weight_kg: number]>) =>
    dailyWeighIns(
      Arr.map(days, ([day, weight_kg], index) => ({
        time: `${day}T06:00:00.00${index}Z`,
        day,
        weight_kg,
        body_fat_pct: null,
        muscle_mass_kg: null,
        source: null,
      }))
    )
  const DEADLIFT = 'DEADLIFT/BARBELL_DEADLIFT'

  test('is read with the last weigh-in up to its day, the morning’s when a day has two', () => {
    const lifts = [lift(DEADLIFT, point('2026-10-10', 120), point('2026-12-20', 120))]
    const body = weighIns(
      ['2026-10-01', 80],
      // A day after the lift, nearer: it changes nothing of that day
      ['2026-10-11', 81],
      ['2026-12-20', 81],
      ['2026-12-20', 79]
    )
    expect(ratiosOf(lifts, body)).toStrictEqual([
      { day: '2026-10-10', name: 'Soulevé de terre', ratio: 1.5 },
      { day: '2026-12-20', name: 'Soulevé de terre', ratio: 1.48 },
    ])
  })

  test('says nothing without a weigh-in of the 30 days before, nor an estimate', () => {
    const at = (day: string, e1rm_kg: number | null = 120) =>
      ratiosOf([lift(DEADLIFT, point('2026-10-31', e1rm_kg))], weighIns([day, 80]))
    expect(at('2026-10-31')).toHaveLength(1)
    expect(at('2026-10-01')).toHaveLength(1)
    expect(at('2026-09-30')).toStrictEqual([])
    expect(at('2026-11-01')).toStrictEqual([])
    expect(at('2026-10-31', null)).toStrictEqual([])
  })

  test('counts the lifts of several joints alone', () => {
    const keys = Arr.flatMap(
      [
        'BENCH_PRESS/BENCH_PRESS LUNGE/BARBELL_LUNGE OLYMPIC_LIFT/CLEAN ROW/T_BAR_ROW',
        `SHOULDER_PRESS/MILITARY_PRESS SQUAT/LEG_PRESS ${DEADLIFT}`,
        'CALF_RAISE/SEATED_CALF_RAISE HIP_RAISE/BARBELL_HIP_THRUST_WITH_BENCH',
        'LEG_CURL/LEG_EXTENSIONS JARVIS/DEADLIFT',
      ],
      Str.split(' ')
    )
    const counted = Arr.filter(
      keys,
      (key) =>
        ratiosOf([lift(key, point('2026-10-31', 120))], weighIns(['2026-10-31', 80])).length > 0
    )
    expect(counted).toStrictEqual(Arr.take(keys, 7))
  })
})

describe('the feats of strength', () => {
  // Two sessions a week from a Monday on, a digit a week
  const sessions = (first: string, written: string) =>
    Arr.flatMap(Str.split(written, ''), (count, index) =>
      Arr.map(Arr.take([0, 2, 4], Number(count)), (offset) => addDays(first, 7 * index + offset))
    )
  const feats = (extra: Partial<Parameters<typeof strengthFeats>[0]>) =>
    strengthFeats({ today: TODAY, days: [], target: 2, ratios: [], off: new Set(), ...extra })
  const block = (written: string, extra: Parameters<typeof feats>[0] = {}) =>
    stands(featOf(feats({ days: sessions('2026-10-19', written), ...extra }), 'strength_block_8w'))

  test('are two, one of them without a figure while no lift is measured', () => {
    expect(feats({})).toStrictEqual([
      {
        id: 'strength_15bw',
        title: 'Une fois et demie ton poids',
        detail: 'Atteins une force estimée de 1,5 fois ton poids sur un exercice polyarticulaire.',
        state: 'unmeasured',
      },
      {
        id: 'strength_block_8w',
        title: 'Huit semaines de renfo',
        detail: 'Suis le rythme prévu par ton programme pendant huit semaines de suite.',
        state: 'under_way',
        now: 0,
        target: 8,
        unit: 'semaines',
      },
    ])
  })

  test('once and a half the weight, the first day it was', () => {
    const ratio = (day: string, value: number, name = 'Soulevé de terre') => ({
      day,
      name,
      ratio: value,
    })
    const feat = (...ratios: ReadonlyArray<ReturnType<typeof ratio>>) =>
      featOf(feats({ ratios }), 'strength_15bw')
    expect(feat(ratio('2026-10-10', 1.28), ratio('2026-11-10', 1.21))).toMatchObject({
      state: 'under_way',
      now: 1.28,
      target: 1.5,
      unit: '× ton poids',
    })
    expect(
      feat(ratio('2026-12-01', 1.6), ratio('2026-10-10', 1.49), ratio('2026-11-10', 1.5, 'Squat'))
    ).toStrictEqual({
      id: 'strength_15bw',
      title: 'Une fois et demie ton poids',
      detail: 'Tu as atteint une force estimée de 1,5 fois ton poids sur «\u00A0Squat\u00A0».',
      state: 'earned',
      on: '2026-11-10',
    })
  })

  test('never on a day that is not over: a weigh-in to come could take it back', () => {
    const today = { day: TODAY, name: 'Squat', ratio: 1.5 }
    expect(featOf(feats({ ratios: [today] }), 'strength_15bw')?.state).toBe('unmeasured')
    const earlier = { ...today, day: '2026-12-23', ratio: 1.28 }
    expect(stands(featOf(feats({ ratios: [today, earlier] }), 'strength_15bw'))).toBe(1.28)
  })

  test('eight weeks of the programme one after the other, the week under way left out', () => {
    // Nine whole weeks from the 19th of October to the 20th of December, then the 21st
    expect(block('0222222222')).toBe('2026-12-20')
    expect(block('2222222202')).toBe('2026-12-13')
    expect(block('0022222222')).toBe(7)
    expect(block('2222122222')).toBe(4)
    // More than asked counts once
    expect(block('0033333333')).toBe(7)
  })

  test('a week partly in bed is asked its share, one mostly in bed is passed over', () => {
    // From Monday the 16th of November, the fifth week
    const off = (days: number) => ({ off: new Set(daysFrom('2026-11-16', days)) })
    expect(block('2222022222', off(7))).toBe('2026-12-20')
    expect(block('2222022222', off(4))).toBe('2026-12-20')
    // One session of the four or five days left, both of the six
    expect(block('2222122222', off(3))).toBe('2026-12-13')
    expect(block('2222022222', off(3))).toBe(4)
    expect(block('2222122222', off(2))).toBe('2026-12-13')
    expect(block('2222122222', off(1))).toBe(4)
    // Held in bed all the same: it counts
    expect(block('0222222222', off(7))).toBe('2026-12-20')
  })
})
