import { assert, describe, it as test } from '@effect/vitest'
import { Effect } from 'effect'

import { namesSaid, since } from './account-row.ts'

// When an account last did something, and the accounts named, as said

const AT = '2026-12-26T11:00:00.000Z'
const at = Date.parse(AT)
const MINUTE = 60_000

describe('since', () => {
  test.effect('says minutes, then hours, then the date', () =>
    Effect.sync(() => {
      assert.strictEqual(since(AT, at + 20_000), 'à l’instant')
      assert.strictEqual(since(AT, at + 12 * MINUTE), 'il y a 12 min')
      assert.strictEqual(since(AT, at + 185 * MINUTE), 'il y a 3 h')
      assert.strictEqual(since(AT, at + 25 * 60 * MINUTE), 'le 26 déc. à 12:00')
    })
  )

  test.effect('says the date without a clock, or with a clock behind it', () =>
    Effect.sync(() => {
      assert.strictEqual(since(AT, null), 'le 26 déc. à 12:00')
      assert.strictEqual(since(AT, at - MINUTE), 'le 26 déc. à 12:00')
    })
  )
})

test.effect('names one, two or three accounts', () =>
  Effect.sync(() => {
    assert.strictEqual(namesSaid([]), '')
    assert.strictEqual(namesSaid(['Withings']), 'Withings')
    assert.strictEqual(namesSaid(['Withings', 'Strava']), 'Withings et Strava')
    assert.strictEqual(namesSaid(['Withings', 'Strava', 'Yazio']), 'Withings, Strava et Yazio')
  })
)
