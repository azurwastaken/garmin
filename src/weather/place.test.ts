import { Array as Arr, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { PlaceJson, roundedPlace, zoneSaid } from './place.ts'
import type { Place } from './place.ts'

const isPlace = Schema.is(PlaceJson)

describe('the place the weather is asked for', () => {
  test.for([
    [48.8566, 2.3522, 48.85, 2.35],
    [48.849999, 2.374999, 48.85, 2.35],
    [48.875001, 2.375001, 48.9, 2.4],
    [-33.8688, -73.98, -33.85, -74],
    [90, -180, 90, -180],
  ] as const)(
    '%d, %d goes to the nearest point of the grid',
    ([latitude, longitude, north, east]) => {
      expect(roundedPlace({ latitude, longitude })).toStrictEqual({
        latitude: north,
        longitude: east,
      })
    }
  )

  test('no point of the grid has a third decimal', () => {
    const said = Arr.makeBy(7201, (step) =>
      String(roundedPlace({ latitude: 0, longitude: (step - 3600) / 20 + 0.0123 }).longitude)
    )
    expect(Arr.filter(said, (one) => !/^-?\d+(?:\.\d\d?)?$/u.test(one))).toStrictEqual([])
  })

  test('an exact position is no place, for the compiler as for the server', () => {
    // @ts-expect-error -- a position nobody rounded
    const exact: Place = { latitude: 48.8566, longitude: 2.3522 }
    expect(isPlace(exact)).toBe(false)
    expect(isPlace({ latitude: 91, longitude: 0 })).toBe(false)
    expect(isPlace({ latitude: 0, longitude: -181 })).toBe(false)
    expect(isPlace({ latitude: 48.85, longitude: 2.35 })).toBe(true)
  })

  test('is said with two decimals at most and its sides of the world', () => {
    expect(zoneSaid(roundedPlace({ latitude: 48.8566, longitude: 2.3522 }))).toBe(
      '48,85° N · 2,35° E'
    )
    expect(zoneSaid(roundedPlace({ latitude: -33.8688, longitude: -73.98 }))).toBe(
      '33,85° S · 74° O'
    )
    expect(zoneSaid(roundedPlace({ latitude: 0.5, longitude: 0.2 }))).toBe('0,5° N · 0,2° E')
  })
})
