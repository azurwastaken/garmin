import { Array as Arr, Number as Num, Option, pipe, Record as Rec } from 'effect'

import { addDays, daysBetween } from '../days.ts'
import { atHome, daysIn, daysOf, followedIn, isKnown, sumOf, weekOver } from '../goals/adherence.ts'
import type { ActionDay, Read, Span } from '../goals/adherence.ts'
import { doseOf, formOn, formsOf, fromNoon, methodOn } from '../goals/goal.ts'
import type { Check } from '../goals/goal.ts'
import { minutesOf, timesOf } from '../goals/practice.ts'
import { mean } from '../numbers.ts'
import type { DailyWeighIns } from '../nutrition/trend.ts'
import type { DailyRow } from '../tables.ts'
import { theilSen } from '../vision/trend.ts'

import type { Measure, Metric, Sides } from './experiment.ts'
import { goalIn } from './linked.ts'

// What each of the eight measures says of some days, without I/O: how many of them were measured, and
// what they come to. A day of a trial is judged by the night after it, which what changed that day can
// touch, never by the one before (see sleep-insights.ts, a note's night). An illness leaves its days out.

export type NightRow = Pick<
  DailyRow,
  'day' | 'hrv' | 'resting_hr' | 'sleep_s' | 'sleep_score' | 'steps'
>

export interface Reads {
  readonly today: string
  readonly daily: ReadonlyArray<NightRow>
  readonly weighIns: DailyWeighIns
  // Every goal, open or closed, whatever parts are on
  readonly goals: ReadonlyArray<Read>
  readonly ill: ReadonlySet<string>
}

// What a gap is counted in, the least that is worth a habit, and what both are rounded to
export const GAUGES = {
  points: { least: 3, digits: 1 },
  minutes: { least: 20, digits: 0 },
  ms: { least: 4, digits: 1 },
  bpm: { least: 2, digits: 1 },
  steps: { least: 1000, digits: 0 },
  kg_a_week: { least: 0.25, digits: 2 },
  percent: { least: 15, digits: 0 },
  minutes_a_week: { least: 30, digits: 0 },
  times_a_week: { least: 1, digits: 1 },
} as const
export type Unit = keyof typeof GAUGES

interface Side {
  readonly measured: number
  // Null: nothing was measured
  readonly value: number | null
}

// Its two periods read the same way. better: more of it, less of it, or neither by itself
export interface Reading {
  readonly unit: Unit
  readonly better: -1 | 0 | 1
  readonly sides: Sides<Side>
}

export const both = <A, B>({ before, during }: Sides<A>, of: (side: A) => B): Sides<B> => ({
  before: of(before),
  during: of(during),
})

// The five averaged from a value a day. after: the row it is read on, the day's own or the next morning's
const DAILY: Record<
  Exclude<Metric, 'goal_adherence' | 'goal_volume' | 'weight_slope'>,
  Omit<Reading, 'sides'> & {
    readonly after: 0 | 1
    readonly of: (row: NightRow) => number | null
  }
> = {
  sleep_score: { unit: 'points', better: 1, after: 1, of: (row) => row.sleep_score },
  sleep_h: {
    unit: 'minutes',
    better: 1,
    after: 1,
    of: ({ sleep_s }) => (sleep_s === null ? null : sleep_s / 60),
  },
  hrv: { unit: 'ms', better: 1, after: 1, of: (row) => row.hrv },
  resting_hr: { unit: 'bpm', better: -1, after: 1, of: (row) => row.resting_hr },
  // None at all: a watch not worn
  steps: { unit: 'steps', better: 1, after: 0, of: ({ steps }) => (steps === 0 ? null : steps) },
}

const averaged = ({ daily, ill }: Reads, { after, of }: (typeof DAILY)[keyof typeof DAILY]) => {
  const byDay = new Map(Arr.map(daily, (row) => [row.day, of(row)]))
  return (span: Span): Side => {
    const values = Arr.flatMap(daysIn(span), (day) => {
      const found = ill.has(day) ? null : (byDay.get(addDays(day, after)) ?? null)
      return found === null ? [] : [found]
    })
    return { measured: values.length, value: mean(values) }
  }
}

// Kilos a week, by the slope that an odd weigh-in does not tilt
const sloped =
  ({ weighIns, ill }: Reads) =>
  (span: Span): Side => {
    const points = Arr.flatMap(weighIns, ({ day, weight_kg }) =>
      span.from <= day && day <= span.to && !ill.has(day)
        ? [{ x: daysBetween(span.from, day) / 7, value: weight_kg }]
        : []
    )
    return { measured: points.length, value: theilSen(points)?.slope ?? null }
  }

// The app keeps a night on the morning it ends: here it is the one after its day, as in DAILY
const byEve = ({ goal, known }: Read): Read => {
  const facts = new Map(known.facts)
  for (const metric of ['bedtime', 'sleep_h'] as const) {
    const nights = [...(facts.get(metric) ?? [])]
    facts.set(metric, new Map(Arr.map(nights, ([day, value]) => [addDays(day, -1), value])))
  }
  return { goal, known: { ...known, facts } }
}

// The forms of an action, the day it or its method was changed a day as the others
const formsIn: typeof formsOf = (method, action) =>
  Arr.map(formsOf(method, action), (form) => ({ ...form, since: addDays(method.from, -1) }))

const NOWHERE = new Map<string, never>()

// What a goal's days say: the rates of its actions, each by the method and the form it had, in rows of
// seven; the days that count, not one spent ill, nor one an action says nothing of; and the form each
// action had on them, its first day's too, done or not
const practised = ({ goal, known }: Read, span: Span) => {
  const well = atHome({ ...known, away: NOWHERE })
  // The first day of a goal, begun or opened again, asks nothing when it goes by undone
  const asked = (one: ActionDay): ActionDay =>
    one.state === 'missed' && Option.isNone(methodOn(goal, addDays(one.day, -1)))
      ? { ...one, state: 'before' }
      : one
  const rows = Arr.flatMap(followedIn(goal, span), ({ method, span: own }) =>
    Arr.flatMap(method.actions, (action) => {
      const forms = formsIn(method, action)
      const days = Arr.map(daysOf(forms, goal.ticks, known, own), (one) => ({
        ...asked(well(one)),
        form: formOn(forms, one.day),
      }))
      return Arr.map(Arr.chunksOf(days, 7), (row) => ({ row, rate: weekOver(forms)(row).rate }))
    })
  )
  const days = Arr.flatMap(rows, ({ row }) => row)
  const unknown = Arr.filter(days, ({ state }) => state === 'unknown')
  const untold = new Set(Arr.map(unknown, ({ day }) => day))
  const told = Arr.filter(days, (one) => isKnown(one) && !untold.has(one.day))
  const counted = new Set(Arr.map(told, ({ day }) => day))
  return {
    rates: Arr.map(rows, ({ rate }) => rate),
    days: counted,
    forms: Arr.flatMap(days, ({ day, form }) => (counted.has(day) ? Option.toArray(form) : [])),
  }
}

const perHundred = (part: number, whole: number) => Option.getOrNull(Num.divide(100 * part, whole))

// The times done of those asked, in percent, as the goal's card counts them
const kept =
  (one: Read) =>
  (span: Span): Side => {
    const { rates, days } = practised(one, span)
    const { done, due } = sumOf(rates)
    return { measured: days.size, value: perHundred(done, due) }
  }

// How high a check sets its bar: so much at least; a bedtime, the minutes it leaves before noon
const barOf = (check: Check) =>
  check.metric === 'bedtime' ? 1440 - fromNoon(check.before) : check.at_least

// What the days that count ask a week, on average, all actions together: the times, how much of each unit
// and how little of it saves the day, the bar of each check
const asksOf = ({
  days,
  forms,
}: ReturnType<typeof practised>): Rec.ReadonlyRecord<string, number> =>
  pipe(
    Arr.flatMap(forms, ({ action }) => {
      const { per_week, check } = action
      const dose = doseOf(action)
      return [
        { what: 'times', much: per_week },
        ...(dose === null
          ? []
          : [
              { what: `target ${dose.unit}`, much: per_week * dose.target },
              { what: `short ${dose.unit}`, much: per_week * dose.short },
            ]),
        ...(check === null ? [] : [{ what: `check ${check.metric}`, much: barOf(check) }]),
      ]
    }),
    Arr.groupBy(({ what }) => what),
    Rec.map((all) => Num.sumAll(Arr.map(all, ({ much }) => much)) / days.size)
  )

// Whether a goal asked less in the trial than before it, or more, for its regularity: held better, it may
// only have been easier. Less or more, when all that moved of what it asks went the same way; null: nothing
// did, or some of it each way
export const askedOf = (
  measure: Measure,
  periods: Sides<Span>,
  { goals }: Reads
): 'less' | 'more' | null => {
  const one = measure.metric === 'goal_adherence' ? goalIn(goals, measure) : Option.none()
  if (Option.isNone(one)) {
    return null
  }
  const { before, during } = both(periods, (span) => asksOf(practised(byEve(one.value), span)))
  const moved = Arr.map(Rec.keys({ ...before, ...during }), (what) =>
    Num.round((during[what] ?? 0) - (before[what] ?? 0), 2)
  )
  const isMore = Arr.some(moved, (much) => much > 0)
  if (isMore === Arr.some(moved, (much) => much < 0)) {
    return null
  }
  return isMore ? 'more' : 'less'
}

// What was given a week: minutes, or times once one of either period had none
const given = (one: Read, periods: Sides<Span>): Pick<Reading, 'sides' | 'unit'> => {
  const all = timesOf(one, formsIn)
  const sides = both(periods, (span) => {
    const { days } = practised(one, span)
    return { measured: days.size, times: Arr.filter(all, ({ day }) => days.has(day)) }
  })
  const isTimed = Arr.every(
    [...sides.before.times, ...sides.during.times],
    ({ minutes }) => minutes !== null
  )
  return {
    unit: isTimed ? 'minutes_a_week' : 'times_a_week',
    sides: both(sides, ({ measured, times }) => {
      const amount = isTimed
        ? (minutesOf(times) ?? 0)
        : Arr.filter(times, ({ done }) => done).length
      return { measured, value: Option.getOrNull(Num.divide(7 * amount, measured)) }
    }),
  }
}

const NOTHING: Side = { measured: 0, value: null }

export const readingOf = (measure: Measure, periods: Sides<Span>, reads: Reads): Reading => {
  if (measure.metric === 'weight_slope') {
    return { unit: 'kg_a_week', better: 0, sides: both(periods, sloped(reads)) }
  }
  if (!('goal' in measure)) {
    const how = DAILY[measure.metric]
    const { unit, better } = how
    return { unit, better, sides: both(periods, averaged(reads, how)) }
  }
  const one = Option.map(goalIn(reads.goals, measure), byEve)
  if (Option.isNone(one)) {
    // Taken out of its file by hand
    return { unit: 'percent', better: 1, sides: both(periods, () => NOTHING) }
  }
  return measure.metric === 'goal_adherence'
    ? { unit: 'percent', better: 1, sides: both(periods, kept(one.value)) }
    : { better: 1, ...given(one.value, periods) }
}
