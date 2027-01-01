import { String as Str } from 'effect'

import { minuteOf } from '../days.ts'
import { hours } from '../format.ts'

import type { MomentState } from './day.ts'

// The day's words that the server's day and the pages share, without I/O.

// « 45 min », « 2 h 04 »: a duration in the day's words, in hours from an hour up
export const minutesSaid = (minutes: number) => {
  const whole = Math.round(minutes)
  return whole < 60 ? `${whole} min` : hours(whole * 60)
}

// The same in a sentence, a whole hour without its minutes: « 2 h 40 », « 7 h »
export const lengthWords = (minutes: number) => Str.replace(/ 00$/u, '')(minutesSaid(minutes))

// Minutes in a day
export const DAY = 24 * 60

// The evening: a session left is not one to start any more, and what is left to tick is said
export const EVENING = '20:00'

// Where the day starts, in minutes after midnight: a bedtime past midnight is the evening's
const DAWN = 5 * 60

// A clock's minutes on the day's axis, from 05:00
export const dayMinute = (clock: string) => (minuteOf(clock) - DAWN + DAY) % DAY

// Where a moment falls in the day's order, in minutes after midnight: one before 05:00 that is
// still to come (a bedtime past midnight) ends the day, one done (an early wake, a run at 04:45)
// stays at its hour. The list, the dial and the band all sort by it
export const dayOrder = (minute: number, state: MomentState) =>
  minute < DAWN && state !== 'done' ? minute + DAY : minute
