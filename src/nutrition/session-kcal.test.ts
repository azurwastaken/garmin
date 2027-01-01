import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { PlannedSession } from './day-type.ts'
import { kcalOfSessions } from './session-kcal.ts'
import type { MeasuredSession, PricedSession } from './session-kcal.ts'

// Made-up sessions: no real health data in the repository. A body at rest burns 1 800 kcal a day,
// 1.25 a minute

const done = (session: Partial<MeasuredSession> = {}): MeasuredSession => ({
  sport: 'running',
  minutes: 48,
  km: 8,
  z45_minutes: 0,
  calories: 360,
  ...session,
})

const planned = (session: Partial<PlannedSession> = {}): PlannedSession => ({
  name: 'Footing',
  description: null,
  sport: 'running',
  steps: null,
  minutes: 40,
  km: null,
  ...session,
})

// Forty minutes at a rate beyond rest, over 6 km unless told
const at = (rate: number, session: Partial<PricedSession> = {}): PricedSession => ({
  sport: 'running',
  minutes: 40,
  km: 6,
  calories: 40 * (rate + 1.25),
  ...session,
})

const sessionsOf = (input: Partial<Parameters<typeof kcalOfSessions>[0]>) =>
  kcalOfSessions({ done: [], planned: [], before: [], resting_kcal: 1800, ...input })

// What the only session of the day comes to
const only = (input: Partial<Parameters<typeof kcalOfSessions>[0]>) => {
  const [session, ...others] = sessionsOf(input)
  expect(others).toStrictEqual([])
  return session
}

describe('a session done', () => {
  test('is the watch’s figure less what its minutes burn at rest, to the ten, never under 0', () => {
    // 48 min at rest: 60 kcal
    expect(only({ done: [done()] })).toStrictEqual({
      sport: 'running',
      kcal: 300,
      estimated: false,
    })
    expect(only({ done: [done({ calories: 364 })] })?.kcal).toBe(300)
    expect(only({ done: [done({ calories: 366 })] })?.kcal).toBe(310)
    expect(only({ done: [done({ minutes: 60, calories: 40 })] })?.kcal).toBe(0)
  })

  test.for([
    ['running', 'treadmill_running'],
    ['running', 'ultra_run'],
    ['cycling', 'road_biking'],
    ['cycling', 'virtual_ride'],
    ['cycling', 'e_bike_fitness'],
    ['cycling', 'indoor_cycling'],
    ['cycling', 'e_enduro_mtb'],
    ['cycling', 'indoor_bike'],
    ['swimming', 'lap_swimming'],
    ['cardio_training', 'indoor_cardio'],
    ['strength_training', 'strength_training'],
    [null, 'walking'],
  ] as const)('replaces the one planned: %s, recorded as %s', ([sport, recorded]) => {
    expect(
      only({ done: [done({ sport: recorded })], planned: [planned({ sport })] })
    ).toMatchObject({ sport: recorded, estimated: false })
  })

  test('is estimated from its own minutes when the watch gave no kcal', () => {
    const before = [at(8), at(8), at(8)]
    expect(only({ done: [done({ minutes: 30, calories: null })], before })).toStrictEqual({
      sport: 'running',
      kcal: 240,
      estimated: true,
    })
  })
})

describe('a session still to do', () => {
  test('stays beside one done of another sport', () => {
    expect(
      Arr.map(
        sessionsOf({ done: [done()], planned: [planned({ sport: 'strength_training' })] }),
        ({ sport, estimated }) => [sport, estimated]
      )
    ).toStrictEqual([
      ['running', false],
      ['strength_training', true],
    ])
  })

  test('costs a minute the median of its sport’s last five, on whatever ground', () => {
    const before = [
      // An easy one, and a race: they do not move it
      at(3),
      at(8, { sport: 'treadmill_running' }),
      at(20),
      // Another sport, between them
      at(1, { sport: 'road_biking' }),
      at(9),
      at(7),
      // Older than the last five
      at(30),
      at(30),
      at(30),
    ]
    expect(only({ planned: [planned()], before })).toStrictEqual({
      sport: 'running',
      kcal: 320,
      estimated: true,
    })
  })

  test('takes its km at the usual pace without its minutes, else the usual length', () => {
    // 5, 6 and 10 min a km, 40 min each; one without a distance tells no pace
    const before = [at(8, { km: 8 }), at(8, { km: 4 }), at(8, { km: 6.4 }), at(8, { km: null })]
    expect(only({ planned: [planned({ minutes: null, km: 10 })], before })?.kcal).toBe(500)
    expect(only({ planned: [planned({ minutes: null })], before })?.kcal).toBe(320)
    // A sport without a distance of its own: its length, whatever km the plan says
    const weights = Arr.makeBy(3, () => at(4, { sport: 'strength_training', km: 0 }))
    expect(
      only({
        planned: [planned({ sport: 'strength_training', minutes: null, km: 1 })],
        before: weights,
      })?.kcal
    ).toBe(160)
  })

  // Under three sessions of its own: (METs − 1) × 1.25 a minute, 45 min, 6.5 min a km
  test.for([
    ['running', { minutes: 60 }, 490],
    ['running', { minutes: null, km: 10 }, 530],
    ['running', { minutes: null }, 370],
    ['cycling', { minutes: 60 }, 450],
    ['swimming', { minutes: 60 }, 360],
    ['strength_training', { minutes: 60 }, 190],
    ['yoga', { minutes: 60 }, 300],
    [null, { minutes: null, km: 10 }, 230],
  ] as const)('costs the METs of %s without enough of its own: %o', ([sport, length, kcal]) => {
    const before = [at(30), at(30), at(30, { sport: 'road_biking' })]
    expect(only({ planned: [planned({ sport, ...length })], before })?.kcal).toBe(kcal)
  })
})
