import { Array as Arr, pipe } from 'effect'

import { median, present } from '../numbers.ts'

import { sportFamily, stillPlanned } from './day-type.ts'
import type { DoneSession, PlannedSession } from './day-type.ts'
import type { SessionKcal } from './plan.ts'

// What each of a day's sessions burns beyond rest, without I/O: the watch's figure once it is done,
// an estimate while it is planned (or when the watch gave none), from the user's last sessions of
// that sport. The plan's base already holds what the body burns at rest all day long.

// A session done, with the watch's figure: what its minutes burn at rest is in it. Null when it
// gave none
export interface MeasuredSession extends DoneSession {
  readonly calories: number | null
}

// A session the next ones are priced from
export interface PricedSession {
  readonly sport: string
  // Above 0
  readonly minutes: number
  readonly km: number | null
  // The watch's, above 0, what its minutes burn at rest in it
  readonly calories: number
}

const MINUTES_A_DAY = 1440
// The sessions of a sport whose median says how its next one goes: an odd one among them (a race, a
// hike) does not move it. Under ENOUGH, they say nothing yet
const LAST = 5
const ENOUGH = 3

// A sport's METs, the body's resting rate being one: the Compendium of Physical Activities 2024
// (12020 jogging, 01014 bicycling, 18240 swimming laps, 02054 resistance training)
const METS: Readonly<Record<string, number>> = {
  running: 7.5,
  cycling: 7,
  swimming: 5.8,
  strength_training: 3.5,
}
// Any other sport, or one not said: a moderate effort (02035 circuit training)
const OTHER_METS = 5
const USUAL_MINUTES = 45
const USUAL_RUN_MIN_PER_KM = 6.5

// How a session of a sport goes
interface Usual {
  readonly minutes: number
  // Null when nothing tells its pace
  readonly min_per_km: number | null
  // Beyond rest
  readonly kcal_per_min: number
}

const beyondRest = (calories: number, minutes: number, restingKcal: number) =>
  Math.max(0, calories - (restingKcal * minutes) / MINUTES_A_DAY)

// The medians of the user's last sessions of that sport; without enough of them, its METs
const usualOf = (
  sport: string | null,
  before: ReadonlyArray<PricedSession>,
  restingKcal: number
): Usual => {
  const family = sport === null ? '' : sportFamily(sport)
  const last = pipe(
    before,
    Arr.filter((session) => sportFamily(session.sport) === family),
    Arr.take(LAST)
  )
  const own = last.length < ENOUGH ? [] : last
  const paces = Arr.map(own, ({ minutes, km }) => (km === null || km === 0 ? null : minutes / km))
  const rates = Arr.map(
    own,
    ({ minutes, calories }) => beyondRest(calories, minutes, restingKcal) / minutes
  )
  return {
    minutes: median(Arr.map(own, ({ minutes }) => minutes)) ?? USUAL_MINUTES,
    min_per_km: median(present(paces)) ?? (family === 'running' ? USUAL_RUN_MIN_PER_KM : null),
    kcal_per_min:
      median(rates) ?? (((METS[family] ?? OTHER_METS) - 1) * restingKcal) / MINUTES_A_DAY,
  }
}

// Its minutes, else its km at the usual pace, else the usual minutes
const minutesOf = ({ minutes, km }: Pick<PlannedSession, 'minutes' | 'km'>, usual: Usual) =>
  minutes ?? (km === null || usual.min_per_km === null ? usual.minutes : km * usual.min_per_km)

const toTen = (kcal: number) => Math.round(kcal / 10) * 10

// The day's sessions, those done then those still to come, each counted once
export const kcalOfSessions = (input: {
  readonly done: ReadonlyArray<MeasuredSession>
  // The day's calendar, whatever was done of it
  readonly planned: ReadonlyArray<PlannedSession>
  // Before the day, the latest first
  readonly before: ReadonlyArray<PricedSession>
  // What the body burns at rest in a whole day
  readonly resting_kcal: number
}): ReadonlyArray<SessionKcal> => {
  const { done, planned, before, resting_kcal } = input
  const estimated = (session: Pick<PlannedSession, 'sport' | 'minutes' | 'km'>): SessionKcal => {
    const usual = usualOf(session.sport, before, resting_kcal)
    return {
      sport: session.sport,
      kcal: toTen(minutesOf(session, usual) * usual.kcal_per_min),
      estimated: true,
    }
  }
  const measured = ({ sport, minutes }: MeasuredSession, calories: number): SessionKcal => ({
    sport,
    kcal: toTen(beyondRest(calories, minutes, resting_kcal)),
    estimated: false,
  })
  return [
    ...Arr.map(done, (session) =>
      session.calories === null ? estimated(session) : measured(session, session.calories)
    ),
    // shortcut: a run done replaces every run planned that day; pair them (coach/week.ts's pairsOf)
    // if a warm-up recorded apart ever takes its race's kcal off the target
    ...Arr.map(stillPlanned(done, planned), estimated),
  ]
}
