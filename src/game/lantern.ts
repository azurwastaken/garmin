import { Array as Arr, Effect, String as Str } from 'effect'

import { addDays, earlierDay, mondayOf, nightBefore } from '../days.ts'
import { Database } from '../db.ts'
import { fmt, numberWord } from '../format.ts'
import {
  daysIn,
  daysOf,
  isDone,
  knownUntil,
  shortOf,
  streakOf,
  weekOver,
} from '../goals/adherence.ts'
import type { ActionDay, DayState, Read } from '../goals/adherence.ts'
import { awayDays, restingDays } from '../goals/facts.ts'
import { formsOf, spansOf } from '../goals/goal.ts'
import { timesOf } from '../goals/practice.ts'
import type { StatusPeriod } from '../morning/status.ts'
import { Statuses } from '../morning/statuses.ts'

// The lantern of the home: how many days were held in a row up to today, worked out again at each read.
// It is never put out: a day missed leaves its ember.

export interface Lantern {
  readonly days: number
  // Ember, spark, flame, lantern, beacon
  readonly stage: 0 | 1 | 2 | 3 | 4
  readonly sentence: string
}

const stageOf = (days: number): Lantern['stage'] => {
  if (days >= 12) {
    return 4
  }
  if (days >= 6) {
    return 3
  }
  if (days >= 3) {
    return 2
  }
  return days >= 1 ? 1 : 0
}

// Over the days up to today, the oldest first
export const lanternOf = (states: ReadonlyArray<DayState>): Lantern => {
  const days = streakOf(states)
  const sentence = () => {
    if (days > 1) {
      return `${Str.capitalize(numberWord(days) ?? fmt(days))} jours tenus de suite.`
    }
    if (days === 1) {
      return 'Un jour tenu, la lanterne s’allume.'
    }
    return Arr.some(states, isDone)
      ? 'Ta lanterne attend ton prochain jour.'
      : 'Ta lanterne attend son premier jour.'
  }
  return { days, stage: stageOf(days), sentence: sentence() }
}

// Paris's day and clock
type Wall = Parameters<typeof nightBefore>[0]

export interface LanternReads {
  readonly wall: Wall
  readonly goals: ReadonlyArray<Read>
  // The days a meal was noted
  readonly meals: ReadonlySet<string>
  readonly statuses: ReadonlyArray<StatusPeriod>
}

const heldDays = (read: Read) => Arr.flatMap(timesOf(read), ({ day, done }) => (done ? [day] : []))

// The days each action of a goal's methods had, and those it missed: none past what its week asks, and a
// week too short to ask for anything has none. Away is as ill here: a week asks for its days at home alone,
// at whichever end the others fall. A goal closed is read as of its last day, as on its card, opened again
// since or not. A method replaced answers for its own days; but the week it gives way in is still one: an
// action that has its number over it misses none, a day it was not asked counting when the goal was held
const daysOfGoal = (evening: string) => (read: Read) => {
  const { goal } = read
  const held = new Set(heldDays(read))
  const resting = new Set([...read.known.resting, ...read.known.away.keys()])
  const known = knownUntil(goal, { ...read.known, resting })
  return Arr.flatMap(spansOf(goal), ({ method, until }) => {
    const last = until ?? known.today
    const isReplaced = Arr.some(goal.past, (one) => one.until === until && one.ended === 'replaced')
    // Yesterday can be held until its night ends
    const asOf = { ...known, today: earlierDay(isReplaced ? known.today : last, evening) }
    const isOwn = ({ day }: { readonly day: string }) => method.from <= day && day <= last
    // A day of the whole week: one its action was not asked is as the goal had it
    const inWhole = (one: ActionDay): ActionDay => {
      if (isOwn(one) && one.state !== 'before') {
        return one
      }
      if (held.has(one.day)) {
        return { ...one, state: 'kept' }
      }
      return one.state === 'before' && !resting.has(one.day) ? { ...one, state: 'missed' } : one
    }
    const span = { from: mondayOf(method.from), to: addDays(mondayOf(last), 6) }
    return Arr.flatMap(method.actions, (action) => {
      const forms = formsOf(method, action)
      return Arr.flatMap(Arr.chunksOf(daysOf(forms, goal.ticks, asOf, span), 7), (days) => {
        const week = weekOver(forms)(isReplaced ? Arr.filter(days, isOwn) : days)
        const whole = weekOver(forms)(Arr.map(days, inWhole))
        const isShort = shortOf(week) > 0 && shortOf(whole) > 0
        return Arr.map(Arr.filter(week.days, isOwn), ({ day, state }) => ({
          day,
          missed: isShort && state === 'missed',
        }))
      })
    })
  })
}

// The days from the first of which something was asked or noted. One held counts, whatever else was
// missed; one ill or away, one of which nobody can tell, one a method leaves free is passed over, and
// yesterday until its night ends; one missed ends the row, and so does one of which nothing was asked
// and nothing noted
export const litDays = (reads: LanternReads): ReadonlyArray<DayState> => {
  const { wall, goals, meals, statuses } = reads
  const today = wall.day
  const evening = nightBefore(wall)
  const held = new Set([...meals, ...Arr.flatMap(goals, heldDays)])
  const asked = Map.groupBy(Arr.flatMap(goals, daysOfGoal(evening)), ({ day }) => day)
  const known = Arr.filter([...asked.keys(), ...held], (day) => day <= today)
  const span = { from: Arr.reduce(known, today, earlierDay), to: today }
  const off = new Set([...restingDays(statuses, span, false), ...awayDays(statuses, span).keys()])
  const stateOn = (day: string): DayState => {
    if (held.has(day)) {
      return 'kept'
    }
    if (day === today) {
      return 'open'
    }
    const asks = asked.get(day) ?? []
    const isPassed =
      day === evening ||
      off.has(day) ||
      (asks.length > 0 && !Arr.some(asks, ({ missed }) => missed))
    return isPassed ? 'unknown' : 'missed'
  }
  return Arr.map(daysIn(span), stateOn)
}

// goals null, meals false: their part is off; nothing feeds the lantern when both are
export const lantern = Effect.fnUntraced(function* (from: {
  readonly wall: Wall
  readonly goals: ReadonlyArray<Read> | null
  readonly meals: boolean
}) {
  const { wall, goals, meals } = from
  if (goals === null && !meals) {
    return null
  }
  const { sql } = yield* Database
  const noted = meals
    ? yield* sql<{ day: string }>`SELECT day FROM food UNION SELECT day FROM meals`
    : []
  return lanternOf(
    litDays({
      wall,
      goals: goals ?? [],
      meals: new Set(Arr.map(noted, ({ day }) => day)),
      statuses: yield* Statuses.use((service) => service.list),
    })
  )
})
