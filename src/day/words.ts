import { hours } from '../format.ts'

// The day's words that the server's day and the pages share, without I/O.

// « 45 min », « 2 h 04 »: a duration in the day's words, in hours from an hour up
export const minutesSaid = (minutes: number) => {
  const whole = Math.round(minutes)
  return whole < 60 ? `${whole} min` : hours(whole * 60)
}
