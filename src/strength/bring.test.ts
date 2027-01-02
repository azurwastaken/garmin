import { expect, layer } from '@effect/vitest'
import { Array as Arr, Effect, FileSystem, Layer, Path } from 'effect'
import { TestClock } from 'effect/testing'

import { dataDir, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { Anatomy } from '../anatomy/anatomy.ts'
import type { Instant } from '../caffeine/intake.ts'
import { Ingest, Storage } from '../ingest.ts'
import { Statuses } from '../morning/statuses.ts'

import { catalogueOf } from './catalogue.ts'
import { logsOf, namesOf, planOf, readHevy } from './hevy.ts'
import { HEVY_PATH, logPath } from './log.ts'
import type { SessionLog } from './log.ts'
import { Logbook } from './logbook.ts'
import { DEFAULT_PROGRAM } from './program.ts'
import { Strength } from './strength.ts'
import type { StrengthHistory } from './strength.ts'

const TestLayer = testLayer(
  Strength.layer.pipe(
    Layer.provideMerge(Statuses.layer),
    Layer.provideMerge(Logbook.layer),
    Layer.provideMerge(Anatomy.layer),
    Layer.provideMerge(Storage)
  )
)

const NOW = Date.parse('2026-12-13T10:00:00.000Z')
const catalogue = catalogueOf(DEFAULT_PROGRAM)
const HEADER = 'title,start_time,end_time,exercise_title,set_type,weight_kg,reps,duration_seconds'
const bench = (day: string, kg: number) =>
  `Haut,"${day}, 18:30","${day}, 19:20",Bench Press (Barbell),normal,${kg},8,`
const OLD = [bench('2 Nov 2026', 60), bench('4 Nov 2026', 61), bench('6 Nov 2026', 62)]
const file = (...sessions: ReadonlyArray<string>) => Arr.join([HEADER, ...sessions], '\n')

const bring = (text: string) =>
  Effect.gen(function* () {
    const sessions = yield* readHevy(text)
    const { tied } = namesOf(sessions, catalogue)
    return yield* Logbook.use((logbook) =>
      logbook.bring((noted) => {
        const plan = planOf(sessions, { noted, now: NOW })
        return {
          add: logsOf(plan.add, tied),
          answer: {
            added: plan.add.length,
            noted: new Set(Arr.map(plan.aside, ({ day }) => day)).size,
          },
        }
      })
    )
  })

const followed = (time: string): SessionLog => ({
  time: time as Instant,
  finished: time as Instant,
  source: 'home',
  session: 'chaise-jambes',
  title: 'Jambes de coureur',
  variant: null,
  sets: [
    {
      exercise: 'wall_sit',
      name: 'Chaise contre le mur',
      set: 1,
      side: null,
      reps: null,
      weight_kg: null,
      seconds: 45,
      effort: 'right',
      target_reps: null,
      target_seconds: 45,
      target_kg: null,
      equipment: 'bodyweight',
    },
  ],
})

// Six rows of ten at 12 kg on the watch, in a session of the app's
const onWatch = (
  id: number,
  day: string,
  exercise: { readonly category: string; readonly name: string }
) =>
  Effect.gen(function* () {
    yield* rows(sql`INSERT INTO activities (id, sport, start_time, start_local, day, workout_name)
      VALUES (${id}, 'strength_training', ${`${day}T17:00:00Z`}, ${`${day}T18:00:00`}, ${day},
        'Renfo A - mer 10/01 - Lourd et lent')`)
    yield* Effect.forEach([0, 1, 2, 3, 4, 5], (idx) =>
      rows(sql`INSERT INTO strength_sets
        (activity_id, idx, category, exercise_name, reps, weight_kg, duration_s, source)
        VALUES (${id}, ${idx}, ${exercise.category}, ${exercise.name}, 10, 12, 48, 'fit')`)
    )
  })

const table = rows(sql`SELECT * FROM strength_log ORDER BY session_time, idx`)
const days = Effect.map(
  rows<{ day: string }>(sql`SELECT DISTINCT day FROM strength_log ORDER BY day`),
  Arr.map(({ day }) => day)
)
const bytes = (path: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const { join } = yield* Path.Path
    return yield* fs.readFileString(join(yield* dataDir, path))
  })

layer(TestLayer)('sessions brought in', (test) => {
  test.effect('all or none, once, taken back as if they had never come', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      const mine = yield* logbook.save(followed('2026-11-04T07:00:00.000Z'))
      const before = yield* table
      const kept = yield* bytes(logPath(mine.time))

      expect(yield* bring(file(...OLD))).toStrictEqual({ added: 2, noted: 1 })
      expect(yield* days).toStrictEqual(['2026-11-02', '2026-11-04', '2026-11-06'])
      expect(yield* bytes(logPath(mine.time))).toBe(kept)
      // The same file: nothing to add, nothing written
      const once = yield* bytes(HEVY_PATH)
      expect(yield* bring(file(...OLD))).toStrictEqual({ added: 0, noted: 3 })
      expect(yield* bytes(HEVY_PATH)).toBe(once)
      // A newer one: its new day alone
      expect(yield* bring(file(...OLD, bench('9 Nov 2026', 63)))).toStrictEqual({
        added: 1,
        noted: 3,
      })
      // One removed from the logbook, the others stay
      yield* logbook.remove('2026-11-06T17:30:00.000Z' as Instant)
      expect(yield* days).toStrictEqual(['2026-11-02', '2026-11-04', '2026-11-09'])
      const twice = yield* Effect.flip(logbook.remove('2026-11-06T17:30:00.000Z' as Instant))
      expect(twice.message).toBe('Cette séance n’est plus dans le carnet.')

      // Under the number a page left open would say: nothing is taken
      const full = yield* bytes(HEVY_PATH)
      for (const asked of [1, 3]) {
        expect((yield* Effect.flip(logbook.takeBack(asked)))._tag).toBe('ChangeRefused')
      }
      expect(yield* bytes(HEVY_PATH)).toBe(full)
      expect(yield* logbook.takeBack(2)).toBe(2)
      expect(yield* table).toStrictEqual(before)
      expect(yield* bytes(logPath(mine.time))).toBe(kept)
      yield* logbook.remove(mine.time)
    })
  )

  test.effect('a session saved while it runs is there, and its day left alone', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      const [, brought] = yield* Effect.all(
        [logbook.save(followed('2026-11-06T07:00:00.000Z')), bring(file(...OLD))],
        { concurrency: 'unbounded' }
      )
      expect(brought).toStrictEqual({ added: 2, noted: 1 })
      expect(yield* days).toStrictEqual(['2026-11-02', '2026-11-04', '2026-11-06'])
      yield* logbook.remove('2026-11-06T07:00:00.000Z' as Instant)
      yield* logbook.takeBack(2)
    })
  )

  test.effect('a file that does not read is never written over', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      yield* put(HEVY_PATH, '{"sessions": [')
      const refused = yield* Effect.flip(bring(file(...OLD)))
      expect(refused._tag).toBe('Unreadable')
      expect((yield* Effect.flip(logbook.takeBack(0)))._tag).toBe('Unreadable')
      expect(yield* bytes(HEVY_PATH)).toBe('{"sessions": [')
      expect(yield* table).toStrictEqual([])
      yield* put(HEVY_PATH, '{"sessions": []}')
    })
  )

  test.effect('an instant a session followed here has: left out, the others filed', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      yield* bring(file(...OLD))
      yield* put(
        logPath('2026-11-04T17:30:00.000Z' as Instant),
        followed('2026-11-04T17:30:00.000Z')
      )
      yield* Ingest.use((ingest) => ingest.run())
      expect(
        yield* rows(sql`SELECT day, source FROM strength_log ORDER BY session_time`)
      ).toStrictEqual([
        { day: '2026-11-02', source: 'hevy' },
        { day: '2026-11-04', source: 'home' },
        { day: '2026-11-06', source: 'hevy' },
      ])
      // The number the page shows, the table's: the one left out leaves with the others
      expect(yield* logbook.takeBack(2)).toBe(2)
      yield* logbook.remove('2026-11-04T17:30:00.000Z' as Instant)
    })
  )

  test.effect(
    'each exercise has its line: a year of it on the page, the weeks asked for Claude',
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW)
        const logbook = yield* Logbook
        const strength = yield* Strength
        yield* onWatch(9, '2024-01-10', { category: 'BENCH_PRESS', name: 'BARBELL_BENCH_PRESS' })
        yield* bring(file(bench('12 Dec 2025', 50), bench('13 Dec 2025', 51), ...OLD))
        const lines = ({ progressions }: StrengthHistory) =>
          Arr.map(progressions, ({ name, points }) => [name, Arr.map(points, ({ day }) => day)])
        const pressed = (...noted: ReadonlyArray<string>) => [
          // The watch's own are all there
          ['Développé couché à la barre', ['2024-01-10', ...noted]],
        ]
        const { history, imported } = yield* strength.view('gym')
        expect(imported).toBe(5)
        expect(lines(history)).toStrictEqual(
          pressed('2025-12-13', '2026-11-02', '2026-11-04', '2026-11-06')
        )
        expect(lines(yield* strength.history(6))).toStrictEqual(
          pressed('2026-11-02', '2026-11-04', '2026-11-06')
        )
        expect(lines(yield* strength.history(5))).toStrictEqual(pressed())
        yield* logbook.takeBack(5)
        yield* rows(sql`DELETE FROM activities`)
      })
  )

  test.effect('an activity’s exercises, as whoever noted its day has them', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      const split = { category: 'LUNGE', name: 'DUMBBELL_BULGARIAN_SPLIT_SQUAT' }
      yield* onWatch(7, '2024-01-10', split)
      yield* onWatch(8, '2026-11-02', split)
      yield* onWatch(9, '2026-12-01', split)
      yield* bring(file(...OLD))
      const mine = yield* logbook.save(followed('2026-12-01T07:00:00.000Z'))
      const lifts = yield* Effect.forEach(
        [
          { id: 7, day: '2024-01-10' },
          { id: 8, day: '2026-11-02' },
          { id: 9, day: '2026-12-01' },
          { id: 10, day: '2026-12-02' },
        ],
        (activity) => Strength.use((strength) => strength.liftsOf(activity))
      )
      expect(
        Arr.map(lifts, ({ from, exercises }) => [
          from,
          Arr.map(exercises, ({ name, summary }) => `${name}, ${summary}`),
        ])
      ).toStrictEqual([
        // A side at a time, however old
        ['watch', ['Fente bulgare, 3 × 10 à 12 kg par côté']],
        ['hevy', ['Développé couché à la barre, 8 à 60 kg']],
        ['log', ['Chaise contre le mur, 45 s']],
        ['watch', []],
      ])
      yield* logbook.takeBack(3)
      yield* logbook.remove(mine.time)
      yield* rows(sql`DELETE FROM activities`)
    })
  )
})
