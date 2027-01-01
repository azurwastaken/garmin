import { Array as Arr, Number as Num, Option } from 'effect'

import { addDays, daysBetween, earlierDay, laterDay } from '../days.ts'
import { daysIn } from '../goals/adherence.ts'
import type { Span } from '../goals/adherence.ts'

import { endOf, lastDayOf, LEAST } from './experiment.ts'
import type { Decision, Experiment, Metric, Sides } from './experiment.ts'
import { goalIn } from './linked.ts'
import { askedOf, both, GAUGES, readingOf } from './reading.ts'
import type { Reading, Reads, Unit } from './reading.ts'

// Where a trial is and what its days say, without I/O. Nothing is compared before its last day is over,
// whoever asks: a gap seen on the way would decide when to stop.

// Its measures on each side, the days of an illness left out, and what they come to
export type Outcome = {
  readonly measured: Sides<number>
  readonly ill: Sides<number>
} & (
  | { readonly kind: 'too_few' }
  | {
      readonly kind: 'compared'
      readonly unit: Unit
      readonly before: number
      readonly during: number
      readonly gap: number
      // inconclusive: a gap too small, or one no way is better of
      readonly says: 'drop' | 'inconclusive' | 'keep'
      // What its goal asked in the trial beside before it, for a regularity; null: the same, more of one and
      // less of another, or no such measure
      readonly asked: 'less' | 'more' | null
    }
)

export type State =
  | { readonly kind: 'planned' }
  // missing: the measures its days still have to give, 0 once there are enough; null: they no longer can,
  // or too few come before it
  | {
      readonly kind: 'running'
      readonly day: number
      readonly measured: Sides<number>
      readonly missing: number | null
    }
  | { readonly kind: 'over'; readonly result: Outcome }
  | ({ readonly kind: 'decided'; readonly result: Outcome } & Decision)

// Its two periods, up to the last day over
const periodsOf = (
  one: Pick<Experiment, 'baseline_days' | 'days' | 'decision' | 'from'>,
  today: string
): Sides<Span> => ({
  before: { from: addDays(one.from, -one.baseline_days), to: addDays(one.from, -1) },
  during: { from: one.from, to: earlierDay(endOf(one), addDays(today, -1)) },
})

// A day over without a measure may still have one: the watch gives a night some hours after it
const isAwaited = (one: Experiment, day: string, reads: Reads) => {
  const span = { from: day, to: day }
  const { during } = readingOf(one.measure, { before: span, during: span }, reads).sides
  return !reads.ill.has(day) && during.measured === 0
}

// The last day it can be measured: a goal closed on the way has none after its closing
const lastToCome = (one: Experiment, { goals }: Reads) =>
  Option.match(goalIn(goals, one.measure), {
    onNone: () => lastDayOf(one),
    onSome: ({ goal: { state } }) => (state.kind === 'open' ? lastDayOf(one) : state.on),
  })

const missingOf = (one: Experiment, measured: Sides<number>, reads: Reads): number | null => {
  const least = LEAST[one.measure.metric]
  const missing = Math.max(0, least.during - measured.during)
  const eve = addDays(reads.today, -1)
  const next = isAwaited(one, eve, reads) ? eve : reads.today
  // On its first day, the one awaited is the last of those before it
  const before = measured.before + (next < one.from ? 1 : 0)
  const left = Math.max(0, daysBetween(laterDay(next, one.from), lastToCome(one, reads)) + 1)
  return before < least.before || missing > left ? null : missing
}

// gain: the gap, counted up when it goes the better way; none when neither is
const saysOf = (gain: number, least: number) => {
  if (Math.abs(gain) < least) {
    return 'inconclusive'
  }
  return gain > 0 ? 'keep' : 'drop'
}

const outcomeOf = (
  metric: Metric,
  { unit, better, sides }: Reading,
  { ill, asked }: Pick<Extract<Outcome, { readonly kind: 'compared' }>, 'asked' | 'ill'>
): Outcome => {
  const least = LEAST[metric]
  const { before, during } = both(sides, ({ value }) => value)
  const measured = both(sides, (side) => side.measured)
  if (
    measured.before < least.before ||
    measured.during < least.during ||
    before === null ||
    during === null
  ) {
    return { kind: 'too_few', measured, ill }
  }
  // Rounded once: what is compared is what is shown
  const gauge = GAUGES[unit]
  const [was, is] = [Num.round(before, gauge.digits), Num.round(during, gauge.digits)]
  const gap = Num.round(is - was, gauge.digits)
  const says = saysOf(gap * better, gauge.least)
  return { kind: 'compared', measured, ill, unit, before: was, during: is, gap, says, asked }
}

export const stateOf = (one: Experiment, reads: Reads): State => {
  const { today } = reads
  const { decision } = one
  if (decision === null && today < one.from) {
    return { kind: 'planned' }
  }
  const periods = periodsOf(one, today)
  const reading = readingOf(one.measure, periods, reads)
  if (decision === null && today <= lastDayOf(one)) {
    const measured = both(reading.sides, (side) => side.measured)
    const day = daysBetween(one.from, today) + 1
    return { kind: 'running', day, measured, missing: missingOf(one, measured, reads) }
  }
  const ill = both(periods, (span) => Arr.filter(daysIn(span), (day) => reads.ill.has(day)).length)
  const asked = askedOf(one.measure, periods, reads)
  const result = outcomeOf(one.measure.metric, reading, { ill, asked })
  return decision === null ? { kind: 'over', result } : { kind: 'decided', ...decision, result }
}
