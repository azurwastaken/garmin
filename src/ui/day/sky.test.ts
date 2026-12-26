import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Part } from '../../day/day.ts'

import { lightOf, tintOf } from './sky.ts'

const SUN = { rise: 8 * 60, set: 18 * 60 }

describe('the light of the sky', () => {
  test('crosses from the left at its rise to the right at its set, highest halfway', () => {
    const [rise, noon, set] = Arr.map([480, 780, 1080], (minutes) => lightOf({ minutes, ...SUN }))
    expect(rise).toMatchObject({ day: true, x: 0.06 })
    expect(rise?.y).toBeCloseTo(0.62)
    expect(noon).toMatchObject({ day: true, height: 1 })
    expect(noon?.x).toBeCloseTo(0.5)
    expect(noon?.y).toBeCloseTo(0.12)
    expect(set?.x).toBeCloseTo(0.94)
  })

  test('is the moon’s from the set to the next rise, across midnight', () => {
    const evening = lightOf({ minutes: 1081, ...SUN })
    const deep = lightOf({ minutes: 60, ...SUN })
    const dawn = lightOf({ minutes: 479, ...SUN })
    expect([evening.day, deep.day, dawn.day]).toStrictEqual([false, false, false])
    expect(evening.x).toBeLessThan(deep.x)
    expect(deep.x).toBeCloseTo(0.5)
    expect(dawn.x).toBeGreaterThan(0.9)
  })
  test('takes the colour of the night before the sun, of the evening once it is down', () => {
    const tintAt = (part: Part, minutes: number) => tintOf(part, lightOf({ minutes, ...SUN }))
    expect([tintAt('morning', 420), tintAt('morning', 540)]).toStrictEqual(['night', 'morning'])
    expect([tintAt('afternoon', 900), tintAt('afternoon', 1085)]).toStrictEqual([
      'afternoon',
      'evening',
    ])
    expect([tintAt('evening', 1075), tintAt('evening', 1200)]).toStrictEqual(['evening', 'evening'])
  })
})
