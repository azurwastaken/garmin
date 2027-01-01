import { Array as Arr, Record as Rec } from 'effect'
import { describe, expect, test } from 'vitest'

import air from './answers/air.json' with { type: 'json' }
import forecast from './answers/forecast.json' with { type: 'json' }
import { AIR, ASKED_HOURS, FORECAST, KEPT_MS, lineOf } from './line.ts'

// Open-Meteo's answers (CC BY 4.0) to the two calls of weather.ts, kept whole on 1 January 2027 at
// 02:13 UTC, for the example of its own documentation: Berlin
const READ_AT = Date.parse('2027-01-01T02:13:24Z')
const REAL = { read_at: READ_AT, forecast: forecast.hourly, air: air.hourly }

const HOUR = 3_600_000
const TEN = Date.parse('2026-12-07T09:00:00Z')
// Seven hours from ten in the morning, as they are asked; the first is under way
const hours = Arr.makeBy(ASKED_HOURS, (hour) => TEN / 1000 + hour * 3600)
// Three values for the hours to come, the others far worse: none of them may be read
const next = (...three: ReadonlyArray<number | null>) => [999, ...three, 999, 999, 999]
const FINE = {
  temperature_2m: next(11.4, 15, 18),
  precipitation_probability: next(5, 19.6, 10),
  wind_speed_10m: next(9.4, 3, 2),
  european_aqi: next(12, 20, 3),
}
const skyOf = (fields: Readonly<Record<string, ReadonlyArray<number | null>>>) => ({
  read_at: TEN,
  forecast: { time: hours, ...FINE, ...fields },
  air: { time: hours, ...FINE, ...fields },
})
const said = (fields: Readonly<Record<string, ReadonlyArray<number | null>>>) =>
  lineOf(skyOf(fields), TEN + 60_000)?.parts

describe('the line of the three hours to come', () => {
  test('is what is read by hand in two real answers, an hour at most, three from the answer', () => {
    // For 03:00, 04:00 and 05:00
    expect(lineOf(REAL, READ_AT)).toStrictEqual({
      parts: ['3 prochaines heures', '5 °C', 'Pluie 5 %', 'Vent 17 km/h', 'Air bon'],
      until: READ_AT + HOUR,
    })
    // At the answer's last minute, for 06:00, 07:00 and 08:00
    expect(lineOf(REAL, READ_AT + KEPT_MS - 60_000)).toStrictEqual({
      parts: ['3 prochaines heures', '4 °C', 'Pluie 3 %', 'Vent 16 km/h', 'Air moyen'],
      until: READ_AT + KEPT_MS,
    })
  })

  test('has the next hour’s temperature and the worst of the three for the rest', () => {
    expect(said({ birch_pollen: next(3, 120, 40) })).toStrictEqual([
      '3 prochaines heures',
      '11 °C',
      'Pluie 20 %',
      'Vent 9 km/h',
      'Air bon',
      'Pollen élevé',
    ])
  })

  test.for([
    [-0.4, '0 °C'],
    [-3.2, '−3 °C'],
    [10.5, '11 °C'],
  ] as const)('%d degrees read %s', ([degrees, words]) => {
    expect(said({ temperature_2m: next(degrees, 0, 0) })?.[1]).toBe(words)
  })

  test.for([
    [0, 'bon'],
    [20, 'bon'],
    [21, 'moyen'],
    [40, 'moyen'],
    [41, 'dégradé'],
    [60, 'dégradé'],
    [61, 'mauvais'],
    [80, 'mauvais'],
    [81, 'très mauvais'],
    [100, 'très mauvais'],
    [101, 'extrêmement mauvais'],
  ] as const)('an index of %d is « Air %s »', ([index, words]) => {
    expect(said({ european_aqi: next(0, index, 0) })?.[4]).toBe(`Air ${words}`)
  })

  // Atmo France, note méthodologique de l'indice pollen, 2 avril 2025, figure 5
  test.for([
    ['alder_pollen', 100, 500, 1000],
    ['birch_pollen', 100, 500, 1000],
    ['grass_pollen', 50, 250, 500],
    ['mugwort_pollen', 50, 250, 500],
    ['olive_pollen', 200, 500, 1000],
    ['ragweed_pollen', 50, 250, 500],
  ] as const)(
    '%s is high from %d grains, very high from %d, extremely from %d',
    ([field, ...bounds]) => {
      const pollenAt = (grains: number) => said({ [field]: next(0, 0, grains) })?.[5]
      expect(Arr.map(bounds, (bound) => [pollenAt(bound - 0.1), pollenAt(bound)])).toStrictEqual([
        [undefined, 'Pollen élevé'],
        ['Pollen élevé', 'Pollen très élevé'],
        ['Pollen très élevé', 'Pollen extrêmement élevé'],
      ])
    }
  )

  test('says the worst of the pollens, each by its own scale', () => {
    // High alone: the birch, first of the six, and the olive, with the most grains
    const high = { birch_pollen: next(120, 0, 0), olive_pollen: next(0, 0, 450) }
    expect(said({ ...high, grass_pollen: next(0, 300, 0) })?.[5]).toBe('Pollen très élevé')
    // One whose hours are not all there is not told
    expect(said({ ...high, grass_pollen: next(0, 300, null) })?.[5]).toBe('Pollen élevé')
  })

  test.for(Rec.keys(FINE))('leaves out %s alone once one of its hours is missing', (field) => {
    expect(said({ [field]: next(1, null, 1) })).toHaveLength(4)
    // Zero is none missing: a dry day, no wind, 0 °C
    expect(said({ [field]: next(0, 0, 0) })).toHaveLength(5)
  })

  test('leaves out what a call that failed would have said, then the whole line', () => {
    const sky = skyOf({})
    expect(lineOf({ ...sky, air: null }, TEN)?.parts).toHaveLength(4)
    expect(lineOf({ ...sky, forecast: null }, TEN)?.parts).toStrictEqual([
      '3 prochaines heures',
      'Air bon',
    ])
    expect(lineOf({ ...sky, forecast: null, air: null }, TEN)).toBeNull()
    // Two hours of the three are left
    expect(lineOf(sky, TEN + 4 * HOUR)).toBeNull()
  })

  test('reads the answers to its own calls: their fields, their seven hours', () => {
    expect(Rec.keys(forecast.hourly)).toStrictEqual(['time', ...FORECAST])
    expect(Rec.keys(air.hourly)).toStrictEqual(['time', ...AIR])
    expect(air.hourly.time).toHaveLength(ASKED_HOURS)
  })
})
