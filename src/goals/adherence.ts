import { Array as Arr, Number as Num, Option, Order, pipe } from 'effect'

import { addDays, daysBetween, earlierDay, laterDay, mondayOf, sundayBy } from '../days.ts'

import type { Facts } from './facts.ts'
import { byDay, doseOf, formOn, formsOf, meets, runOf, spansOf } from './goal.ts'
import type { Action, Dose, Form, Goal, Measure, Method } from './goal.ts'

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

// The methods a goal followed among some days, the oldest first, each with its own of them: the present
// one goes on to the last, or to the goal's own last day once it is closed
export const followedIn = (
  goal: Goal,
  { from, to }: Span
): ReadonlyArray<{ readonly method: Method; readonly span: Span }> => {
  const last = goal.state.kind === 'open' ? to : earlierDay(to, goal.state.on)
  return Arr.flatMap(spansOf(goal), ({ method, until }) => {
    const span = { from: laterDay(from, method.from), to: earlierDay(last, until ?? last) }
    return span.from > span.to ? [] : [{ method, span }]
  })
}

// kept: ticked whole, or its data meet the check; saved: ticked under the target of its dose, but no
// less than its short version; open: today or a day to come, not done yet, no miss; before: a day
// before its first one, or its first one when it went by undone (chosen in the evening, it asks nothing
// of that day) or for a night, over before the action existed
export type DayState = 'kept' | 'saved' | 'missed' | 'unknown' | 'open' | 'before'

// A day that holds, whole or saved by its short version
export const isDone = (state: ShownState): boolean => state === 'kept' || state === 'saved'

export type Away = 'holiday' | 'travel'

// What the app knows as of `today` (a closed goal once judged: its last day); resting: the days nobody
// judges this goal's method, ill, or injured when it needs the body; away: a trip or a holiday, the week
// ahead included, which excuses nothing and says nothing of a dose; hard: whether a day followed a short
// night or had a hard or a long session, absent when nobody can tell
export interface Known {
  readonly today: string
  readonly facts: Facts
  readonly resting: ReadonlySet<string>
  readonly away: ReadonlyMap<string, Away>
  readonly hard: ReadonlyMap<string, boolean>
}

// How far ahead a trip is known: the seven days from today
export const DAYS_AHEAD = 6

// A night counts on the day it ends
export const isNight = (action: Action) =>
  action.check?.metric === 'sleep_h' || action.check?.metric === 'bedtime'

// What the data say of an action read from them on a day: none when they say nothing
export const valueOn = (action: Action, known: Known, day: string): number | null =>
  action.check === null ? null : (known.facts.get(action.check.metric)?.get(day) ?? null)

// The days an action was ticked, each with its amount when one was said
type Noted = ReadonlyMap<string, number | null>
const notedOf = (ticks: Goal['ticks'], id: Action['id']): Noted =>
  new Map(
    Arr.flatMap(ticks, ({ action, day, amount }) =>
      action === id ? [[day, amount ?? null] as const] : []
    )
  )

// An action's day: what a time of it asked then, and how much was done (a tick alone is a whole one);
// both null without a dose
export interface ActionDay {
  readonly day: string
  readonly state: DayState
  readonly dose: Dose | null
  readonly amount: number | null
}

const NO_DAY = { state: 'before', dose: null, amount: null } as const

// What so much of a dose makes of its day; null: too little to save it
export const reachedBy = (dose: Dose, amount: number): 'kept' | 'saved' | null => {
  if (amount >= dose.target) {
    return 'kept'
  }
  return amount >= dose.short ? 'saved' : null
}

// An action is ticked by hand or read from the data, never both; null: not done
const doneOn = (
  action: Action,
  value: number | null,
  ticked: boolean,
  amount: number | null
): 'kept' | 'saved' | null => {
  const { check } = action
  if (check !== null) {
    return value !== null && meets(check, value) ? 'kept' : null
  }
  if (!ticked) {
    return null
  }
  const dose = doseOf(action)
  return dose === null || amount === null ? 'kept' : reachedBy(dose, amount)
}

// A day judged by the form in force then, by what it asked and not by what is asked today
const dayOn =
  (forms: ReadonlyArray<Form>, noted: Noted, known: Known) =>
  (day: string): ActionDay =>
    Option.match(formOn(forms, day), {
      onNone: () => ({ day, ...NO_DAY }),
      onSome: ({ action, since }) => {
        const dose = doseOf(action)
        const ticked = noted.has(day)
        const amount = ticked && dose !== null ? (noted.get(day) ?? dose.target) : null
        // A closed goal reads nothing of the days after its last one
        const value = day > known.today ? null : valueOn(action, known, day)
        const stateNow = (): DayState => {
          if (day === since && isNight(action)) {
            return 'before'
          }
          const done = doneOn(action, value, ticked, amount)
          if (done !== null) {
            return done
          }
          if (day >= known.today) {
            return 'open'
          }
          if (day === since) {
            return 'before'
          }
          return known.resting.has(day) || (action.check !== null && value === null)
            ? 'unknown'
            : 'missed'
        }
        return { day, state: stateNow(), dose, amount }
      },
    })

// The days of the span for some forms of one action, the oldest first
export const daysOf = (
  forms: Arr.NonEmptyReadonlyArray<Form>,
  ticks: Goal['ticks'],
  known: Known,
  span: Span
): ReadonlyArray<ActionDay> =>
  Arr.map(daysIn(span), dayOn(forms, notedOf(ticks, Arr.headNonEmpty(forms).action.id), known))

// Their states alone
export const statesOf = (
  forms: Arr.NonEmptyReadonlyArray<Form>,
  ticks: Goal['ticks'],
  known: Known,
  span: Span
): ReadonlyArray<DayState> => Arr.map(daysOf(forms, ticks, known, span), (day) => day.state)

export interface Rate {
  readonly done: number
  readonly due: number
}

const NOTHING: Rate = { done: 0, due: 0 }

// The times a week over the days known of a row, rounded (7 is odd: no tie), none when they are
// under half of it
export const dueOf = (perWeek: number, known: number, days: number) =>
  2 * known < days ? 0 : Math.round((perWeek * known) / 7)

// A block of counted days; done is never over the due
const rateOf =
  (perWeek: number) =>
  (block: ReadonlyArray<DayState>): Rate => {
    const known = Arr.filter(block, (state) => state !== 'unknown').length
    const due = dueOf(perWeek, known, block.length)
    return { done: Math.min(Arr.filter(block, isDone).length, due), due }
  }

const isCounted = (state: DayState) => state !== 'open' && state !== 'before'

// One a block of 7 counted days (done, missed, unknown), going back from the last one: the latest first
export const ratesOf = (perWeek: number, states: ReadonlyArray<DayState>): ReadonlyArray<Rate> =>
  pipe(states, Arr.filter(isCounted), Arr.reverse, Arr.chunksOf(7), Arr.map(rateOf(perWeek)))

// A row of days as one block, whatever its length: cut by sevens, the few days left of a week half lost
// would speak for all of it
export const rateOver = (perWeek: number, states: ReadonlyArray<DayState>): Rate =>
  rateOf(perWeek)(Arr.filter(states, isCounted))

export const sumOf = (rates: ReadonlyArray<Rate>): Rate => ({
  done: Num.sumAll(Arr.map(rates, (rate) => rate.done)),
  due: Num.sumAll(Arr.map(rates, (rate) => rate.due)),
})

// Null: nothing was due
export const shareOf = (rate: Rate): number | null =>
  Option.getOrNull(Num.divide(rate.done, rate.due))

// A day drawn on /objectifs: its state, or free, a miss past what its week asked
export type ShownState = DayState | 'free'

export type ShownDay = Omit<ActionDay, 'state'> & { readonly state: ShownState }

// A week of 7 days: done, every day done, even past what was asked; due, the times a week over the days
// that can be asked, open ones too
export interface ShownWeek {
  readonly days: ReadonlyArray<ShownDay>
  readonly rate: Rate
}

export const isKnown = ({ state }: ActionDay) => state !== 'unknown' && state !== 'before'

// In a row, the misses past the days still due are free, the oldest first; a row that asks for nothing
// keeps its misses, since nothing was judged
const weekOf = (due: number, row: ReadonlyArray<ActionDay>): ShownWeek => {
  const done = Arr.filter(row, (day) => isDone(day.state)).length
  const misses = Arr.filter(row, (day) => day.state === 'missed')
  const open = Arr.filter(row, (day) => day.state === 'open').length
  const spare = due === 0 ? 0 : Math.max(0, misses.length - Math.max(0, due - done - open))
  const freed = new Set(Arr.map(Arr.take(misses, spare), (day) => day.day))
  return {
    days: Arr.map(row, (day) => (freed.has(day.day) ? { ...day, state: 'free' as const } : day)),
    rate: { done, due },
  }
}

// The times a week still running can no longer reach once every day left is done; none, or under it: it
// can. A miss of such a week is one of them (see weekOf)
export const shortOf = ({ days, rate }: ShownWeek): number =>
  rate.due - rate.done - Arr.filter(days, (day) => day.state === 'open').length

// Rows of 7 days, the oldest first, today at the end of the last one
const rowsOf = (days: ReadonlyArray<ActionDay>): ReadonlyArray<ReadonlyArray<ActionDay>> =>
  pipe(Arr.reverse(days), Arr.chunksOf(7), Arr.map(Arr.reverse), Arr.reverse)

// The days shown, a week a row; a row known for less than half asks for nothing
export const weeksOf = (
  perWeek: number,
  days: ReadonlyArray<ActionDay>
): ReadonlyArray<ShownWeek> =>
  Arr.map(rowsOf(days), (row) =>
    weekOf(dueOf(perWeek, Arr.filter(row, isKnown).length, row.length), row)
  )

// The last seven days of an action, today's included, as its card counts them
export const lastDaysRow = ({
  action,
  days,
}: Pick<ActionAdherence, 'action' | 'days'>): Option.Option<ShownWeek> =>
  Arr.last(weeksOf(action.per_week, days))

// A calendar week, Monday to Sunday: done, at most the times a week, so that no week makes up for
// another; due over its days known, however few, and never under what was done; judged: at least half of
// its days are known
export interface CalendarWeek extends ShownWeek {
  readonly judged: boolean
}

// It has all it asks: nothing more to do of it
export const isHeld = ({ done, due }: Rate) => due > 0 && done >= due

// Whether its week still asks for it on the last of its days
export const isAsked = ({
  days,
  this_week: week,
}: Pick<ActionAdherence, 'days' | 'this_week'>): boolean =>
  Option.exists(Arr.last(days), ({ state }) => state === 'open') && !isHeld(week.rate)

// Amounts added up, against what was asked, in the dose's unit
export interface Volume {
  readonly done: number
  readonly due: number
  readonly unit: string
}

// What a row of days asked: its times due, each of the mean target of its days known, one without a
// dose asking for nothing. So a target raised in the middle changes nothing of the days before
const askedOf = (perWeek: number, row: ReadonlyArray<ActionDay>): number => {
  const known = Arr.filter(row, isKnown)
  const targets = Num.sumAll(Arr.map(known, ({ dose }) => dose?.target ?? 0))
  return Option.getOrElse(
    Num.divide(dueOf(perWeek, known.length, row.length) * targets, known.length),
    () => 0
  )
}

// Every amount counts, even one too small to save its day; null once the last day has no dose
export const volumeOf = (perWeek: number, row: ReadonlyArray<ActionDay>): Volume | null =>
  pipe(
    Arr.last(row),
    Option.flatMap((day) => Option.fromNullOr(day.dose)),
    Option.map(({ unit }) => ({
      done: Num.round(Num.sumAll(Arr.map(row, ({ amount }) => amount ?? 0)), 2),
      due: Num.round(askedOf(perWeek, row), 2),
      unit,
    })),
    Option.getOrNull
  )

// How a finished week stands in the row: all it asked was done, a joker stands in for it, it ended the
// row for want of one, it was missed with no row to end, or too few of its days are known and it is
// passed over
type Standing = 'held' | 'joker' | 'lost' | 'missed' | 'passed'

// The finished weeks in a row, the jokers left, and the last of the weeks (null before the first one)
export interface Series {
  readonly weeks: number
  readonly jokers: number
  readonly last: (ShownWeek & { readonly stands: Standing }) | null
}

const STEADY = 0.8
const STEADY_WEEKS = 4
const MAX_JOKERS = 2

// steady: the weeks in a row at 80 % or more since they last earned a joker
interface Row extends Series {
  readonly steady: number
}

// Four weeks in a row at 80 % or more earn a joker, two at most, before the last of them needs one. It
// stands in for a week not held, which adds nothing to the row, only when there is a row to save
const afterWeek = (row: Row, { days, rate, judged }: CalendarWeek): Row => {
  const last = (stands: Standing) => ({ days, rate, stands })
  if (!judged) {
    return { ...row, last: last('passed') }
  }
  const run = (shareOf(rate) ?? 0) >= STEADY ? row.steady + 1 : 0
  const earned = run === STEADY_WEEKS
  const steady = earned ? 0 : run
  const jokers = Math.min(MAX_JOKERS, row.jokers + (earned ? 1 : 0))
  if (isHeld(rate)) {
    return { weeks: row.weeks + 1, jokers, steady, last: last('held') }
  }
  if (row.weeks === 0) {
    return { weeks: 0, jokers, steady, last: last('missed') }
  }
  return jokers > 0
    ? { weeks: row.weeks, jokers: jokers - 1, steady, last: last('joker') }
    : { weeks: 0, jokers, steady, last: last('lost') }
}

const NO_WEEK: Row = { weeks: 0, jokers: 0, last: null, steady: 0 }

// Over the finished weeks, the oldest first
export const seriesOf = (over: ReadonlyArray<CalendarWeek>): Series => {
  const { steady: _steady, ...series } = Arr.reduce(over, NO_WEEK, afterWeek)
  return series
}

// The most weeks they ever were in a row
export const longestRowOf = (over: ReadonlyArray<CalendarWeek>): number =>
  Arr.max(
    Arr.map(Arr.scan(over, NO_WEEK, afterWeek), ({ weeks }) => weeks),
    Order.Number
  )

// The days in a row an action was kept, up to today or yesterday (today not kept yet does not break
// it), the days it does not ask for (unknown: an illness, no data) skipped. A day missed, or before
// the action, ends it
export const streakOf = (states: ReadonlyArray<DayState>): number => {
  const back = Arr.reverse(states)
  // Today still open: the streak runs to yesterday
  const counted = Option.contains(Arr.head(back), 'open') ? Arr.drop(back, 1) : back
  return pipe(
    counted,
    Arr.takeWhile((state) => isDone(state) || state === 'unknown'),
    Arr.filter(isDone)
  ).length
}

// The days shown: two weeks, the shape a habit takes
export const SHOWN_DAYS = 14

// since: the first day of the present run, its dose alone changed after it; streak: over every day of
// it; `days`: its last SHOWN_DAYS; now: what the data say today; week_volume: over the last 7 of its
// days, today's included, null without a dose. The calendar weeks, Monday to Sunday, are those of every
// form the action had: the running one, and the row of the finished ones
export interface ActionAdherence {
  readonly action: Action
  readonly since: string
  readonly week: Rate
  readonly month: Rate
  readonly streak: number
  readonly days: ReadonlyArray<ActionDay>
  readonly now: number | null
  readonly week_volume: Volume | null
  readonly this_week: CalendarWeek
  readonly series: Series
}

// age: the days since the method began; settled: since it or one of its actions started again
export interface Adherence {
  readonly actions: ReadonlyArray<ActionAdherence>
  readonly week: Rate
  readonly month: Rate
  readonly age: number
  readonly settled: number
}

// Seven days of an action over the forms given, a calendar week or not: they ask the least any of the
// forms asked then
export const weekOver =
  (forms: Arr.NonEmptyReadonlyArray<Form>) =>
  (week: ReadonlyArray<ActionDay>): CalendarWeek => {
    const perWeek = Math.min(
      7,
      ...Arr.flatMap(week, ({ day }) =>
        Arr.map(Option.toArray(formOn(forms, day)), ({ action }) => action.per_week)
      )
    )
    const count = Arr.filter(week, isKnown).length
    const { days, rate } = weekOf(dueOf(perWeek, count, count), week)
    const done = Math.min(rate.done, perWeek)
    return {
      days,
      rate: { done, due: Math.max(done, rate.due) },
      judged: 2 * count >= week.length,
    }
  }

// The calendar weeks of an action over every form it had, whole, those over by a day
export const finishedWeeks = (
  forms: Arr.NonEmptyReadonlyArray<Form>,
  ticks: Goal['ticks'],
  known: Known,
  last: string
): ReadonlyArray<CalendarWeek> => {
  const from = mondayOf(Arr.headNonEmpty(forms).action.from)
  const days = daysOf(forms, ticks, known, { from, to: sundayBy(last) })
  return Arr.map(Arr.chunksOf(days, 7), weekOver(forms))
}

const actionAdherence =
  (method: Method, ticks: Goal['ticks'], known: Known) =>
  (action: Action): ActionAdherence => {
    const forms = formsOf(method, action)
    const { since } = Arr.lastNonEmpty(forms)
    // The days of the present run, those before it said so
    const days = daysOf(runOf(forms), ticks, known, {
      from: earlierDay(since, addDays(known.today, 1 - SHOWN_DAYS)),
      to: known.today,
    })
    const states = Arr.map(days, (day) => day.state)
    const rates = ratesOf(action.per_week, states)
    const monday = mondayOf(known.today)
    const running = daysOf(forms, ticks, known, { from: monday, to: addDays(monday, 6) })
    return {
      action,
      since,
      week: Option.getOrElse(Arr.head(rates), () => NOTHING),
      month: sumOf(Arr.take(rates, 4)),
      streak: streakOf(states),
      days: Arr.takeRight(days, SHOWN_DAYS),
      now: valueOn(action, known, known.today),
      week_volume: volumeOf(action.per_week, Arr.takeRight(days, 7)),
      this_week: weekOver(forms)(running),
      series: seriesOf(finishedWeeks(forms, ticks, known, addDays(known.today, -1))),
    }
  }

export const adherenceOf = (method: Method, ticks: Goal['ticks'], known: Known): Adherence => {
  const actions = Arr.map(method.actions, actionAdherence(method, ticks, known))
  const changed = Arr.max(
    Arr.append(
      Arr.map(actions, (action) => action.since),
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

// A step of an action's target to propose, never taken alone; whole: the times the target was met, of
// those due
export interface DoseAdvice {
  readonly action: Action['id']
  readonly way: 'up' | 'down'
  readonly to: number
  readonly whole: Rate
}

// The days a dose is tried before anything is said of it, and those a target given up is left alone
const TRIED_DAYS = 14
const LEFT_ALONE_DAYS = 56

// A step less of a dose, never under its short version and a step; null: there is none
export const stepDown = ({ target, short, step }: Dose): number | null => {
  const down = Num.round(Math.max(short + step, target - step), 2)
  return down < target ? down : null
}

// The step an action's last days of a dose call for, today left out: up at 80 % of the times whole,
// unless it gave that target up lately; down under 40 %, while a step less stays over the short version
const stepOf = (
  forms: Arr.NonEmptyReadonlyArray<Form>,
  dose: Dose,
  whole: Rate,
  today: string
): Pick<DoseAdvice, 'to' | 'way'> | null => {
  const share = shareOf(whole)
  if (share === null) {
    return null
  }
  const up = Num.round(dose.target + dose.step, 2)
  const down = stepDown(dose)
  const isGivenUp = ({ action, until }: Form) => {
    const had = doseOf(action)
    return (
      until !== null &&
      daysBetween(until, today) <= LEFT_ALONE_DAYS &&
      had?.unit === dose.unit &&
      had.target >= up
    )
  }
  if (share >= STEADY) {
    return Arr.some(forms, isGivenUp) ? null : { way: 'up', to: up }
  }
  return share < 0.4 && down !== null ? { way: 'down', to: down } : null
}

// Whether a day says something of what is asked: at home, and well
export const isAtHome =
  ({ away, resting }: Known) =>
  (day: string): boolean =>
    !away.has(day) && !resting.has(day)

// A day away or ill says nothing of it, whatever was done
export const atHome = (known: Known) => {
  const says = isAtHome(known)
  return (day: ActionDay): ActionDay =>
    says(day.day) ? day : { ...day, state: 'unknown', amount: null }
}

// The steps a method's doses call for, in the order of its actions, each after 14 days under the
// present dose: a short version is no whole time
export const adviceOf = (
  method: Method,
  ticks: Goal['ticks'],
  known: Known
): ReadonlyArray<DoseAdvice> => {
  const span = { from: addDays(known.today, -TRIED_DAYS), to: addDays(known.today, -1) }
  const wholeOn = ({ state }: ActionDay): DayState => (state === 'saved' ? 'missed' : state)
  return Arr.flatMap(method.actions, (action) => {
    const dose = doseOf(action)
    if (dose === null || action.from > span.from) {
      return []
    }
    const forms = formsOf(method, action)
    const days = Arr.map(daysOf(forms, ticks, known, span), atHome(known))
    const whole = rateOver(action.per_week, Arr.map(days, wholeOn))
    const step = stepOf(forms, dose, whole, known.today)
    return step === null ? [] : [{ action: action.id, ...step, whole }]
  })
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

// The actions of which something was due over 7 days, the lowest rate first, as given when equal
export const weakestFirst = (
  actions: ReadonlyArray<ActionAdherence>
): ReadonlyArray<ActionAdherence> =>
  Arr.sort(
    Arr.filter(actions, (action) => action.week.due > 0),
    byWeek
  )

// The last seven days are kept, all actions together, or nothing was due of them yet
export const isHolding = ({ week }: Pick<Adherence, 'week'>) => (shareOf(week) ?? 1) >= 0.8

// The first that holds, in this order: too early, too little data, not followed, followed without
// result as long as one is waited for (resultAfter, in days), it holds, else its weakest action
export const verdictOf = (
  adherence: Adherence,
  moved: boolean | null,
  resultAfter: number
): Verdict => {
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
  if (adherence.age >= resultAfter && month >= 0.8 && moved === false) {
    return { kind: 'change', because: 'no-result' }
  }
  if (isHolding(adherence)) {
    return { kind: 'keep' }
  }
  // None was due: nothing to judge
  return Option.match(Arr.head(weakestFirst(adherence.actions)), {
    onNone: () => ({ kind: 'unknown' }),
    onSome: ({ action }) => ({ kind: 'adapt', action }),
  })
}

// How long a result is waited for when nobody said
export const RESULT_AFTER = 28

// What a goal's measure says since its method began
export const goalProgress = ({ measure, method }: Pick<Goal, 'measure' | 'method'>) =>
  measure && progressOf(measure, method?.from ?? null)

// A milestone reached since the method began is a result, whatever the measure says. None reached says
// nothing of a goal without a measure: its date may be months away
const hasMoved = (goal: Goal, since: string): boolean | null =>
  Arr.some(goal.milestones ?? [], ({ done }) => done !== null && done >= since)
    ? true
    : (goalProgress(goal)?.moved ?? null)

// A goal with a method, judged as of today, or as of its last day once it is closed: what every rule
// of what to do next reads. Verdict null: it is closed
export interface Judged {
  readonly goal: Goal
  readonly method: Method
  readonly known: Known
  readonly adherence: Adherence
  readonly verdict: Verdict | null
}

// What is read of a goal's days alone
export type Read = Pick<Judged, 'goal' | 'known'>

// A goal closed is read as of its last day
export const knownUntil = ({ state }: Goal, known: Known): Known =>
  state.kind === 'open' ? known : { ...known, today: state.on }

export const judgedOf = (goal: Goal, known: Known): Judged | null => {
  const { method, state } = goal
  if (method === null) {
    return null
  }
  const asOf = knownUntil(goal, known)
  const adherence = adherenceOf(method, goal.ticks, asOf)
  const resultAfter = goal.result_after_days ?? RESULT_AFTER
  return {
    goal,
    method,
    known: asOf,
    adherence,
    verdict:
      state.kind === 'open' ? verdictOf(adherence, hasMoved(goal, method.from), resultAfter) : null,
  }
}

// How much a goal was given over some days in a unit, each day by the method it followed then: the day one
// takes the place of another is the new one's
export const givenOver = (
  { goal, known }: Read,
  days: ReadonlyArray<string>,
  unit: string
): number =>
  Num.sumAll(
    Arr.flatMap(spansOf(goal), ({ method, until }) => {
      const own = until === null ? days : Arr.filter(days, (day) => day <= until)
      return Arr.flatMap(method.actions, (action) => {
        const dayOf = dayOn(formsOf(method, action), notedOf(goal.ticks, action.id), known)
        return Arr.map(own, (day) => {
          const { dose, amount } = dayOf(day)
          return dose?.unit === unit ? (amount ?? 0) : 0
        })
      })
    })
  )
