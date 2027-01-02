import { Array as Arr, Number as Num, Order, pipe } from 'effect'

import { addDays, mondayOf } from '../days.ts'

import { setCount, setsSummary, totalOf } from './loads.ts'
import type { DoneSet } from './loads.ts'

// The strength sessions done, without I/O: the sessions per week against the target, each key
// exercise's progression session by session, the last session in full

export interface StrengthActivity {
  readonly id: number
  readonly day: string
  readonly name: string | null
  // The workout the watch ran (its calendar name, "Renfo A - …"), from the FIT file
  readonly workout_name: string | null
  readonly minutes: number | null
}

// A strength_sets row, and its side: the watch says none (withSides)
export interface SetRow extends Pick<DoneSet, 'side'> {
  readonly activity_id: number
  readonly idx: number
  readonly category: string | null
  readonly exercise_name: string | null
  readonly reps: number | null
  readonly weight_kg: number | null
  readonly duration_s: number | null
}

export interface WeekCount {
  // Its Monday
  readonly week: string
  readonly sessions: number
}

interface ProgressPoint {
  readonly day: string
  readonly activity_id: number
  // Its sets, their repetitions, their seconds: of one side, done a side at a time
  readonly sets: number
  readonly reps: number
  // The heaviest load lifted, and the best estimated one-repetition maximum (Epley), with a load
  readonly top_kg: number | null
  readonly e1rm_kg: number | null
  // Σ load × reps, of both sides
  readonly volume_kg: number
  // Σ seconds, for a held exercise (a plank)
  readonly seconds: number
}

export interface Progression {
  // The catalog's keys: CATEGORY/EXERCISE_NAME
  readonly key: string
  readonly name: string
  readonly points: ReadonlyArray<ProgressPoint>
}

export interface LastSession {
  readonly activity: StrengthActivity
  readonly exercises: ReadonlyArray<{
    readonly key: string | null
    readonly name: string
    // « 3 × 10 à 12 kg par côté »
    readonly summary: string
    readonly sets: ReadonlyArray<Pick<SetRow, 'duration_s' | 'reps' | 'side' | 'weight_kg'>>
  }>
}

// The sessions of each of the `weeks` weeks up to `today`'s, oldest first, empty weeks included
export const weeklyCounts = (
  days: ReadonlyArray<string>,
  today: string,
  weeks: number
): Array<WeekCount> => {
  const last = mondayOf(today)
  const counts = Map.groupBy(days, mondayOf)
  return Array.from({ length: weeks }, (_, index) => {
    const week = addDays(last, -7 * (weeks - 1 - index))
    return { week, sessions: counts.get(week)?.length ?? 0 }
  })
}

// Epley's estimate of the one-repetition maximum: a load lifted 1 to 12 times, else null (past 12
// the estimate says more about endurance than strength)
export const epley = (kg: number | null, reps: number | null): number | null =>
  kg === null || reps === null || kg <= 0 || reps < 1 || reps > 12
    ? null
    : Num.round(kg * (1 + reps / 30), 1)

export const keyOf = (set: Pick<SetRow, 'category' | 'exercise_name'>) =>
  set.category === null || set.exercise_name === null
    ? null
    : `${set.category}/${set.exercise_name}`

// The watch's rows, in their order, each with its side: in a workout of the app it counts as a set each
// side of what it is sent a side at a time (`sided`, workout.ts), the left first
export const withSides = <
  Row extends Omit<SetRow, 'side'> & Pick<StrengthActivity, 'name' | 'workout_name'>,
>(
  rows: ReadonlyArray<Row>,
  sided: ReadonlySet<string>
): Array<Row & Pick<SetRow, 'side'>> => {
  const last = new Map<string, SetRow['side']>()
  return Arr.map(rows, (row) => {
    const key = keyOf(row)
    if (key === null || !sided.has(key) || sessionIdOf(row) === null) {
      return { ...row, side: null }
    }
    const exercise = `${row.activity_id} ${key}`
    const side = last.get(exercise) === 'left' ? 'right' : 'left'
    last.set(exercise, side)
    return { ...row, side }
  })
}

// A row as the logbook keeps one: the watch says no effort
export const doneSet = ({ side, reps, weight_kg, duration_s }: SetRow): DoneSet => ({
  side,
  reps,
  weight_kg,
  seconds: duration_s === null ? null : Math.round(duration_s),
  effort: null,
})

// The greatest of the values there are, null without one
export const maxOrNull = (values: ReadonlyArray<number | null>) =>
  pipe(
    values,
    Arr.filter((value) => value !== null),
    Arr.match({ onEmpty: () => null, onNonEmpty: Arr.max(Order.Number) })
  )

// The load a set lifted; null: none, or it was missed
const liftedKg = ({ reps, weight_kg }: SetRow) => (weight_kg === 0 || reps === 0 ? null : weight_kg)

const pointOf = (activity: StrengthActivity, sets: ReadonlyArray<SetRow>): ProgressPoint => ({
  day: activity.day,
  activity_id: activity.id,
  sets: setCount(sets),
  reps: totalOf(sets, (set) => set.reps ?? 0),
  top_kg: maxOrNull(Arr.map(sets, liftedKg)),
  e1rm_kg: maxOrNull(Arr.map(sets, (set) => epley(set.weight_kg, set.reps))),
  volume_kg: Math.round(
    Arr.reduce(sets, 0, (sum, set) => sum + (set.weight_kg ?? 0) * (set.reps ?? 0))
  ),
  seconds: Math.round(totalOf(sets, (set) => set.duration_s ?? 0)),
})

// Oldest first, the sessions of a day in their ids' order
const byDay = Order.combine(
  Order.mapInput(Order.String, (activity: StrengthActivity) => activity.day),
  Order.mapInput(Order.Number, (activity: StrengthActivity) => activity.id)
)

// Each exercise of `keys` (the programme's), then any other done in two sessions or more: its
// points session by session, oldest first; `nameOf` names a key
export const progressions = (
  sets: ReadonlyArray<SetRow>,
  activities: ReadonlyArray<StrengthActivity>,
  keys: ReadonlyArray<string>,
  nameOf: (key: string) => string
): Array<Progression> => {
  const dayOrder = Arr.sort(activities, byDay)
  const byKey = Map.groupBy(
    Arr.filter(sets, (set) => keyOf(set) !== null),
    (set) => keyOf(set) ?? ''
  )
  const pointsOf = (key: string) => {
    const byActivity = Map.groupBy(byKey.get(key) ?? [], (set) => set.activity_id)
    return Arr.flatMap(dayOrder, (activity) => {
      const done = byActivity.get(activity.id)
      return done === undefined ? [] : [pointOf(activity, done)]
    })
  }
  const others = Arr.filter(
    [...byKey.keys()],
    (key) =>
      !keys.includes(key) &&
      new Set(Arr.map(byKey.get(key) ?? [], (set) => set.activity_id)).size >= 2
  )
  return pipe(
    [...new Set([...keys, ...others])],
    Arr.map((key) => ({ key, name: nameOf(key), points: pointsOf(key) })),
    Arr.filter((progression) => progression.points.length > 0)
  )
}

// The newest session, its sets grouped by exercise in the order done
export const lastSession = (
  sets: ReadonlyArray<SetRow>,
  activities: ReadonlyArray<StrengthActivity>,
  nameOf: (key: string) => string
): LastSession | null => {
  const [activity] = Arr.sort(activities, Order.flip(byDay))
  if (activity === undefined) {
    return null
  }
  const own = pipe(
    sets,
    Arr.filter((set) => set.activity_id === activity.id),
    Arr.sortWith((set) => set.idx, Order.Number)
  )
  // Consecutive sets of one exercise are one line; the same exercise later again is a new one
  const exercises: Array<{ key: string | null; name: string; sets: Array<SetRow> }> = []
  for (const set of own) {
    const key = keyOf(set)
    const current = exercises.at(-1)
    if (current?.key === key) {
      current.sets.push(set)
    } else {
      exercises.push({
        key,
        name: key === null ? 'exercice non reconnu' : nameOf(key),
        sets: [set],
      })
    }
  }
  return {
    activity,
    exercises: Arr.map(exercises, ({ key, name, sets: done }) => ({
      key,
      name,
      summary: setsSummary(Arr.map(done, doneSet)),
      sets: Arr.map(done, ({ side, reps, weight_kg, duration_s }) => ({
        side,
        reps,
        weight_kg,
        duration_s,
      })),
    })),
  }
}

// The programme session a strength activity ran ("Renfo B - jeu 03/12 - …"), else null
export const sessionIdOf = (activity: Pick<StrengthActivity, 'name' | 'workout_name'>) =>
  /^Renfo ([A-Z])\b/u.exec(activity.workout_name ?? activity.name ?? '')?.[1] ?? null
