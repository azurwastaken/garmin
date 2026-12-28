import { Array as Arr, Number as Num, Option, pipe } from 'effect'

import { addDays, daysBetween } from '../days.ts'
import { project } from '../vision/trend.ts'

import { daysIn, givenOver, isAtHome } from './adherence.ts'
import type { Judged } from './adherence.ts'
import { doseOf, formsOf } from './goal.ts'
import type { Action } from './goal.ts'

// Where the present pace leads by a goal's date, without I/O: its measure's own trend when there is
// one, else what the last 28 whole days gave, those at home and well, carried on. An estimate, never a
// promise.

export interface Pace {
  readonly kind: 'measure' | 'volume'
  // The measure's value on that day, or what is done until then
  readonly amount: number
  readonly unit: string
}

const PACE_DAYS = 28

const ofMeasure = ({ goal: { measure }, known }: Judged, by: string): Option.Option<Pace> =>
  Option.gen(function* () {
    const { values, unit } = yield* Option.fromNullOr(measure)
    const projection = project(values, known.today, by)
    const { value } = yield* Arr.last(projection.kind === 'trend' ? projection.ahead : [])
    return { kind: 'measure', amount: Num.round(value, 2), unit }
  })

// Every form an action had since that day is counted in this unit when it is now, and only then: one
// that took it up or gave it up, even for a while, would count for a part of the days alone
const isSameSince = ({ method }: Judged, unit: string, day: string) =>
  Arr.every(method.actions, (now) => {
    const isIn = (action: Action) => doseOf(action)?.unit === unit
    return Arr.every(
      formsOf(method, now),
      ({ action, until }) => (until !== null && until < day) || isIn(action) === isIn(now)
    )
  })

// In the unit of the first action that has a dose: minutes and pages do not add up. None: nothing was
// given, its actions were not all counted so from the first of these days, or more than half of them
// were spent in bed or away
const ofVolume = (judged: Judged, by: string): Option.Option<Pace> => {
  const { today } = judged.known
  const span = { from: addDays(today, -PACE_DAYS), to: addDays(today, -1) }
  const days = Arr.filter(daysIn(span), isAtHome(judged.known))
  return pipe(
    Arr.findFirst(judged.method.actions, (action) => Option.fromNullOr(doseOf(action))),
    Option.filter(({ unit }) => isSameSince(judged, unit, span.from)),
    Option.map(({ unit }) => ({ unit, given: givenOver(judged, days, unit) })),
    Option.filter(({ given }) => given > 0 && 2 * days.length >= PACE_DAYS),
    Option.map(({ unit, given }) => ({
      kind: 'volume',
      amount: Num.round((given * daysBetween(today, by)) / days.length, 2),
      unit,
    }))
  )
}

// Null: the goal is closed, has no date to come, or its method is too young or was not followed enough
// to say
export const paceOf = (judged: Judged): Pace | null => {
  const { goal, known, adherence, verdict } = judged
  if (verdict === null || goal.by === null || goal.by <= known.today || adherence.age < PACE_DAYS) {
    return null
  }
  const { by } = goal
  return Option.getOrNull(Option.orElse(ofMeasure(judged, by), () => ofVolume(judged, by)))
}
