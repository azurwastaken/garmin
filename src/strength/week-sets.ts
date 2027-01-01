import { Array as Arr, Number as Num, Order, Record as Rec, pipe } from 'effect'

import { addDays } from '../days.ts'
import { inFrench } from '../words.ts'

import type { Catalogue } from './catalogue.ts'
import { keyOf } from './history.ts'
import type { SetRow, StrengthActivity } from './history.ts'
import { totalOf } from './loads.ts'
import type { LoggedSession, LogRow } from './log.ts'
import { MUSCLE_LABEL } from './muscles.ts'
import type { MuscleGroup, Worked } from './muscles.ts'
import type { StrengthProgram } from './program.ts'

// The sets of a week by muscle group, without I/O: a set counts one for each group its exercise
// works first and a half for each it works too. The easy sets and those not done are left out; a
// set done one side after the other is one set, its sides with two exercises or with one.

export interface MuscleSets {
  readonly group: MuscleGroup
  readonly label: string
  readonly sets: number
}

export interface WeekSets {
  // Its Monday and its Sunday
  readonly from: string
  readonly to: string
  // The most first; a group no set worked is left out
  readonly groups: ReadonlyArray<MuscleSets>
  // The sets of exercises whose muscles the app does not know
  readonly unknown: number
}

interface Done extends Pick<SetRow, 'side'> {
  readonly worked: Worked | null
}

const isWork = (row: Pick<LogRow, 'effort' | 'reps' | 'seconds'>) =>
  row.effort !== 'easy' && (row.reps ?? row.seconds ?? 0) > 0

// What each key of Garmin's works, the first to have it: an exercise the programme sends the watch under
// its own key, then under the closest one, then any other movement
export const workedByKey = (
  { exercises }: StrengthProgram,
  catalogue: Catalogue
): ReadonlyMap<string, Worked> => {
  const sent = Arr.flatMap(exercises, ({ id, garmin, maison }) => [
    { id, garmin },
    ...(maison === null ? [] : [{ id: `${id}_maison`, garmin: maison.garmin }]),
  ])
  const exactFirst = Arr.sortWith(sent, ({ garmin }) => garmin.match === 'closest', Order.Boolean)
  const entries = [
    ...Arr.flatMapNullishOr(exactFirst, ({ id, garmin }) => {
      const known = catalogue.get(id)
      return known && ([`${garmin.category}/${garmin.exercise_name}`, known.worked] as const)
    }),
    ...Arr.flatMapNullishOr([...catalogue.values()], ({ key, worked }) =>
      key === null ? null : ([key, worked] as const)
    ),
  ]
  return new Map(Arr.reverse(entries))
}

// What a set counts for a group: none has both
const shareOf = (group: MuscleGroup) => (row: Done) => {
  if (row.worked === null) {
    return 0
  }
  return row.worked.main.includes(group) ? 1 : Number(row.worked.second.includes(group)) / 2
}

export const weekSets = (input: {
  // Its Monday
  readonly week: string
  readonly logged: ReadonlyArray<LoggedSession>
  // The watch's, a day with a logged session left out (log.ts mergeLogged)
  readonly watch: {
    readonly activities: ReadonlyArray<StrengthActivity>
    readonly sets: ReadonlyArray<SetRow>
  }
  readonly byId: (exercise: string) => Worked | null
  readonly byKey: (key: string) => Worked | null
}): WeekSets => {
  const to = addDays(input.week, 6)
  const inWeek = ({ day }: { readonly day: string }) => day >= input.week && day <= to
  const sessions: ReadonlyArray<ReadonlyArray<Done>> = [
    ...Arr.map(Arr.filter(input.logged, inWeek), ({ sets }) =>
      Arr.flatMap(sets, (row) =>
        isWork(row) ? [{ side: row.side, worked: input.byId(row.exercise) }] : []
      )
    ),
    ...Arr.map(Arr.filter(input.watch.activities, inWeek), ({ id }) =>
      Arr.flatMap(input.watch.sets, (set) => {
        const key = keyOf(set)
        return set.activity_id === id && (set.reps ?? set.duration_s ?? 0) > 0
          ? [{ side: set.side, worked: key === null ? null : input.byKey(key) }]
          : []
      })
    ),
  ]
  const count = (worth: (row: Done) => number) =>
    Num.sumAll(Arr.map(sessions, (rows) => totalOf(rows, worth)))
  return {
    from: input.week,
    to,
    groups: pipe(
      Rec.toEntries(MUSCLE_LABEL),
      Arr.map(([group, label]) => ({ group, label, sets: count(shareOf(group)) })),
      Arr.filter(({ sets }) => sets > 0),
      Arr.sortBy(
        Order.mapInput(Order.flip(Order.Number), (each: MuscleSets) => each.sets),
        Order.mapInput(inFrench, (each: MuscleSets) => each.label)
      )
    ),
    unknown: count(({ worked }) => Number(worked === null)),
  }
}
