import { Array as Arr, Option } from 'effect'
import { describe, expect, test } from 'vitest'

import { minuteOf, parisInstant, parisWall } from '../days.ts'

import { lightAt } from './light.ts'

// The light over whole days of Paris, minute by minute

const MINUTE = 60_000

// The lights of a day in their order, each with the clock of its first minute
const lightsOf = (day: string) => {
  const start = Option.getOrThrow(parisInstant(day, '00:00'))
  // The longest day has 25 hours
  const minutes = Arr.makeBy(25 * 60, (i) => start + i * MINUTE)
  return Arr.dedupeAdjacentWith(
    Arr.flatMap(minutes, (at) => {
      const wall = parisWall(at)
      return wall.day === day ? [{ light: lightAt(at), from: wall.clock }] : []
    }),
    (a, b) => a.light === b.light
  )
}

describe('the light of the hour', () => {
  test('is golden 45 minutes each side of the sunrise and of the sunset, from its first minute', () => {
    // The sun of that day, by the dial: 08:42 to 17:00
    expect(lightsOf('2026-12-27')).toStrictEqual([
      { light: 'night', from: '00:00' },
      { light: 'golden', from: '07:57' },
      { light: 'day', from: '09:27' },
      { light: 'golden', from: '16:15' },
      { light: 'night', from: '17:45' },
    ])
  })

  // The almanac's sun, to five minutes as the dial's (day/dial.test.ts)
  test.for([
    { day: '2026-12-21', rise: '08:41', set: '16:56' },
    { day: '2026-06-21', rise: '05:47', set: '21:58' },
    // The clocks move in the night: a day of 23 hours, one of 25
    { day: '2027-03-28', rise: '07:38', set: '20:15' },
    { day: '2027-10-31', rise: '07:36', set: '17:32' },
  ])('follows the sun of $day', ({ day, rise, set }) => {
    const [up, down] = [minuteOf(rise), minuteOf(set)]
    const lights = lightsOf(day)
    expect(Arr.map(lights, ({ light }) => light)).toStrictEqual([
      'night',
      'golden',
      'day',
      'golden',
      'night',
    ])
    for (const [i, turn] of [0, up - 45, up + 45, down - 45, down + 45].entries()) {
      const from = minuteOf(lights[i]?.from ?? '')
      expect(
        Math.abs(from - turn),
        `${lights[i]?.light} at ${lights[i]?.from}`
      ).toBeLessThanOrEqual(5)
    }
  })
})
