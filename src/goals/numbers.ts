import { Array as Arr, Number as Num, Option, Order, pipe } from 'effect'

import { addDays, mondayOf } from '../days.ts'

import { daysOf, followedIn, givenOver, isDone, lastDaysRow, sumOf, weekOver } from './adherence.ts'
import type {
  ActionAdherence,
  ActionDay,
  Adherence,
  CalendarWeek,
  Rate,
  Read,
  ShownState,
  Span,
} from './adherence.ts'
import { byDay, doseOf, formsOf } from './goal.ts'

// What a goal's own screen counts, without I/O: the figures its card gives, for the goal whole, and its last
// calendar weeks. What says too little is null, never a zero.

const WEEKS = 16

export interface WeekCount {
  readonly rate: Rate | null
  readonly volume: number | null
  readonly measure: number | null
}

export interface Numbers {
  // Whether nothing was ever ticked
  readonly isNew: boolean
  // Over 7 days, the card's row; over 28, the card's ring
  readonly week: Rate | null
  readonly month: Rate | null
  // The finished weeks in a row, of the action that has the fewest
  readonly held: number | null
  // In the unit of the first action that has a dose: minutes and pages do not add up. Over 7 days, what the
  // card gives of each action, its present form's; over 28, whatever was followed then
  readonly given: {
    readonly unit: string
    readonly week: number | null
    readonly month: number | null
  } | null
  // The last sixteen, the running one last
  readonly weeks: ReadonlyArray<WeekCount>
}

type Rows = ReadonlyArray<ActionAdherence>

// A day that says something: done, or gone by without it; of a volume, an amount too small to save it too
const says = ({ state }: { readonly state: ShownState }) =>
  isDone(state) || state === 'missed' || state === 'free'
const saysHowMuch = (day: ActionDay) => says(day) || day.amount !== null

const asked = (rate: Rate) => (rate.due > 0 ? rate : null)

const weekRate = (rows: Rows): Rate | null =>
  asked(
    sumOf(
      Arr.map(
        Arr.flatMap(rows, (row) => Option.toArray(lastDaysRow(row))),
        ({ rate: { done, due } }) => ({ done: Math.min(done, due), due })
      )
    )
  )

const weekGiven = (rows: Rows, unit: string): number | null => {
  const counted = Arr.filter(rows, ({ week_volume }) => week_volume?.unit === unit)
  return Arr.some(counted, ({ days }) => Arr.some(Arr.takeRight(days, 7), saysHowMuch))
    ? Num.sumAll(Arr.map(counted, ({ week_volume }) => week_volume?.done ?? 0))
    : null
}

// None before a first finished week, and while the weeks over say too little to begin
const heldWeeks = ({ series: { weeks, last } }: ActionAdherence): Option.Option<number> =>
  last === null || (weeks === 0 && last.stands === 'passed') ? Option.none() : Option.some(weeks)

const fewestHeld = (rows: Rows): number | null =>
  pipe(
    Option.all(Arr.map(rows, heldWeeks)),
    Option.flatMap((held) =>
      Arr.isReadonlyArrayNonEmpty(held) ? Option.some(Arr.min(held, Order.Number)) : Option.none()
    ),
    Option.getOrNull
  )

const unitOf = (rows: Rows): string | null =>
  pipe(
    Arr.findFirst(rows, ({ action }) => Option.fromNullOr(doseOf(action))),
    Option.map(({ unit }) => unit),
    Option.getOrNull
  )

// Each action of the methods followed among some days, with those of them it had
const followedDays = <A>(
  { goal, known }: Read,
  span: Span,
  read: (forms: ReturnType<typeof formsOf>, days: ReadonlyArray<ActionDay>) => A
): ReadonlyArray<A> =>
  Arr.flatMap(followedIn(goal, span), ({ method, span: within }) =>
    Arr.map(method.actions, (action) => {
      const forms = formsOf(method, action)
      return read(forms, daysOf(forms, goal.ticks, known, within))
    })
  )

const volumeOver = (one: Read, span: Span, unit: string): number | null => {
  const days = Arr.filter(
    Arr.flatten(followedDays(one, span, (_, each) => each)),
    ({ dose }) => dose?.unit === unit
  )
  return Arr.some(days, saysHowMuch)
    ? givenOver(one, Arr.dedupe(Arr.map(days, ({ day }) => day)), unit)
    : null
}

// Judged as an action's own week is, by the days any of them knows: over half of the seven
const rateOf = (parts: ReadonlyArray<CalendarWeek>): Rate | null => {
  const days = Arr.flatMap(parts, (part) => part.days)
  const known = Arr.dedupe(
    Arr.flatMap(days, ({ day, state }) => (state === 'unknown' || state === 'before' ? [] : [day]))
  )
  return 2 * known.length >= 7 && Arr.some(days, says)
    ? asked(sumOf(Arr.map(parts, (part) => part.rate)))
    : null
}

// adherence: the one its card gives, null without a method
export const numbersOf = (one: Read, adherence: Adherence | null): Numbers => {
  const { goal, known } = one
  const { today } = known
  const rows = adherence?.actions ?? []
  const unit = unitOf(rows)
  const volume = (span: Span) => (unit === null ? null : volumeOver(one, span, unit))
  const values = Arr.sort(goal.measure?.values ?? [], byDay)
  return {
    isNew: goal.ticks.length === 0,
    week: weekRate(rows),
    month: adherence && asked(adherence.month),
    held: fewestHeld(rows),
    given:
      unit === null
        ? null
        : {
            unit,
            week: weekGiven(rows, unit),
            month: volume({ from: addDays(today, -27), to: today }),
          },
    weeks: Arr.makeBy(WEEKS, (index) => {
      const from = addDays(mondayOf(today), 7 * (index + 1 - WEEKS))
      const week = { from, to: addDays(from, 6) }
      return {
        rate: rateOf(followedDays(one, week, (forms, days) => weekOver(forms)(days))),
        volume: volume(week),
        measure: pipe(
          Arr.findLast(values, ({ day }) => day <= week.to),
          Option.map(({ value }) => value),
          Option.getOrNull
        ),
      }
    }),
  }
}
