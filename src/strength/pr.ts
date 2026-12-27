import { Array as Arr, Option, Record as Rec } from 'effect'

import { epley, maxOrNull } from './history.ts'
import type { DoneSet } from './loads.ts'

// The records of a session, without I/O: what a set beats of an exercise's sessions before today,
// its load first, then the strength it estimates, then its seconds held, one record a set. Read
// from the sets each time and stored nowhere: a set put right puts its record right. No server
// import: the session player runs it in the browser.

// The best of an exercise's sets, each measure null when none has it
export interface ExerciseBest {
  // As typed: each hand's for dumbbells
  readonly top_kg: number | null
  // The estimated one-repetition maximum (Epley)
  readonly e1rm_kg: number | null
  readonly seconds: number | null
}

const MEASURES = ['top_kg', 'e1rm_kg', 'seconds'] as const

export interface SetRecord {
  readonly measure: (typeof MEASURES)[number]
  readonly value: number
  // What it beats: the best before the session, or a set done earlier in it
  readonly before: number
}

type SetDone = Pick<DoneSet, 'reps' | 'weight_kg' | 'seconds'>
type SessionSet = SetDone & { readonly exercise: string }
// The exercises of a session by their id, each with its best before it
type Exercises<E = unknown> = Readonly<Record<string, E & { readonly best: ExerciseBest | null }>>

const bestOfSets = (sets: ReadonlyArray<SetDone>): ExerciseBest => {
  // A lift missed is typed with 0 repetitions: it counts for nothing
  const done = Arr.filter(sets, (set) => (set.reps ?? set.seconds ?? 0) > 0)
  return {
    // 0 kg is no load
    top_kg: maxOrNull(Arr.map(done, (set) => (set.weight_kg === 0 ? null : set.weight_kg))),
    e1rm_kg: maxOrNull(Arr.map(done, (set) => epley(set.weight_kg, set.reps))),
    // Of the holds: the watch times the sets it counts in repetitions too
    seconds: maxOrNull(Arr.map(done, (set) => (set.reps === null ? set.seconds : null))),
  }
}

// The best of an exercise's sessions; null without one, a first time being no record
export const bestOf = (
  sessions: ReadonlyArray<{ readonly sets: ReadonlyArray<SetDone> }>
): ExerciseBest | null =>
  sessions.length === 0 ? null : bestOfSets(Arr.flatMap(sessions, (session) => session.sets))

// What sets of an exercise beat of its best, null when nothing: the first of the measures above it.
// A measure the best has not is a first, never a record
export const prOf = (best: ExerciseBest | null, sets: ReadonlyArray<SetDone>): SetRecord | null => {
  if (best === null) {
    return null
  }
  const done = bestOfSets(sets)
  return Option.getOrNull(
    Arr.findFirst(MEASURES, (measure) => {
      const value = done[measure]
      const before = best[measure]
      return value !== null && before !== null && value > before
        ? Option.some({ measure, value, before })
        : Option.none()
    })
  )
}

// The best once a set is done; a measure it had not stays null, a first all session long
const raised = (best: ExerciseBest, set: SetDone): ExerciseBest => {
  const done = bestOfSets([set])
  return Rec.map(best, (before, measure) =>
    before === null ? null : Math.max(before, done[measure] ?? 0)
  )
}

// Beside each set of a session, in the order done, its record or null: against the best before the
// session and the sets of the exercise already done
export const recordsOf = (
  sets: ReadonlyArray<SessionSet>,
  exercises: Exercises
): ReadonlyArray<SetRecord | null> => {
  const [, records] = Arr.mapAccum(
    sets,
    Rec.map(exercises, ({ best }) => best),
    (bests, set) => {
      const best = bests[set.exercise] ?? null
      return [
        best === null ? bests : { ...bests, [set.exercise]: raised(best, set) },
        prOf(best, [set]),
      ]
    }
  )
  return records
}

// The session's records at its end, one an exercise in the order done: its best of the session
// against the best before it
export const bestRecords = <E>(
  sets: ReadonlyArray<SessionSet>,
  exercises: Exercises<E>
): Array<{ readonly exercise: E; readonly record: SetRecord }> =>
  Arr.flatMap(Arr.dedupe(Arr.map(sets, (set) => set.exercise)), (id) => {
    const exercise = exercises[id]
    const record = prOf(
      exercise?.best ?? null,
      Arr.filter(sets, (set) => set.exercise === id)
    )
    return exercise === undefined || record === null ? [] : [{ exercise, record }]
  })
