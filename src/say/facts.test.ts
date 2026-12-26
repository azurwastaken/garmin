import { Array as Arr, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import type { Thing } from '../memory/thing.ts'

import { factsOf, MAX_BYTES } from './facts.ts'

// The facts a question carries: the figures, cut short, under MAX_BYTES however long the lists are

const now = { day: '2026-12-23', clock: '10:00' }
const long = (n: number) => `${Str.repeat(40)('rappeler quelqu’un pour une chose longue ')}${n}`
const thing = (n: number, day: string): Thing => ({
  id: instantOf(n),
  text: long(n),
  due: { day, clock: '09:00' },
  done: null,
})

describe('the facts of the day', () => {
  test('keeps the figures, and the less telling out when they would pass the bound', () => {
    const board = {
      late: Arr.map(Arr.range(1, 20), (n) => thing(n, '2026-12-20')),
      today: Arr.map(Arr.range(21, 40), (n) => thing(n, '2026-12-23')),
      later: Arr.map(Arr.range(41, 60), (n) => thing(n, '2026-12-30')),
      undated: [],
      done: [],
    }
    const planned = Arr.map(Arr.range(1, 30), (n) => ({
      day: '2026-12-24',
      name: long(n),
      sport: 'running',
      estimated_duration_s: 3600,
      steps: long(n),
    }))
    const load = {
      today: '2026-12-23',
      acute_7d: 420,
      chronic_weekly_28d: 380,
      acwr: 1.11,
      weeks: [
        { week: '2026-12-21', activities: 3, distance_km: 31.2, moving_h: 3.1 },
        { week: '2026-12-14', activities: 5, distance_km: 48, moving_h: 4.9 },
        { week: '2026-12-07', activities: 4, distance_km: 40, moving_h: 4 },
      ],
    }
    const facts = factsOf({ now, morning: null, nutrition: null, planned, load, board })
    expect(new TextEncoder().encode(facts).length).toBeLessThanOrEqual(MAX_BYTES)
    expect(facts).toContain('"acwr":1.11')
    expect(facts).toContain('"minutes":60')
    expect(facts).not.toContain('2026-12-07')

    // Little to say: all of it
    expect(
      factsOf({ now, morning: null, nutrition: null, planned: [], load: null, board: null })
    ).toBe(
      '{"now":{"day":"2026-12-23","clock":"10:00"},"morning":null,"nutrition":null,"planned_7_days":[],"load":null,"memory":null}'
    )
  })
})
