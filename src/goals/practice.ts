import { Array as Arr, Number as Num, Order, pipe } from 'effect'

import { addDays } from '../days.ts'

import { daysIn, daysOf, followedIn, isDone } from './adherence.ts'
import type { Read, Span } from './adherence.ts'
import { doseOf, formOn, formsOf, spansOf } from './goal.ts'
import type { Action, Dose, Goal } from './goal.ts'

// How much a goal was practised, without I/O: over all its days, whatever its method was then

// One action on one day, done, or begun and too short to save it: such a day gives its minutes and is no
// time. minutes: null when the action was not counted so
export interface Time {
  readonly day: string
  readonly done: boolean
  readonly minutes: number | null
}

const HOURS = /^(?:h|heures?)$/iu

const minutesIn = (dose: Pick<Dose, 'unit'> | null, amount: number | null): number | null => {
  if (dose === null || amount === null) {
    return null
  }
  if (HOURS.test(dose.unit)) {
    return 60 * amount
  }
  return dose.unit === 'min' ? amount : null
}

// The last day an action of a method since left is read: one noted by hand still could be on the day the
// next one took over, when what is read from the data is the next one's
const lastOf = (until: string, { check }: Action) => (check === null ? addDays(until, 1) : until)

// Every time of a goal, the oldest first; formsIn: how the forms of its actions are read
export const timesOf = (
  { goal, known }: Read,
  formsIn: typeof formsOf = formsOf
): ReadonlyArray<Time> =>
  pipe(
    spansOf(goal),
    Arr.flatMap(({ method, until }) =>
      Arr.flatMap(method.actions, (action) => {
        const forms = formsIn(method, action)
        const last = goal.state.kind === 'open' ? known.today : goal.state.on
        const to = until === null ? last : lastOf(until, action)
        const span = { from: Arr.headNonEmpty(forms).action.from, to }
        return daysOf(forms, goal.ticks, known, span)
      })
    ),
    Arr.flatMap((day) => {
      const minutes = minutesIn(day.dose, day.amount)
      const done = isDone(day.state)
      return done || minutes !== null ? [{ day: day.day, done, minutes }] : []
    }),
    Arr.sortWith((time) => time.day, Order.String)
  )

// To the minute; null: nothing of it was ever counted in minutes
export const minutesOf = (times: ReadonlyArray<Pick<Time, 'minutes'>>): number | null => {
  const counted = Arr.flatMap(times, ({ minutes }) => (minutes === null ? [] : [minutes]))
  return counted.length === 0 ? null : Math.round(Num.sumAll(counted))
}

// A day's share of what a form of an action asks
const askedADay = (form: Action): Pick<Time, 'minutes'> & { readonly times: number } => {
  const dose = doseOf(form)
  const minutes = minutesIn(dose, dose === null ? null : dose.target)
  return {
    times: form.per_week / 7,
    minutes: minutes === null ? null : (minutes * form.per_week) / 7,
  }
}

// What the methods of a goal ask over some days, each form of their actions over its own, an illness or a
// trip not taken off: a length foreseen, no judgment. minutes: null when no form has a length
export const askedOver = (
  goal: Goal,
  over: Span
): { readonly times: number; readonly minutes: number | null } => {
  const asked = Arr.flatMap(followedIn(goal, over), ({ method, span }) =>
    Arr.flatMap(method.actions, (action) => {
      const forms = formsOf(method, action)
      return Arr.map(
        Arr.getSomes(Arr.map(daysIn(span), (day) => formOn(forms, day))),
        ({ action: form }) => askedADay(form)
      )
    })
  )
  return {
    times: Math.round(Num.sumAll(Arr.map(asked, ({ times }) => times))),
    minutes: minutesOf(asked),
  }
}
