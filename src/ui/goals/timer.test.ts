import { describe, expect, test } from 'vitest'

import { READ, WALK } from './testing.ts'
import { startOf, stopped, timerKey } from './timer.ts'

// The timer of an action, from what the browser kept to the day and the minutes it gives. Paris is an
// hour ahead of UTC in winter, two in summer.

const at = (iso: string) => Date.parse(iso)

describe('the timer of an action', () => {
  test('is kept apart for each action, and read back as its start', () => {
    expect(timerKey(READ)).not.toBe(timerKey(WALK))
    const start = at('2026-12-24T17:00:00.000Z')
    expect(startOf(String(start))).toBe(start)
    for (const kept of [null, '', 'abc', '0', '-5', 'NaN']) {
      expect(startOf(kept), String(kept)).toBeNull()
    }
  })

  test('gives its whole minutes, for the day it was started on', () => {
    const start = at('2026-12-24T17:00:00.000Z')
    expect(stopped(start, start + 754_000)).toStrictEqual({
      kind: 'timed',
      day: '2026-12-24',
      minutes: 12,
    })
    expect(stopped(start, start + 60_000)).toStrictEqual({
      kind: 'timed',
      day: '2026-12-24',
      minutes: 1,
    })
  })

  test('begun before midnight in Paris, is of the day it began', () => {
    // 23:50 to 00:35, in winter and in summer; then one begun at 00:10
    expect(stopped(at('2026-12-24T22:50:00.000Z'), at('2026-12-24T23:35:00.000Z'))).toStrictEqual({
      kind: 'timed',
      day: '2026-12-24',
      minutes: 45,
    })
    expect(stopped(at('2026-07-14T21:50:00.000Z'), at('2026-07-14T22:35:00.000Z'))).toStrictEqual({
      kind: 'timed',
      day: '2026-07-14',
      minutes: 45,
    })
    expect(stopped(at('2026-12-24T23:10:00.000Z'), at('2026-12-24T23:20:00.000Z'))).toStrictEqual({
      kind: 'timed',
      day: '2026-12-25',
      minutes: 10,
    })
  })

  test('gives no minutes under one, nor past four hours: it was left on', () => {
    const start = at('2026-12-24T17:00:00.000Z')
    const day = '2026-12-24'
    expect(stopped(start, start + 59_999)).toStrictEqual({ kind: 'short', day })
    // A clock put back in the meantime
    expect(stopped(start, start - 60_000)).toStrictEqual({ kind: 'short', day })
    const fourHours = 4 * 60 * 60_000
    expect(stopped(start, start + fourHours)).toStrictEqual({ kind: 'timed', day, minutes: 240 })
    expect(stopped(start, start + fourHours + 60_000)).toStrictEqual({ kind: 'forgotten', day })
  })
})
