import { Array as Arr, Option, String as Str } from 'effect'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'

import { daysIn } from './adherence.ts'
import type { Known } from './adherence.ts'
import type { Action, Dose, Goal, Method } from './goal.ts'
import { goalViews } from './plans.ts'
import type { GoalView } from './plans.ts'

// A made-up goal for the tests: the piano, 45 minutes five times a week after the coffee, since Monday
// the 5th of October 2026

export const PIANO = instantOf(Date.parse('2026-10-05T08:00:00.000Z'))
export const PLAY = instantOf(Date.parse('2026-10-05T08:00:00.001Z'))
export const SING = instantOf(Date.parse('2026-10-05T08:00:00.002Z'))
const BEGAN = '2026-10-05'

// 45 minutes, ten on a bad day, moved five at a time
export const DOSE: Dose = { unit: 'min', target: 45, short: 10, step: 5 }

export const playing = (extra: Partial<Action> = {}): Action => ({
  id: PLAY,
  from: BEGAN,
  text: 'Jouer',
  cue: 'après le café',
  per_week: 5,
  check: null,
  dose: DOSE,
  ...extra,
})

export const methodOf = (
  actions: ReadonlyArray<Action> = [playing()],
  extra: Partial<Method> = {}
): Method => ({ name: 'Un morceau', why: null, from: BEGAN, actions, former: [], ...extra })

export const pianoGoal = (extra: Partial<Goal> = {}): Goal => ({
  id: PIANO,
  title: 'Apprendre le piano',
  why: null,
  by: null,
  state: { kind: 'open' },
  measure: null,
  method: methodOf(),
  past: [],
  ticks: [],
  ...extra,
})

// What the app knows as of a day: no trip, no illness, and no night, unless said
export const knownOn = (today: string, extra: Partial<Known> = {}): Known => ({
  today,
  facts: new Map(),
  resting: new Set(),
  away: new Map(),
  hard: new Map(),
  ...extra,
})

// A goal alone, as the page and Claude see it
export const goalView = (goal: Goal, known: Known): GoalView =>
  Option.getOrThrow(Arr.head(goalViews([goal], () => known)))

// The times held in each week, from its Monday on, the first the 2nd of November 2026
export const heldWeeks = (
  counts: ReadonlyArray<number>,
  first = '2026-11-02',
  action: Action['id'] = PLAY
): Goal['ticks'] =>
  Arr.flatMap(counts, (count, week) =>
    Arr.flatMap(daysIn({ from: first, to: addDays(first, 6) }), (day, index) =>
      index < count ? [{ action, day: addDays(day, 7 * week) }] : []
    )
  )
export const FIVES = Arr.replicate(5, 12)

const AMOUNTS: Readonly<Record<string, number>> = { s: 10, t: 20 }

// The days noted from a day on, a letter each: k the whole of it, s its short version, t twenty
// minutes, anything else nothing. Spaces only cut the weeks apart
export const ticksFrom = (
  first: string,
  written: string,
  action: Action['id'] = PLAY
): Goal['ticks'] =>
  Arr.flatMap(Str.split(Str.replaceAll(' ', '')(written), ''), (letter, index) => {
    const day = addDays(first, index)
    if (letter === 'k') {
      return [{ action, day }]
    }
    const amount = AMOUNTS[letter]
    return amount === undefined ? [] : [{ action, day, amount }]
  })
