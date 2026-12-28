import { Array as Arr, Number as Num, Order, pipe } from 'effect'

import { addDays } from '../days.ts'

import { daysOf, isDone } from './adherence.ts'
import type { ActionDay, Read } from './adherence.ts'
import { formsOf, spansOf } from './goal.ts'
import type { Action } from './goal.ts'

// How much a goal was practised, without I/O: over all its days, whatever its method was then

// One action on one day, done, or begun and too short to save it: such a day gives its minutes and is no
// time. minutes: null when the action was not counted so
export interface Time {
  readonly day: string
  readonly done: boolean
  readonly minutes: number | null
}

const HOURS = /^(?:h|heures?)$/iu

const minutesIn = ({ dose, amount }: ActionDay): number | null => {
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

// Every time of a goal, the oldest first
export const timesOf = ({ goal, known }: Read): ReadonlyArray<Time> =>
  pipe(
    spansOf(goal),
    Arr.flatMap(({ method, until }) =>
      Arr.flatMap(method.actions, (action) => {
        const forms = formsOf(method, action)
        const last = goal.state.kind === 'open' ? known.today : goal.state.on
        const to = until === null ? last : lastOf(until, action)
        const span = { from: Arr.headNonEmpty(forms).action.from, to }
        return daysOf(forms, goal.ticks, known, span)
      })
    ),
    Arr.flatMap((day) => {
      const minutes = minutesIn(day)
      const done = isDone(day.state)
      return done || minutes !== null ? [{ day: day.day, done, minutes }] : []
    }),
    Arr.sortWith((time) => time.day, Order.String)
  )

// To the minute; null: nothing of it was ever counted in minutes
export const minutesOf = (times: ReadonlyArray<Time>): number | null => {
  const counted = Arr.flatMap(times, ({ minutes }) => (minutes === null ? [] : [minutes]))
  return counted.length === 0 ? null : Math.round(Num.sumAll(counted))
}
