import { Array as Arr, Number as Num } from 'effect'

import { addDays, mondayOf } from '../days.ts'
import { sessionName, sport } from '../format.ts'
import type { SessionKind } from '../morning/decision.ts'
import { round } from '../numbers.ts'
import { stillPlanned } from '../nutrition/day-type.ts'
import type { DoneSession, PlannedSession } from '../nutrition/day-type.ts'
import { AppRoute } from '../ui/routes.ts'

import type { WeekSession, WeekView } from './day.ts'

// The week of the home page, Monday to Sunday, without I/O: each day's sessions done, still
// planned, or missed (a day gone by whose planned session no activity of its sport replaced, as
// the morning matches them: day-type.ts's stillPlanned).

// An activity of the week, at its start (Paris)
export interface WeekActivity extends DoneSession {
  readonly id: number
  readonly day: string
  readonly clock: string
  readonly name: string | null
  // Pauses included
  readonly elapsed_minutes: number
}

// A workout of the week's Garmin calendar, typed as the morning types it
export interface WeekPlanned extends PlannedSession {
  readonly day: string
  readonly kind: SessionKind
}

export interface WeekInput {
  readonly today: string
  // Monday to today, by start
  readonly activities: ReadonlyArray<WeekActivity>
  // Monday to Sunday, by day
  readonly planned: ReadonlyArray<WeekPlanned>
  // Garmin's training load of the last 7 days and of the 7 before
  readonly load: { readonly last7: number; readonly before7: number }
}

const doneOf = (activity: WeekActivity): WeekSession => ({
  name: activity.name === null ? sport(activity.sport) : sessionName(activity.name),
  kind: null,
  sport: activity.sport,
  minutes: round(activity.minutes),
  km: round(activity.km, 1),
  state: 'done',
  href: AppRoute.Activity.href({ params: { id: String(activity.id) } }),
})

const plannedOf =
  (missed: boolean) =>
  (planned: WeekPlanned): WeekSession => ({
    name: sessionName(planned.name),
    kind: planned.kind,
    sport: planned.sport,
    minutes: round(planned.minutes),
    km: round(planned.km, 1),
    state: missed ? 'missed' : 'planned',
    href: AppRoute.Week.href(),
  })

// Of the exact minutes, rounded once: every page writes the same total
const totalOf = (sessions: ReadonlyArray<{ readonly minutes: number | null }>) =>
  Math.round(Num.sumAll(Arr.map(sessions, (session) => session.minutes ?? 0)))

export const weekOf = (input: WeekInput): WeekView => {
  const monday = mondayOf(input.today)
  const days = Arr.map(Arr.range(0, 6), (offset) => {
    const day = addDays(monday, offset)
    const done = Arr.filter(input.activities, (activity) => activity.day === day)
    const pending = stillPlanned(
      done,
      Arr.filter(input.planned, (planned) => planned.day === day)
    )
    return { day, done, pending, missed: day < input.today }
  })
  return {
    days: Arr.map(days, ({ day, done, pending, missed }) => ({
      day,
      today: day === input.today,
      sessions: [...Arr.map(done, doneOf), ...Arr.map(pending, plannedOf(missed))],
    })),
    load: input.load,
    done_min: totalOf(Arr.flatMap(days, (day) => day.done)),
    planned_min: totalOf(Arr.flatMap(days, (day) => (day.missed ? [] : day.pending))),
  }
}
