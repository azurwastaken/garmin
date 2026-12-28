import { Array as Arr, Number as Num, Option, Order, pipe, String as Str } from 'effect'

import { addDays, daysBetween, mondayOf } from '../days.ts'
import { quoted } from '../format.ts'
import { daysIn, dueOf } from '../goals/adherence.ts'
import type { Read } from '../goals/adherence.ts'
import { lostRhythms, weeksIn } from '../goals/challenges.ts'
import { spansOf } from '../goals/goal.ts'
import type { Time } from '../goals/practice.ts'
import type { DailyWeighIns } from '../nutrition/trend.ts'
import { maxOrNull, weeklyCounts } from '../strength/history.ts'
import type { Progression } from '../strength/history.ts'

// Six rare feats, without I/O: each hangs on days, sets and weigh-ins, and is worked out again at each
// read, so that one earned stays while they stand

// detail: what it asks, or what was done once it is earned
interface FeatNamed {
  readonly id:
    | 'comeback'
    | 'first_boss'
    | 'habit_anchored'
    | 'hours_100'
    | 'strength_15bw'
    | 'strength_block_8w'
  readonly title: string
  readonly detail: string
}

// Earned, on the first day it was; else as far as the closest to it is, once something measures it
type Standing =
  | { readonly state: 'earned'; readonly on: string }
  | {
      readonly state: 'under_way'
      readonly now: number
      readonly target: number
      readonly unit: string
    }
  | { readonly state: 'unmeasured' }

export type Feat = FeatNamed & Standing

// What a goal, a lift or the programme says of a feat. on: the day it earned it, `did` what was done then;
// now: how far it is, null when nothing measures it
interface Reached {
  readonly on: string | null
  readonly did: string
  readonly now: number | null
}

interface Asked extends FeatNamed {
  readonly target: number
  readonly unit: string
}

const featOf = ({ target, unit, ...feat }: Asked, all: ReadonlyArray<Reached>): Feat => {
  const earned = pipe(
    all,
    Arr.flatMap(({ on, did }) => (on === null ? [] : [{ on, did }])),
    Arr.sortWith(({ on }) => on, Order.String),
    Arr.head
  )
  const now = maxOrNull(Arr.map(all, (one) => one.now))
  return Option.match(earned, {
    onNone: (): Feat =>
      now === null
        ? { ...feat, state: 'unmeasured' }
        : { ...feat, state: 'under_way', now, target, unit },
    onSome: ({ on, did }): Feat => ({ ...feat, detail: did, state: 'earned', on }),
  })
}

const firstOf = (days: ReadonlyArray<string>): string | null =>
  Arr.isReadonlyArrayNonEmpty(days) ? Arr.min(days, Order.String) : null

// Seven days, by the last of them. held: null, passed over
interface Week {
  readonly to: string
  readonly held: boolean | null
}

const nextRow = (row: number, held: boolean | null) => {
  if (held === null) {
    return row
  }
  return held ? row + 1 : 0
}

// Weeks one after the other: the day the first row of `target` was whole, and the row under way
const rowOf = (weeks: ReadonlyArray<Week>, target: number): Pick<Reached, 'now' | 'on'> => {
  const [now, rows] = Arr.mapAccum(weeks, 0, (row, { to, held }) => {
    const next = nextRow(row, held)
    return [next, { to, row: next }] as const
  })
  return {
    now,
    on: firstOf(Arr.flatMap(rows, ({ to, row }) => (row === target ? [to] : []))),
  }
}

// A goal as its days say, and every time it was practised
export interface Practised {
  readonly one: Read
  readonly times: ReadonlyArray<Time>
}

const milestoneReached = ({ one: { goal } }: Practised): Reached => ({
  on: firstOf(Arr.flatMap(goal.milestones ?? [], ({ done }) => (done === null ? [] : [done]))),
  did: `Tu as validé un premier jalon pour ${quoted(goal.title)}.`,
  now: 0,
})

const HABIT_WEEKS = 4

// Over the calendar weeks, from its first method's
const habitAnchored =
  (last: string) =>
  ({ one }: Practised): Reached => {
    const [first] = spansOf(one.goal)
    const weeks =
      first === undefined ? [] : weeksIn(one, { from: mondayOf(first.method.from), to: last })
    return {
      ...rowOf(weeks, HABIT_WEEKS),
      did: 'Tu as tenu au moins 80 % de ton programme pendant quatre semaines de suite.',
    }
  }

const RHYTHM_WEEKS = 2

// Over the weeks since each change, from its day
const rhythmFound =
  (last: string) =>
  ({ one }: Practised): Reached => {
    const rows = Arr.map(lostRhythms(one), (from) =>
      rowOf(weeksIn(one, { from, to: last }), RHYTHM_WEEKS)
    )
    return {
      on: firstOf(Arr.flatMap(rows, ({ on }) => (on === null ? [] : [on]))),
      did: 'Après un changement, tu as retrouvé ton rythme pendant deux semaines de suite.',
      now: maxOrNull(Arr.map(rows, ({ now }) => now)),
    }
  }

const MANY_HOURS = 100

const hoursAdded =
  (last: string) =>
  ({ one, times }: Practised): Reached => {
    const over = Arr.filter(times, ({ day }) => day <= last)
    const [minutes, sums] = Arr.mapAccum(over, 0, (before, { day, minutes: more }) => {
      const sum = before + (more ?? 0)
      return [sum, { day, hours: Math.round(sum) / 60 }] as const
    })
    return {
      on: firstOf(Arr.flatMap(sums, ({ day, hours }) => (hours >= MANY_HOURS ? [day] : []))),
      did: `Tu as cumulé 100 h sur ${quoted(one.goal.title)}.`,
      // Whole hours: never a hundred before they are
      now: Math.floor(Math.round(minutes) / 60),
    }
  }

// Earned by any goal, on days that are over; on its way with an open one, or all to do before there is a goal
export const goalFeats = (goals: ReadonlyArray<Practised>, today: string): ReadonlyArray<Feat> => {
  const last = addDays(today, -1)
  const each = (reachedBy: (practised: Practised) => Reached) => [
    { on: null, did: '', now: 0 },
    ...Arr.map(goals, (practised) =>
      practised.one.goal.state.kind === 'open'
        ? reachedBy(practised)
        : { ...reachedBy(practised), now: null }
    ),
  ]
  return [
    featOf(
      {
        id: 'first_boss',
        title: 'Premier jalon',
        detail: 'Valide un premier jalon dans un objectif.',
        target: 1,
        unit: 'jalon',
      },
      each(milestoneReached)
    ),
    featOf(
      {
        id: 'habit_anchored',
        title: 'Habitude ancrée',
        detail: 'Tiens au moins 80 % de ton programme pendant quatre semaines de suite.',
        target: HABIT_WEEKS,
        unit: 'semaines',
      },
      each(habitAnchored(last))
    ),
    featOf(
      {
        id: 'comeback',
        title: 'Retour au sommet',
        detail: 'Après un changement, retrouve ton rythme pendant deux semaines de suite.',
        target: RHYTHM_WEEKS,
        unit: 'semaines',
      },
      each(rhythmFound(last))
    ),
    featOf(
      {
        id: 'hours_100',
        title: 'Cent heures',
        detail: 'Cumule 100 h sur un même objectif.',
        target: MANY_HOURS,
        unit: 'h',
      },
      each(hoursAdded(last))
    ),
  ]
}

// A lift's estimated maximum against what the body weighed then
export interface Ratio {
  readonly day: string
  readonly name: string
  readonly ratio: number
}

// Garmin's categories of the lifts that move several joints
const COMPOUND: ReadonlySet<string> = new Set([
  'BENCH_PRESS',
  'DEADLIFT',
  'LUNGE',
  'OLYMPIC_LIFT',
  'ROW',
  'SHOULDER_PRESS',
  'SQUAT',
])

const KNOWN_DAYS = 30

// The last weigh-in up to a day, never one after it: it would change what that day was worth. None: the
// last one is older than 30 days
const weightOn = (weighIns: DailyWeighIns, day: string): Option.Option<number> => {
  const from = addDays(day, -KNOWN_DAYS)
  return Option.map(
    Arr.findLast(weighIns, (weighIn) => from <= weighIn.day && weighIn.day <= day),
    ({ weight_kg }) => weight_kg
  )
}

// Of the compound lifts, to the hundredth
export const ratiosOf = (
  progressions: ReadonlyArray<Progression>,
  weighIns: DailyWeighIns
): ReadonlyArray<Ratio> =>
  pipe(
    progressions,
    Arr.filter(({ key }) => COMPOUND.has(Arr.headNonEmpty(Str.split(key, '/')))),
    Arr.flatMap(({ name, points }) =>
      Arr.flatMap(points, ({ day, e1rm_kg }) =>
        e1rm_kg === null
          ? []
          : Arr.map(Option.toArray(weightOn(weighIns, day)), (weight) => ({
              day,
              name,
              ratio: Num.round(e1rm_kg / weight, 2),
            }))
      )
    )
  )

const HEAVY = 1.5
const BLOCK_WEEKS = 8

export interface StrengthRead {
  readonly today: string
  // Of every session, once each
  readonly days: ReadonlyArray<string>
  // The programme's sessions a week
  readonly target: number
  readonly ratios: ReadonlyArray<Ratio>
  // The days in bed, hurt or away
  readonly off: ReadonlySet<string>
}

// The weeks over since the first session's, each asked its share of the programme over the days at home and
// well, as a goal's is: one with too few of them is passed over, unless it was held all the same
const trainedWeeks = ({ today, days, target, off }: StrengthRead): ReadonlyArray<Week> => {
  const first = firstOf(days)
  if (first === null) {
    return []
  }
  const count = daysBetween(mondayOf(first), mondayOf(today)) / 7 + 1
  return Arr.map(Arr.dropRight(weeklyCounts(days, today, count), 1), ({ week, sessions }) => {
    const to = addDays(week, 6)
    const asked = dueOf(
      target,
      Arr.countBy(daysIn({ from: week, to }), (day) => !off.has(day)),
      7
    )
    return { to, held: asked === 0 && sessions < target ? null : sessions >= asked }
  })
}

export const strengthFeats = (read: StrengthRead): ReadonlyArray<Feat> => [
  featOf(
    {
      id: 'strength_15bw',
      title: 'Une fois et demie ton poids',
      detail: 'Atteins une force estimée de 1,5 fois ton poids sur un exercice polyarticulaire.',
      target: HEAVY,
      unit: '× ton poids',
    },
    // Once its day is over: a weigh-in still to come would change it
    Arr.map(
      Arr.filter(read.ratios, ({ day }) => day < read.today),
      ({ day, name, ratio }) => ({
        on: ratio >= HEAVY ? day : null,
        did: `Tu as atteint une force estimée de 1,5 fois ton poids sur ${quoted(name)}.`,
        now: ratio,
      })
    )
  ),
  featOf(
    {
      id: 'strength_block_8w',
      title: 'Huit semaines de renfo',
      detail: 'Suis le rythme prévu par ton programme pendant huit semaines de suite.',
      target: BLOCK_WEEKS,
      unit: 'semaines',
    },
    [
      {
        ...rowOf(trainedWeeks(read), BLOCK_WEEKS),
        did: 'Tu as suivi le rythme prévu par ton programme pendant huit semaines de suite.',
      },
    ]
  ),
]
