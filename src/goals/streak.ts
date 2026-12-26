import { Array as Arr, Option, pipe } from 'effect'

import type { DayState } from './adherence.ts'

// A streak, without I/O: the days in a row an action was kept, up to today or yesterday (today not
// kept yet does not break it), the days it does not ask for (unknown: an illness, no data) skipped.
// A day missed, or before the action, ends it.

export const streakOf = (days: ReadonlyArray<{ readonly state: DayState }>): number => {
  const back = Arr.reverse(days)
  // Today still open: the streak runs to yesterday
  const counted = Option.exists(Arr.head(back), (day) => day.state === 'open')
    ? Arr.drop(back, 1)
    : back
  return pipe(
    counted,
    Arr.takeWhile((day) => day.state === 'kept' || day.state === 'unknown'),
    Arr.filter((day) => day.state === 'kept')
  ).length
}
