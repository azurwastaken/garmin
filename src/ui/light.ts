import { Clock, Effect, Schema } from 'effect'
import { Query } from 'effect/ui'

import { minuteOf, parisWall } from '../days.ts'

import { sunOf } from './day/dial.ts'

// The light of the hour over Paris, one for the whole app: golden while the sun rises and sets, then the
// day's, then the night's. Always now's, whatever day a page shows. The theme that draws it reads
// <html data-light> (public/themes/refuge.css).

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
const DayLight = Schema.Literals(['golden', 'day', 'night'])
export type DayLight = typeof DayLight.Type

// How long it is golden before and after the sun rises, and sets (minutes)
const GOLDEN = 45

export const lightAt = (at: number): DayLight => {
  const { day, clock } = parisWall(at)
  const { rise, set } = sunOf(day)
  const minutes = minuteOf(clock)
  if (minutes < rise - GOLDEN || minutes >= set + GOLDEN) {
    return 'night'
  }
  return minutes < rise + GOLDEN || minutes >= set - GOLDEN ? 'golden' : 'day'
}

export const lightNow = Effect.map(Clock.currentTimeMillis, lightAt)

// The server's while it renders the page, which so comes in its light, then the browser's: read again
// each minute, and when the page comes back in front.
// shortcut: no query is read again offline, so the light waits for the network; a subscription if the
// app ever works without it
export class GetLight extends Query.Service<GetLight>()('light/GetLight', {
  success: DayLight,
  staleTime: '1 minute',
  refetchInterval: '1 minute',
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => lightNow))
}
