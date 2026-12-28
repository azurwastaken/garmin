import { Array as Arr, Option, Order, pipe } from 'effect'

import { addDays, mondayOf } from '../days.ts'
import { finishedWeeks, longestRowOf } from '../goals/adherence.ts'
import type { Read } from '../goals/adherence.ts'
import { formsOf, spansOf } from '../goals/goal.ts'
import type { Goal } from '../goals/goal.ts'
import { minutesOf } from '../goals/practice.ts'
import type { Time } from '../goals/practice.ts'
import { maxOrNull } from '../strength/history.ts'
import type { Progression } from '../strength/history.ts'

// The best a goal and a lift ever did, without I/O, worked out from their days

// best_week: from Monday to Sunday, the one under way too; minutes: null for a goal counted in times; times:
// else those that gave some.
// longest_row: the most weeks held one after the other, null before the first; longest: one action on one
// day, null while nothing is counted in minutes
export interface GoalRecords {
  readonly id: Goal['id']
  readonly title: string
  readonly best_week: {
    readonly week: string
    readonly times: number
    readonly minutes: number | null
  }
  readonly longest_row: number | null
  readonly longest: { readonly day: string; readonly minutes: number } | null
}

interface Valued<A> {
  readonly one: A
  readonly value: number
}
const byValue = Order.mapInput(Order.Number, ({ value }: Valued<unknown>) => value)

// The first of the greatest; none: none of them has a value
export const bestOf = <A>(
  all: ReadonlyArray<A>,
  valueOf: (one: A) => number | null
): Option.Option<Valued<A>> => {
  const valued = Arr.flatMap(all, (one) => {
    const value = valueOf(one)
    return value === null ? [] : [{ one, value }]
  })
  return Arr.isArrayNonEmpty(valued) ? Option.some(Arr.max(valued, byValue)) : Option.none()
}

const longestRow = ({ goal, known }: Read): number | null => {
  const rows = Arr.flatMap(spansOf(goal), ({ method, until }) =>
    Arr.map(method.actions, (action) => {
      const last = until ?? addDays(known.today, -1)
      return longestRowOf(finishedWeeks(formsOf(method, action), goal.ticks, known, last))
    })
  )
  return maxOrNull(Arr.filter(rows, (weeks) => weeks > 0))
}

// Of an open goal; none before its first day
export const goalRecords = (one: Read, times: ReadonlyArray<Time>): Option.Option<GoalRecords> => {
  const isTimed = minutesOf(times) !== null
  const weeks = Arr.map([...Map.groupBy(times, ({ day }) => mondayOf(day))], ([week, its]) => ({
    week,
    times: Arr.countBy(its, ({ done, minutes }) => done && (!isTimed || minutes !== null)),
    minutes: minutesOf(its),
  }))
  return Option.map(
    bestOf(weeks, (week) => (isTimed ? week.minutes : week.times)),
    ({ one: best_week }) => ({
      id: one.goal.id,
      title: one.goal.title,
      best_week,
      longest_row: longestRow(one),
      longest: pipe(
        bestOf(times, ({ minutes }) => minutes),
        Option.map(({ one: { day }, value }) => ({ day, minutes: Math.round(value) })),
        Option.getOrNull
      ),
    })
  )
}

export interface LiftRecord {
  readonly key: string
  readonly name: string
  readonly top_kg: number
  // The best estimated one-repetition maximum
  readonly e1rm_kg: number | null
}

// Of the lifts done with a load, the heaviest first
export const liftRecords = (progressions: ReadonlyArray<Progression>): ReadonlyArray<LiftRecord> =>
  pipe(
    progressions,
    Arr.flatMap(({ key, name, points }) => {
      const top_kg = maxOrNull(Arr.map(points, (point) => point.top_kg))
      const best = maxOrNull(Arr.map(points, (point) => point.e1rm_kg))
      // An older one, under a load lifted since for more repetitions than it is worked out from
      const e1rm_kg = best !== null && top_kg !== null && best < top_kg ? null : best
      return top_kg === null ? [] : [{ key, name, top_kg, e1rm_kg }]
    }),
    Arr.sortWith(({ top_kg }) => top_kg, Order.flip(Order.Number))
  )
