import { Array as Arr, Option, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Instant } from '../caffeine/intake.ts'

import type { SetRow } from './history.ts'
import { doneOf, logPath, logRows, mergeLogged, minutesOf, sessionsOf } from './log.ts'
import type { LoggedSession, LogSource } from './log.ts'

const path = (time: string) => logPath(time as Instant)

const log = {
  time: '2026-12-03T17:30:00.000Z',
  finished: '2026-12-03T18:20:00.000Z',
  source: 'program',
  session: 'A',
  title: 'Séance A · Lourd et lent',
  variant: 'gym',
  sets: [
    {
      exercise: 'split_squat',
      name: 'Fente bulgare',
      set: 1,
      side: 'left',
      reps: 6,
      weight_kg: 12,
      seconds: null,
      effort: 'right',
      target_reps: 6,
      target_seconds: null,
      target_kg: 12,
      equipment: 'dumbbell',
    },
    {
      exercise: 'split_squat',
      name: 'Fente bulgare',
      set: 1,
      side: 'right',
      reps: 6,
      weight_kg: 12,
      seconds: null,
      effort: 'easy',
      target_reps: 6,
      target_seconds: null,
      target_kg: 12,
      equipment: 'dumbbell',
    },
  ],
} as const

const file = (json: unknown, at = path(log.time)) => ({ path: at, json: Option.some(json) })

// A set the watch counted
const watchSet = (day: string, key: string, reps: number, side: SetRow['side'] = null) => {
  const [category, exercise_name = null] = Str.split(key, '/')
  return {
    day,
    activity_id: 7,
    idx: 0,
    category,
    exercise_name,
    reps,
    weight_kg: 10,
    duration_s: null,
    side,
  }
}

describe('the logbook’s files', () => {
  test('are a session each, its sets a row each, the day the Paris day it started', () => {
    expect(path(log.time)).toBe('strength/log/2026/2026-12-03T17-30-00.000Z.json')
    const { rows, errors } = logRows([file(log)])
    expect(errors.size).toBe(0)
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({
      session_time: log.time,
      idx: 1,
      day: '2026-12-03',
      source: 'program',
      exercise: 'split_squat',
      set_no: 1,
      side: 'right',
      reps: 6,
      weight_kg: 12,
      effort: 'easy',
      equipment: 'dumbbell',
    })
  })

  test('refuses a file not named by its time, one that is not a session, one ending before it began', () => {
    const { rows, errors } = logRows([
      file(log, 'strength/log/2026/other.json'),
      file({ time: log.time }, 'strength/log/2026/x.json'),
      file({ ...log, finished: '2026-12-03T17:00:00.000Z' }),
      { path: 'strength/log/2026/broken.json', json: Option.none() },
    ])
    expect(rows).toStrictEqual([])
    expect([...errors.keys()]).toHaveLength(4)
    expect(errors.get('strength/log/2026/other.json')).toContain('its name is not its time')
  })

  test('hold 400 sets, a side never one', () => {
    const rows = (count: number) => {
      const sets = Arr.flatten(Arr.makeBy(count, () => log.sets))
      return logRows([file({ ...log, sets })]).rows.length
    }
    expect([rows(400), rows(401)]).toStrictEqual([800, 0])
  })
})

describe('the logbook against the watch', () => {
  const sessions: Array<LoggedSession> = sessionsOf(logRows([file(log)]).rows)

  test('a free session lasts what it took, but one noted in one go', () => {
    const lasting = (source: LogSource, finished: string, sets: number) =>
      Arr.map(sessions, (session) =>
        minutesOf({
          ...session,
          source,
          finished,
          // A row a side
          sets: Arr.flatten(Arr.makeBy(sets, () => session.sets)),
        })
      )
    expect(lasting('free', '2026-12-03T17:32:00.000Z', 3)).toStrictEqual([null])
    expect(lasting('free', '2026-12-03T18:00:00.000Z', 20)).toStrictEqual([30])
    expect(lasting('home', '2026-12-03T17:32:00.000Z', 3)).toStrictEqual([2])
  })

  test('reads the rows back as sessions, newest first', () => {
    const later = { ...log, time: '2026-12-05T08:00:00.000Z', finished: '2026-12-05T08:40:00.000Z' }
    const read = sessionsOf(logRows([file(log), file(later, path(later.time))]).rows)
    expect(Arr.map(read, (session) => [session.day, session.sets.length])).toStrictEqual([
      ['2026-12-05', 2],
      ['2026-12-03', 2],
    ])
  })

  test('drops the watch’s sets of a day the logbook has, and keys a logged exercise', () => {
    const exact = new Map([['split_squat', 'LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT']])
    const merged = mergeLogged(
      {
        activities: [
          { id: 7, day: '2026-12-03' },
          { id: 8, day: '2026-12-01' },
        ],
        sets: [
          { activity_id: 7, idx: 0 },
          { activity_id: 8, idx: 0 },
        ],
      },
      sessions,
      exact
    )
    expect(Arr.map(merged.activities, (activity) => activity.id)).toStrictEqual([8, -1])
    expect(merged.watchSets).toStrictEqual([{ activity_id: 8, idx: 0 }])
    expect(merged.activities[1]).toMatchObject({ workout_name: 'Renfo A', minutes: 50 })
    expect(merged.loggedSets[0]).toMatchObject({
      activity_id: -1,
      category: 'LUNGE',
      exercise_name: 'DUMBBELL_BULGARIAN_SPLIT_SQUAT',
      reps: 6,
      weight_kg: 12,
      side: 'left',
    })
    // Without an exact key, its own line
    const own = mergeLogged({ activities: [], sets: [] }, sessions, new Map())
    expect(own.loggedSets[0]).toMatchObject({ category: 'JARVIS', exercise_name: 'SPLIT_SQUAT' })
  })

  test('finds an exercise’s sessions in the logbook, then the watch’s other days', () => {
    const watch = [
      watchSet('2026-12-03', 'CAT/K', 5),
      watchSet('2026-11-28', 'CAT/K', 8),
      watchSet('2026-11-28', 'CAT/OTHER', 8),
    ]
    const done = doneOf('split_squat', sessions, watch, new Map([['split_squat', 'CAT/K']]))
    expect(Arr.map(done, (each) => [each.day, each.sets.length])).toStrictEqual([
      ['2026-12-03', 2],
      ['2026-11-28', 1],
    ])
    expect(done[0]?.sets[1]).toStrictEqual({
      side: 'right',
      reps: 6,
      weight_kg: 12,
      seconds: null,
      effort: 'easy',
    })
    // The watch's sides too
    const sided = [
      watchSet('2026-11-28', 'CAT/K', 8, 'left'),
      watchSet('2026-11-28', 'CAT/K', 8, 'right'),
    ]
    expect(
      Arr.map(
        doneOf('split_squat', [], sided, new Map([['split_squat', 'CAT/K']]))[0]?.sets ?? [],
        (set) => set.side
      )
    ).toStrictEqual(['left', 'right'])
    expect(doneOf('split_squat', sessions, watch, new Map())).toHaveLength(1)
    expect(doneOf('dead_bug', sessions, watch, new Map())).toStrictEqual([])
  })

  test('believes the phone, not the watch, of a day the programme was followed here', () => {
    const daysOf = (source: LogSource) =>
      Arr.map(
        doneOf(
          'row',
          Arr.map(sessions, (session) => ({ ...session, source })),
          [watchSet('2026-12-03', 'CAT/ROW', 8)],
          new Map([['row', 'CAT/ROW']])
        ),
        ({ day }) => day
      )
    expect([daysOf('program'), daysOf('home'), daysOf('free')]).toStrictEqual([
      [],
      ['2026-12-03'],
      ['2026-12-03'],
    ])
  })
})
