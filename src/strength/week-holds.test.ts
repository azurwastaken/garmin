import { assert, describe, test } from '@effect/vitest'
import { Array as Arr, Number as Num, Record as Rec, String as Str } from 'effect'

import { addDays } from '../days.ts'

import { DEFAULT_PROGRAM, daysApart, weeklyTarget } from './program.ts'
import type { StrengthProgram } from './program.ts'
import { placeSessions } from './schedule.ts'

// A programme of these sessions, each of one exercise that works these structures first
const program = (
  sessions: ReadonlyArray<ReadonlyArray<string>>,
  min_hours_apart: number,
  sessions_per_week = 6
): StrengthProgram => {
  const [exercise] = DEFAULT_PROGRAM.exercises
  const [session] = DEFAULT_PROGRAM.sessions
  assert.isDefined(exercise)
  assert.isDefined(session)
  return {
    ...DEFAULT_PROGRAM,
    min_hours_apart,
    sessions_per_week,
    sessions: Arr.map(sessions, (_, at) => ({
      ...session,
      id: Str.slice(at, at + 1)('ABCDEF'),
      exercises: [`e${at}`],
    })),
    exercises: Arr.map(sessions, (primary, at) => ({
      ...exercise,
      id: `e${at}`,
      primary,
    })) as never,
  }
}
const [CHEST, BACK, QUADS, CORE] = [
  'clavicular_head_of_pectoralis_major_l',
  'latissimus_dorsi_l',
  'rectus_femoris_l',
  'rectus_abdominis_l',
]
const PROGRAMMES = {
  'one, whole body': [[CHEST, BACK, QUADS]],
  'upper, lower': [[CHEST, BACK], [QUADS]],
  'push, pull, legs': [[CHEST], [BACK], [QUADS]],
  'the same, the core in each': [
    [CHEST, CORE],
    [BACK, CORE],
    [QUADS, CORE],
  ],
}

describe('what a week can hold', () => {
  test('the rest follows the muscles the sessions share', () => {
    assert.strictEqual(daysApart(DEFAULT_PROGRAM), 2)
    assert.deepStrictEqual(
      Arr.map(Rec.toEntries(PROGRAMMES), ([name, sessions]) => [
        name,
        ...Arr.map([24, 48, 72], (hours) => daysApart(program(sessions, hours))),
      ]),
      [
        ['one, whole body', 1, 2, 3],
        ['upper, lower', 1, 1, 2],
        ['push, pull, legs', 1, 1, 1],
        ['the same, the core in each', 1, 2, 3],
      ]
    )
  })
  test('the target is the least the scheduler places, week after week', () => {
    const least = (gap: number) => {
      const [, placed] = Arr.mapAccum(
        Arr.range(0, 7),
        [] as ReadonlyArray<string>,
        (held, week) => {
          const monday = addDays('2026-12-07', 7 * week)
          const days = Arr.map(Arr.range(-1, 7), (at) => {
            const day = addDays(monday, at)
            return {
              day,
              type: 'rest' as const,
              reason: '',
              calendar: [],
              strength: held.includes(day),
              blocked: null,
            }
          })
          const { slots } = placeSessions({
            week: monday,
            today: '2026-12-07',
            days,
            target: 6,
            minDaysApart: gap,
          })
          return [[...held, ...Arr.map(slots, ({ day }) => day)], slots.length] as const
        }
      )
      return Arr.reduce(placed, 7, Num.min)
    }
    const whole = PROGRAMMES['one, whole body']
    assert.deepStrictEqual(
      Arr.map([24, 48, 72, 96], (hours) => weeklyTarget(program(whole, hours))),
      Arr.map([1, 2, 3, 4], least)
    )
    assert.deepStrictEqual(Arr.map([1, 2, 3, 4], least), [6, 3, 2, 2])
    assert.strictEqual(weeklyTarget(DEFAULT_PROGRAM), 2)
    assert.strictEqual(weeklyTarget({ ...DEFAULT_PROGRAM, sessions_per_week: 6 }), 3)
  })
})
