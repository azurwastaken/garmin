import { expect, layer } from '@effect/vitest'
import { Effect, FileSystem, Layer, Path } from 'effect'
import { TestClock } from 'effect/testing'

import { dataDir, put, testLayer } from '../../test/fixtures.ts'
import { Database } from '../db.ts'

import { Measurements } from './measurements.ts'

// The measurements' store over a temporary data/, its file written anew by each test; made-up figures

const FILE = 'measurements.json'
const FIRST = { day: '2026-12-14', waist: 78, hips: 95 }

// 00:30 in Paris on the 29th: still the 28th in UTC
const night = TestClock.setTime(Date.parse('2026-12-28T23:30:00.000Z'))

const fileText = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  return yield* fs.readFileString(path.join(yield* dataDir, FILE))
})

layer(testLayer(Measurements.layer.pipe(Layer.provideMerge(Database.layer))))(
  'Measurements',
  (test) => {
    test.effect('has nothing without a file, then the day of Paris by default', () =>
      Effect.gen(function* () {
        yield* night
        const measurements = yield* Measurements
        const nothing = { today: '2026-12-29', days: [], parts: [] }
        expect(yield* measurements.view).toStrictEqual(nothing)
        const entry = { day: '2026-12-29', waist: 77.5 }
        expect(yield* measurements.log({ change: { waist: 77.5 } })).toStrictEqual(entry)
        expect(yield* measurements.view).toMatchObject({ days: [entry] })
      })
    )

    test.effect('of two changes at once of one day loses neither', () =>
      Effect.gen(function* () {
        yield* night
        yield* put(FILE, [FIRST])
        const measurements = yield* Measurements
        const { day } = FIRST
        yield* Effect.all(
          [
            measurements.log({ day, change: { waist: 77 } }),
            measurements.log({ day, change: { left_arm: 31.2 } }),
          ],
          { concurrency: 'unbounded' }
        )
        expect((yield* measurements.view).days).toStrictEqual([
          { day, waist: 77, left_arm: 31.2, hips: 95 },
        ])
      })
    )

    test.effect('erases the sheet that was shown, once; one changed since is given back', () =>
      Effect.gen(function* () {
        yield* night
        const other = { day: '2026-12-21', hips: 94.5 }
        yield* put(FILE, [FIRST, other])
        const measurements = yield* Measurements
        const now = { ...FIRST, waist: 77 }
        yield* measurements.log({ day: FIRST.day, change: { waist: 77 } })
        expect(yield* measurements.erase(FIRST)).toStrictEqual({ kind: 'changed', entry: now })
        expect((yield* measurements.view).days).toStrictEqual([other, now])
        // Pressed twice
        const erased = { kind: 'erased' }
        expect(
          yield* Effect.all([measurements.erase(now), measurements.erase(now)], {
            concurrency: 'unbounded',
          })
        ).toStrictEqual([erased, erased])
        expect((yield* measurements.view).days).toStrictEqual([other])
      })
    )

    test.effect('writes nothing for a day to come, nor over a file that does not read', () =>
      Effect.gen(function* () {
        yield* night
        yield* put(FILE, [FIRST])
        const measurements = yield* Measurements
        const before = yield* fileText
        expect(
          yield* Effect.flip(measurements.log({ day: '2026-12-30', change: { waist: 77 } }))
        ).toMatchObject({
          _tag: 'ChangeRefused',
          message: 'Un jour à venir ne se note pas encore.',
        })
        expect(yield* fileText).toBe(before)
        const broken = '[{"day": "2026-12-14", "waist": 780}]'
        yield* put(FILE, broken)
        const unreadable = { _tag: 'Unreadable' }
        expect(yield* Effect.flip(measurements.view)).toMatchObject(unreadable)
        expect(yield* Effect.flip(measurements.log({ change: { waist: 77 } }))).toMatchObject(
          unreadable
        )
        expect(yield* Effect.flip(measurements.erase(FIRST))).toMatchObject(unreadable)
        expect(yield* fileText).toBe(broken)
      })
    )
  }
)
