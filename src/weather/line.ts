import { Array as Arr, Option, Order, Record as Rec, Schema, pipe } from 'effect'

import { fmt } from '../format.ts'

// The weather of the three hours to come in a few words, from what Open-Meteo answered, without I/O:
// the figures and the names of the public scales, no advice. A part whose hours are not all there is
// left out.

// What is asked, and read back by the same names
export const FORECAST = ['temperature_2m', 'precipitation_probability', 'wind_speed_10m'] as const
export const AIR = [
  'european_aqi',
  'alder_pollen',
  'birch_pollen',
  'grass_pollen',
  'mugwort_pollen',
  'olive_pollen',
  'ragweed_pollen',
] as const

const HOUR_MS = 3_600_000
// An answer serves three hours, and is read over the three that follow the moment it is read: seven
// from the one in progress
export const KEPT_MS = 3 * HOUR_MS
const AHEAD = 3
export const ASKED_HOURS = 7

// An answer: a list a field, one value an hour, `time` its instants (epoch seconds)
export const HoursJson = Schema.Struct({
  hourly: Schema.Record(Schema.String, Schema.Array(Schema.NullOr(Schema.Finite))),
})
type Hours = (typeof HoursJson.Type)['hourly']

// What was read and when; null: that call failed
export interface Sky {
  readonly read_at: number
  readonly forecast: Hours | null
  readonly air: Hours | null
}

export interface WeatherLine {
  readonly parts: ReadonlyArray<string>
  // From then on (epoch ms), no longer to be shown
  readonly until: number
}

// A field at the three hours to come; none when one of them is missing
const ahead = (
  hours: Hours | null,
  field: string,
  at: number
): Option.Option<ReadonlyArray<number>> =>
  pipe(
    Arr.zip(hours?.['time'] ?? [], hours?.[field] ?? []),
    Arr.filter(
      ([time]) => time !== null && time * 1000 > at && time * 1000 <= at + AHEAD * HOUR_MS
    ),
    Arr.map(([, value]) => Option.fromNullishOr(value)),
    Option.all,
    Option.filter((values) => values.length === AHEAD)
  )

const worst = (values: ReadonlyArray<number>) => Arr.reduce(values, 0, Order.max(Order.Number))

// The European air quality index's six classes, each up to its bound, in the words of the French index
// made from it (ATMO, arrêté du 10 juillet 2020)
const AIR_SAID = [
  [20, 'bon'],
  [40, 'moyen'],
  [60, 'dégradé'],
  [80, 'mauvais'],
  [100, 'très mauvais'],
  [Infinity, 'extrêmement mauvais'],
] as const

const airSaid = (index: number) =>
  Option.map(
    Arr.findFirst(AIR_SAID, ([to]) => index <= to),
    ([, words]) => words
  )

// Atmo France's pollen index (2 avril 2025): from how many grains a cubic metre each of the six is
// high, very high, extremely high. Nothing is said under it: the model misses most of the high days,
// so a low figure is no news
const POLLEN = {
  alder_pollen: [100, 500, 1000],
  birch_pollen: [100, 500, 1000],
  grass_pollen: [50, 250, 500],
  mugwort_pollen: [50, 250, 500],
  olive_pollen: [200, 500, 1000],
  ragweed_pollen: [50, 250, 500],
} as const
const POLLEN_SAID = ['élevé', 'très élevé', 'extrêmement élevé'] as const

// The worst of the six over the hours to come: none while no one is high
const pollenSaid = (air: Hours | null, at: number) => {
  const levels = Arr.map(Rec.toEntries(POLLEN), ([species, bounds]) =>
    Option.match(ahead(air, species, at), {
      onNone: () => 0,
      onSome: (grains) => Arr.filter(bounds, (from) => worst(grains) >= from).length,
    })
  )
  return Arr.get(POLLEN_SAID, worst(levels) - 1)
}

// Which hours, the temperature at the first, the worst of the three for the rest; null: nothing to say.
// It is said for an hour, and never past the three of its answer
export const lineOf = ({ read_at, forecast, air }: Sky, at: number): WeatherLine | null => {
  const risk = (hours: Hours | null, field: string) => Option.map(ahead(hours, field, at), worst)
  const parts = Arr.getSomes([
    Option.map(
      Option.flatMap(ahead(forecast, 'temperature_2m', at), Arr.head),
      (degrees) => `${fmt(degrees)} °C`
    ),
    Option.map(risk(forecast, 'precipitation_probability'), (percent) => `Pluie ${fmt(percent)} %`),
    Option.map(risk(forecast, 'wind_speed_10m'), (speed) => `Vent ${fmt(speed)} km/h`),
    Option.map(Option.flatMap(risk(air, 'european_aqi'), airSaid), (said) => `Air ${said}`),
    Option.map(pollenSaid(air, at), (said) => `Pollen ${said}`),
  ])
  return parts.length === 0
    ? null
    : {
        parts: [`${AHEAD} prochaines heures`, ...parts],
        until: Math.min(at + HOUR_MS, read_at + KEPT_MS),
      }
}
