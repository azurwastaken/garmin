import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { DayState } from './adherence.ts'
import { streakOf } from './streak.ts'

const days = (...states: ReadonlyArray<DayState>) => Arr.map(states, (state) => ({ state }))

describe('a streak', () => {
  test.for([
    ['kept up to today', days('missed', 'kept', 'kept', 'kept'), 3],
    ['today not kept yet', days('kept', 'kept', 'open'), 2],
    ['a day it does not ask for is skipped', days('kept', 'unknown', 'kept', 'open'), 2],
    ['a day missed ends it', days('kept', 'missed', 'open'), 0],
    ['before the action', days('before', 'kept', 'kept'), 2],
    ['nothing', days(), 0],
  ] as const)('%s', ([, given, expected]) => {
    expect(streakOf(given)).toBe(expected)
  })
})
