import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Array as Arr } from 'effect'

import { indexAt, kmStep } from './race-profile.ts'
import type { TrackPoint } from './track.ts'

// The profile's arithmetic: the course point at a distance, the step of its km labels

const track: ReadonlyArray<TrackPoint> = Arr.map(
  [0, 25, 50, 75, 100, 400],
  (metres) => [6, 45, 1000, metres, null] as const
)

describe('indexAt', () => {
  test.effect('finds the nearest course point, the ends included', () =>
    Effect.sync(() => {
      assert.strictEqual(indexAt(track, 0), 0)
      assert.strictEqual(indexAt(track, 37), 1)
      assert.strictEqual(indexAt(track, 38), 2)
      assert.strictEqual(indexAt(track, 260), 5)
      assert.strictEqual(indexAt(track, 9999), 5)
      assert.strictEqual(indexAt(track, -5), 0)
    })
  )
})

describe('kmStep', () => {
  test.effect('keeps about one label every 72 px, on a round step', () =>
    Effect.sync(() => {
      assert.strictEqual(kmStep(26.3, 312), 10)
      assert.strictEqual(kmStep(26.3, 600), 5)
      assert.strictEqual(kmStep(9.5, 312), 5)
      assert.strictEqual(kmStep(42.2, 900), 5)
      assert.strictEqual(kmStep(170, 312), 50)
    })
  )
})
