import { minuteOf } from '../days.ts'
import { hours } from '../format.ts'

// The day's words that the server's day and the pages share, without I/O.

// « 45 min », « 2 h 04 »: a duration in the day's words, in hours from an hour up
export const minutesSaid = (minutes: number) => {
  const whole = Math.round(minutes)
  return whole < 60 ? `${whole} min` : hours(whole * 60)
}

// Where the day starts, in minutes after midnight: a bedtime past midnight is the evening's
export const DAWN = 5 * 60

// A clock's minutes on the day's axis, from 05:00
export const dayMinute = (clock: string) => (minuteOf(clock) - DAWN + 1440) % 1440
