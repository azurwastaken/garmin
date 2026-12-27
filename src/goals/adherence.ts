import { Array as Arr, Number as Num, Option, Order, pipe } from 'effect'

import { addDays, daysBetween, earlierDay } from '../days.ts'

import type { Facts } from './facts.ts'
import { byDay, meets } from './goal.ts'
import type { Action, Goal, Measure, Method } from './goal.ts'

// How well a method is followed, without I/O: the state of each day for each action (from the
// app's data when it can tell, else the ticks), the rates over 7 and 28 days, the measure's
// progress, and the verdict that says to keep, to adapt an action or to change the method.
// A day without data is unknown, never missed: only noting the meals is missed by not noting.

export interface Span {
  readonly from: string
  readonly to: string
}

// Every day of a span, the oldest first
export const daysIn = (span: Span): ReadonlyArray<string> => {
  const count = daysBetween(span.from, span.to) + 1
  return count < 1 ? [] : Arr.makeBy(count, (offset) => addDays(span.from, offset))
}

// open: today or the action's first day, not kept yet, neither a miss; before: a day before its
// first one, or its first one for a night, that night was over before the action existed
export type DayState = 'kept' | 'missed' | 'unknown' | 'open' | 'before'

// What the app knows as of `today` (a closed goal's: its last day); resting: the days nobody judges
// this goal's method, ill, or injured when it needs the body
export interface Known {
  readonly today: string
  readonly facts: Facts
  readonly resting: ReadonlySet<string>
}

// A night counts on the day it ends
const isNight = (action: Action) =>
  action.check?.metric === 'sleep_h' || action.check?.metric === 'bedtime'

// What the data say of an action read from them on a day: none when they say nothing
const valueOn = (action: Action, known: Known, day: string): number | null =>
  action.check === null ? null : (known.facts.get(action.check.metric)?.get(day) ?? null)

// An action is ticked by hand or read from the data, never both
const isKept = (action: Action, ticked: ReadonlySet<string>, known: Known, day: string) => {
  const { check } = action
  if (check === null) {
    return ticked.has(day)
  }
  const value = valueOn(action, known, day)
  return value !== null && meets(check, value)
}

const stateOn =
  (action: Action, ticked: ReadonlySet<string>, known: Known) =>
  (day: string): DayState => {
    if (day < action.from || (day === action.from && isNight(action))) {
      return 'before'
    }
    if (isKept(action, ticked, known, day)) {
      return 'kept'
    }
    if (day === known.today || day === action.from) {
      return 'open'
    }
    if (known.resting.has(day) || (action.check !== null && valueOn(action, known, day) === null)) {
      return 'unknown'
    }
    return 'missed'
  }

// A state a day of the span, the oldest first; the span ends by `known.today`
export const statesOf = (
  action: Action,
  ticks: Goal['ticks'],
  known: Known,
  span: Span
): ReadonlyArray<DayState> => {
  const ticked = new Set(
    Arr.flatMap(ticks, (tick) => (tick.action === action.id ? [tick.day] : []))
  )
  return Arr.map(daysIn(span), stateOn(action, ticked, known))
}

export interface Rate {
  readonly done: number
  readonly due: number
}

const NOTHING: Rate = { done: 0, due: 0 }

// A block of counted days: with k known, due is the times a week over k days of 7, rounded (7 is
// odd: no tie), none when under half the block is known; done is never over the due
const rateOf =
  (perWeek: number) =>
  (block: ReadonlyArray<DayState>): Rate => {
    const known = Arr.filter(block, (state) => state !== 'unknown').length
    const due = 2 * known < block.length ? 0 : Math.round((perWeek * known) / 7)
    return { done: Math.min(Arr.filter(block, (state) => state === 'kept').length, due), due }
  }

// One a block of 7 counted days (kept, missed, unknown), going back from the last one: the latest first
export const ratesOf = (perWeek: number, states: ReadonlyArray<DayState>): ReadonlyArray<Rate> =>
  pipe(
    states,
    Arr.filter((state) => state === 'kept' || state === 'missed' || state === 'unknown'),
    Arr.reverse,
    Arr.chunksOf(7),
    Arr.map(rateOf(perWeek))
  )

export const sumOf = (rates: ReadonlyArray<Rate>): Rate => ({
  done: Num.sumAll(Arr.map(rates, (rate) => rate.done)),
  due: Num.sumAll(Arr.map(rates, (rate) => rate.due)),
})

// Null: nothing was due
export const shareOf = (rate: Rate): number | null =>
  Option.getOrNull(Num.divide(rate.done, rate.due))

// A day drawn on /objectifs: its state, or free, a miss past what its week asked
export type ShownState = DayState | 'free'

interface ShownDay {
  readonly day: string
  readonly state: ShownState
}

// A row of 7 days drawn, and what it asked: done, the days kept, even past the due; due, the
// times a week over the days that can be asked (today too, still open), none under half of them
export interface ShownWeek {
  readonly days: ReadonlyArray<ShownDay>
  readonly rate: Rate
}

const isKnown = (state: DayState) => state !== 'unknown' && state !== 'before'

// In a row, the misses past the days still due are free, the oldest first; a row too little
// known to ask anything keeps its misses, since nothing was judged
const weekOf =
  (perWeek: number) =>
  (row: ReadonlyArray<{ readonly day: string; readonly state: DayState }>): ShownWeek => {
    const known = Arr.filter(row, (day) => isKnown(day.state)).length
    const due = 2 * known < row.length ? 0 : Math.round((perWeek * known) / 7)
    const done = Arr.filter(row, (day) => day.state === 'kept').length
    const misses = Arr.filter(row, (day) => day.state === 'missed')
    const open = Arr.filter(row, (day) => day.state === 'open').length
    const spare = due === 0 ? 0 : Math.max(0, misses.length - Math.max(0, due - done - open))
    const freed = new Set(Arr.map(Arr.take(misses, spare), (day) => day.day))
    return {
      days: Arr.map(row, (day) => (freed.has(day.day) ? { ...day, state: 'free' as const } : day)),
      rate: { done, due },
    }
  }

// The days shown in rows of 7, the oldest row first, today at the end of the last one
export const weeksOf = (
  perWeek: number,
  days: ReadonlyArray<{ readonly day: string; readonly state: DayState }>
): ReadonlyArray<ShownWeek> =>
  pipe(
    Arr.reverse(days),
    Arr.chunksOf(7),
    Arr.map((row) => weekOf(perWeek)(Arr.reverse(row))),
    Arr.reverse
  )

// A calendar week of an action as a sentence counts it: the days kept, at most the times a week, each
// of them due, over the days that can be known. held: it has all it asks
export interface Tally extends Rate {
  readonly held: boolean
}

// From its Monday, a day to come still open; `days`: every day of it already gone, and today
export const tallyOf = (
  perWeek: number,
  monday: string,
  days: ReadonlyArray<{ readonly day: string; readonly state: DayState }>
): Tally => {
  const states = new Map(Arr.map(days, ({ day, state }) => [day, state]))
  const week = Arr.map(daysIn({ from: monday, to: addDays(monday, 6) }), (day) => ({
    day,
    state: states.get(day) ?? 'open',
  }))
  const { rate } = weekOf(perWeek)(Arr.filter(week, ({ state }) => isKnown(state)))
  const done = Math.min(rate.done, perWeek)
  const due = Math.max(rate.due, done)
  return { done, due, held: due > 0 && done === due }
}

// The days in a row an action was kept, up to today or yesterday (today not kept yet does not break
// it), the days it does not ask for (unknown: an illness, no data) skipped. A day missed, or before
// the action, ends it
export const streakOf = (states: ReadonlyArray<DayState>): number => {
  const back = Arr.reverse(states)
  // Today still open: the streak runs to yesterday
  const counted = Option.contains(Arr.head(back), 'open') ? Arr.drop(back, 1) : back
  return pipe(
    counted,
    Arr.takeWhile((state) => state === 'kept' || state === 'unknown'),
    Arr.filter((state) => state === 'kept')
  ).length
}

// The days shown: two weeks, the shape a habit takes
const SHOWN_DAYS = 14

// streak: over every day since the action began; `days`: the last SHOWN_DAYS; now: what the data
// say today
export interface ActionAdherence {
  readonly action: Action
  readonly week: Rate
  readonly month: Rate
  readonly streak: number
  readonly days: ReadonlyArray<{ readonly day: string; readonly state: DayState }>
  readonly now: number | null
}

// age: the days since the method began; settled: since it or one of its actions last changed
export interface Adherence {
  readonly actions: ReadonlyArray<ActionAdherence>
  readonly week: Rate
  readonly month: Rate
  readonly age: number
  readonly settled: number
}

const actionAdherence =
  (ticks: Goal['ticks'], known: Known) =>
  (action: Action): ActionAdherence => {
    const from = earlierDay(action.from, addDays(known.today, 1 - SHOWN_DAYS))
    const span = { from, to: known.today }
    const states = statesOf(action, ticks, known, span)
    const rates = ratesOf(action.per_week, states)
    return {
      action,
      week: Option.getOrElse(Arr.head(rates), () => NOTHING),
      month: sumOf(Arr.take(rates, 4)),
      streak: streakOf(states),
      days: Arr.zipWith(
        Arr.takeRight(daysIn(span), SHOWN_DAYS),
        Arr.takeRight(states, SHOWN_DAYS),
        (day, state) => ({ day, state })
      ),
      now: valueOn(action, known, known.today),
    }
  }

export const adherenceOf = (method: Method, ticks: Goal['ticks'], known: Known): Adherence => {
  const actions = Arr.map(method.actions, actionAdherence(ticks, known))
  const changed = Arr.max(
    Arr.append(
      Arr.map(method.actions, (action) => action.from),
      method.from
    ),
    Order.String
  )
  return {
    actions,
    week: sumOf(Arr.map(actions, (action) => action.week)),
    month: sumOf(Arr.map(actions, (action) => action.month)),
    age: daysBetween(method.from, known.today),
    settled: daysBetween(changed, known.today),
  }
}

// moved null: nothing noted since the method began, or no method
export interface Progress {
  readonly now: number
  readonly share: number
  readonly moved: boolean | null
}

// What is left to go from a value: nothing once the target is reached or passed
const leftOf = (measure: Measure) => (value: number) =>
  Math.max(0, (measure.target - value) * Math.sign(measure.target - measure.start))

// The latest value noted after the method's first day, against the last one noted on or before it
// (or the start): less left to go is moved, and nothing left at all
const movedSince = (measure: Measure, values: Measure['values'], since: string) => {
  const left = leftOf(measure)
  const [before, after] = Arr.span(values, (value) => value.day <= since)
  const reference = Option.match(Arr.last(before), {
    onNone: () => measure.start,
    onSome: (value) => value.value,
  })
  return pipe(
    Arr.last(after),
    Option.map(({ value }) => left(value) === 0 || left(value) < left(reference)),
    Option.getOrNull
  )
}

// Null: nothing noted at all; since: the method's first day
export const progressOf = (measure: Measure, since: string | null): Progress | null => {
  const values = Arr.sort(measure.values, byDay)
  return pipe(
    Arr.last(values),
    Option.map(({ value }) => ({
      now: value,
      share: Num.clamp((value - measure.start) / (measure.target - measure.start), {
        minimum: 0,
        maximum: 1,
      }),
      moved: since === null ? null : movedSince(measure, values, since),
    })),
    Option.getOrNull
  )
}

export type Verdict =
  | { readonly kind: 'early' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'keep' }
  | { readonly kind: 'adapt'; readonly action: Action }
  | { readonly kind: 'change'; readonly because: 'not-followed' | 'no-result' }

const byWeek = Order.mapInput(Order.Number, (action: ActionAdherence) => shareOf(action.week) ?? 0)

// The action with the lowest 7-day rate, the first when equal; none was due: nothing to judge
const weakest = (actions: ReadonlyArray<ActionAdherence>): Verdict =>
  pipe(
    Arr.sort(
      Arr.filter(actions, (action) => action.week.due > 0),
      byWeek
    ),
    Arr.head,
    Option.match({
      onNone: () => ({ kind: 'unknown' }),
      onSome: ({ action }) => ({ kind: 'adapt', action }),
    })
  )

// The first that holds, in this order: too early, too little data, not followed, followed without
// result, it holds, else its weakest action
export const verdictOf = (adherence: Adherence, moved: boolean | null): Verdict => {
  const week = shareOf(adherence.week)
  const month = shareOf(adherence.month)
  if (adherence.settled < 7) {
    return { kind: 'early' }
  }
  if (week === null || month === null) {
    return { kind: 'unknown' }
  }
  if (adherence.settled >= 14 && week < 0.5 && month < 0.5) {
    return { kind: 'change', because: 'not-followed' }
  }
  if (adherence.age >= 28 && month >= 0.8 && moved === false) {
    return { kind: 'change', because: 'no-result' }
  }
  return week >= 0.8 ? { kind: 'keep' } : weakest(adherence.actions)
}
