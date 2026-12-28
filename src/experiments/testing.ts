import { Array as Arr } from 'effect'

import { instantOf } from '../caffeine/intake.ts'
import { daysIn } from '../goals/adherence.ts'
import { dailyWeighIns } from '../nutrition/trend.ts'

import type { Experiment } from './experiment.ts'
import type { NightRow, Reads } from './reading.ts'

// A made-up trial for the tests: the last coffee before 14:00, fourteen days from Monday the 16th of
// November 2026, compared to the 28 before them

export const COFFEE = instantOf(Date.parse('2026-11-16T07:00:00.000Z'))

export const trialOf = (extra: Partial<Experiment> = {}): Experiment => ({
  id: COFFEE,
  title: 'Le dernier café avant 14 h',
  intervention: 'Je prends mon dernier café avant 14 h.',
  hypothesis: 'Mon score de sommeil sera-t-il plus élevé ?',
  measure: { metric: 'sleep_score' },
  from: '2026-11-16',
  days: 14,
  baseline_days: 28,
  decision: null,
  ...extra,
})

// The rows of some days, one value of theirs measured, each of those given in its turn
export const rowsOf = (
  from: string,
  to: string,
  key: Exclude<keyof NightRow, 'day'>,
  values: ReadonlyArray<number | null>
): ReadonlyArray<NightRow> => {
  const none = { hrv: null, resting_hr: null, sleep_s: null, sleep_score: null, steps: null }
  return Arr.map(daysIn({ from, to }), (day, index) => ({
    day,
    ...none,
    [key]: values[index % values.length] ?? null,
  }))
}

// What the app knows as of a day: nothing measured, no illness and no goal, unless said
export const readsOn = (today: string, extra: Partial<Reads> = {}): Reads => ({
  today,
  daily: [],
  weighIns: dailyWeighIns([]),
  goals: [],
  ill: new Set(),
  ...extra,
})
