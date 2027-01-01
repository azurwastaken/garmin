import { Schema } from 'effect'

import { fmt } from '../format.ts'

// Where the weather is asked for: never where the user is, only the nearest point of a grid of 0.05°
// (in Paris, 5.6 km from south to north and 3.7 km from west to east). The browser rounds before
// anything leaves it; the server takes a point of the grid and nothing else.

// Twentieths of a degree, divided and never multiplied by 0.05: 963 / 20 is 48.15, 963 * 0.05 is
// 48.150000000000006
const onGrid = (degrees: number) => Math.round(degrees * 20) / 20

const degrees = (most: number) =>
  Schema.Finite.check(
    Schema.isBetween({ minimum: -most, maximum: most }),
    Schema.makeFilter((value) => onGrid(value) === value || 'position : au pas de 0,05°')
  )

// Branded, so that a position as the device gives it is no place: it does not compile
export const PlaceJson = Schema.Struct({ latitude: degrees(90), longitude: degrees(180) }).pipe(
  Schema.brand('Place')
)
export type Place = typeof PlaceJson.Type

export const roundedPlace = (position: {
  readonly latitude: number
  readonly longitude: number
}): Place =>
  PlaceJson.make({ latitude: onGrid(position.latitude), longitude: onGrid(position.longitude) })

// « 48,85° N · 2,35° E »
export const zoneSaid = ({ latitude, longitude }: Place) =>
  `${fmt(Math.abs(latitude), 2)}° ${latitude < 0 ? 'S' : 'N'} · ${fmt(Math.abs(longitude), 2)}° ${longitude < 0 ? 'O' : 'E'}`
