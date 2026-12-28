import { Array as Arr, Option } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Goal } from '../goals/goal.ts'
import { timesOf } from '../goals/practice.ts'
import {
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from '../goals/testing.ts'
import type { Progression } from '../strength/history.ts'

import { goalRecords, liftRecords } from './records.ts'

// The records, on made-up days up to Thursday the 24th of December 2026

const TODAY = '2026-12-24'

describe('the records of a goal', () => {
  const records = (goal: Partial<Goal>, today = TODAY) => {
    const one = { goal: pianoGoal(goal), known: knownOn(today) }
    return Option.getOrNull(goalRecords(one, timesOf(one)))
  }

  test('are its best week from Monday to Sunday, its longest row of weeks, its longest session', () => {
    // From Monday the 5th of October: three weeks held, one lost, one held; an hour and a quarter on
    // Sunday the 1st of November, then the week from the 14th of December, the best
    const ticks = [
      ...ticksFrom('2026-10-05', 'kkkkk.. kkkkk.. kkkkk.. k......'),
      { action: PLAY, day: '2026-11-01', amount: 75 },
      ...ticksFrom('2026-11-02', 'kkkkk..'),
      ...ticksFrom('2026-12-14', 'kkk.kkt'),
    ]
    expect(records({ ticks })).toStrictEqual({
      id: PIANO,
      title: 'Apprendre le piano',
      best_week: { week: '2026-12-14', times: 6, minutes: 245 },
      longest_row: 3,
      longest: { day: '2026-11-01', minutes: 75 },
    })
  })

  test('may be the week under way; the first of two alike is kept', () => {
    // Two weeks of four times, then five in the one under way
    const two = ticksFrom('2026-12-07', 'kkkk... kkkk...')
    expect(records({ ticks: two })?.best_week.week).toBe('2026-12-07')
    expect(records({ ticks: two })?.longest?.day).toBe('2026-12-07')
    const method = methodOf([playing(), playing({ id: SING })])
    const ticks = [
      ...two,
      ...ticksFrom('2026-12-21', 'kkk'),
      ...ticksFrom('2026-12-21', 'kk', SING),
    ]
    // The two of a day are two sessions of 45 minutes, not one of 90
    expect(records({ method, ticks })).toMatchObject({
      best_week: { week: '2026-12-21', times: 5, minutes: 225 },
      longest: { day: '2026-12-07', minutes: 45 },
    })
  })

  test('count the times their minutes come from alone', () => {
    // Played five times, sung seven, without a length
    const method = methodOf([playing(), playing({ id: SING, dose: null, per_week: 7 })])
    const ticks = [
      ...ticksFrom('2026-12-14', 'kkkkk..'),
      ...ticksFrom('2026-12-14', 'kkkkkkk', SING),
    ]
    expect(records({ method, ticks })?.best_week).toStrictEqual({
      week: '2026-12-14',
      times: 5,
      minutes: 225,
    })
  })

  test('are by the minutes, not by the times, when it is counted in minutes', () => {
    // Five short days, then two whole ones
    const ticks = [...ticksFrom('2026-12-07', 'sssss'), ...ticksFrom('2026-12-14', 'kk')]
    expect(records({ ticks })?.best_week).toStrictEqual({
      week: '2026-12-14',
      times: 2,
      minutes: 90,
    })
  })

  test('have no row before a first week held, and a day too short is no time', () => {
    const ticks = [...ticksFrom('2026-12-14', 'k'), { action: PLAY, day: '2026-12-15', amount: 5 }]
    expect(records({ ticks })).toMatchObject({
      best_week: { week: '2026-12-14', times: 1, minutes: 50 },
      longest_row: null,
    })
    // Nor on the Sunday of that week, which is not over
    const held = { ticks: ticksFrom('2026-12-14', 'kkkkk..') }
    expect(records(held, '2026-12-20')?.longest_row).toBeNull()
    expect(records(held, '2026-12-21')?.longest_row).toBe(1)
  })

  test('count times when nothing of it was counted in minutes', () => {
    // Its row is the longest of its actions, the first of them never done
    const method = methodOf([
      playing({ id: SING, dose: null }),
      playing({ dose: null, per_week: 2 }),
    ])
    const ticks = ticksFrom('2026-12-07', 'kk..... kkk....')
    expect(records({ method, ticks })).toMatchObject({
      best_week: { week: '2026-12-14', times: 3, minutes: null },
      longest_row: 2,
      longest: null,
    })
  })

  test('keep the longest row of a method since replaced', () => {
    const past = [
      {
        ...methodOf([playing({ id: SING })]),
        until: '2026-11-08',
        ended: 'replaced' as const,
      },
    ]
    const method = methodOf([playing({ from: '2026-11-09' })], { from: '2026-11-09' })
    const ticks = [
      // Four weeks, then a fifth to its last day, a Sunday
      ...ticksFrom('2026-10-05', 'kkkkk.. kkkkk.. kkkkk.. kkkkk.. kkkkk..', SING),
      ...ticksFrom('2026-12-07', 'kkkkk.. kkkkk..'),
    ]
    expect(records({ past, method, ticks })?.longest_row).toBe(5)
  })

  test('are none before its first day', () => {
    expect(records({})).toBeNull()
    expect(records({ method: null })).toBeNull()
  })
})

describe('the records of the lifts', () => {
  const point = (day: string, top_kg: number | null, e1rm_kg: number | null) => ({
    day,
    activity_id: 1,
    sets: 1,
    reps: 5,
    top_kg,
    e1rm_kg,
    volume_kg: 0,
    seconds: 0,
  })
  const lift = (name: string, ...points: Progression['points']): Progression => ({
    key: `SQUAT/${name}`,
    name,
    points,
  })

  test('are the heaviest load and the best estimate of each, the heaviest lift first', () => {
    const found = liftRecords([
      lift('Fente', point('2026-10-01', 18, 21.6), point('2026-10-08', 16, 22.4)),
      lift('Presse', point('2026-10-01', 80, 96)),
      // Twenty repetitions estimate nothing, and an older estimate is under the load since lifted
      lift('Chaise', point('2026-10-01', 40, null)),
      lift('Mollets', point('2026-10-01', 8, 11.2), point('2026-10-08', 12, null)),
      lift('Gainage', point('2026-10-01', null, null)),
      lift('Goblet', point('2026-10-01', 18, 20)),
    ])
    expect(Arr.map(found, ({ key: _key, ...record }) => record)).toStrictEqual([
      { name: 'Presse', top_kg: 80, e1rm_kg: 96 },
      { name: 'Chaise', top_kg: 40, e1rm_kg: null },
      { name: 'Fente', top_kg: 18, e1rm_kg: 22.4 },
      { name: 'Goblet', top_kg: 18, e1rm_kg: 20 },
      { name: 'Mollets', top_kg: 12, e1rm_kg: null },
    ])
  })
})
