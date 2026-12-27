import { Option, Schema } from 'effect'

import type { Instant } from '../../caffeine/intake.ts'
import { parisWall } from '../../days.ts'

// The timer of an action measured in minutes, without I/O. This browser keeps its start alone, one an
// action, so that it runs on from a page to the next; the server hears of it once it is stopped.

export const timerKey = (action: Instant) => `garmin.goals.timer.${action}`

const readStart = Schema.decodeUnknownOption(Schema.FiniteFromString.check(Schema.isGreaterThan(0)))

// When it was started (epoch ms), from what was kept; null when nothing that reads as a start was
export const startOf = (kept: string | null): number | null => Option.getOrNull(readStart(kept))

// The longest time believed: past it, the timer was left on
const LONGEST_MIN = 4 * 60

// `day`: the one it was started on, in Paris. short: under a minute
export type Stopped =
  | { readonly kind: 'timed'; readonly day: string; readonly minutes: number }
  | { readonly kind: 'short' | 'forgotten'; readonly day: string }

export const stopped = (at: number, now: number): Stopped => {
  const { day } = parisWall(at)
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) {
    return { kind: 'short', day }
  }
  return minutes > LONGEST_MIN ? { kind: 'forgotten', day } : { kind: 'timed', day, minutes }
}
