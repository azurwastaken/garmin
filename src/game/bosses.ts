import { Array as Arr, Order, pipe } from 'effect'
import type { Option } from 'effect'

import { addDays, daysBetween, earlierDay } from '../days.ts'
import { followedIn } from '../goals/adherence.ts'
import type { Read, Span } from '../goals/adherence.ts'
import type { Goal } from '../goals/goal.ts'
import { askedOver, minutesOf, timesOf } from '../goals/practice.ts'
import type { ListedRace } from '../races/races.ts'

import type { BossRef, Choices, Season } from './season.ts'

// The tests of a season as they stand, without I/O: a race is won by the watch, a milestone by its own day,
// as soon as either is known, up to the season's last day and no further. Nothing of it is written

export interface RunDone {
  readonly day: string
  readonly km: number | null
  readonly elapsed_s: number | null
}

// runs: from the season's first day, or from its earliest race's; planned: the days with a run planned, from
// today; races, goals: null while their part is off
export interface BossReads {
  readonly today: string
  readonly races: ReadonlyArray<ListedRace> | null
  readonly goals: ReadonlyArray<Read> | null
  readonly runs: ReadonlyArray<RunDone>
  readonly planned: ReadonlyArray<string>
}

// How much of a test's preparation is done since the season's first day; asked: null once no more is asked
// than what is done
export interface Counted {
  readonly unit: 'minutes' | 'runs' | 'times'
  readonly done: number
  readonly asked: number | null
}
// later: the season has not started
export type Prep = ({ readonly state: 'counted' } & Counted) | { readonly state: 'later' }

// day: null for a milestone whose date was taken away; prep: null when nothing asks for any
interface BossFacts {
  readonly name: string
  readonly day: string | null
  readonly of:
    | { readonly kind: 'race'; readonly km: number }
    | { readonly kind: 'milestone'; readonly goal: string }
  readonly prep: Prep | null
}

interface Won {
  readonly on: string
  // The race's, null for a milestone and for a run the watch gave none
  readonly time_s: number | null
}
// in_days: null without a day to count to
type Outcome =
  | { readonly state: 'ahead'; readonly in_days: number | null }
  | ({ readonly state: 'defeated' } & Won)
  | { readonly state: 'missed' }

export type BossSeen = { readonly ref: BossRef } & (
  | { readonly state: 'missing' }
  | (BossFacts & Outcome)
)
export type BossKnown = Exclude<BossSeen, { readonly state: 'missing' }>
export type BossAhead = Extract<BossSeen, { readonly state: 'ahead' }>

// Not won, it is ahead until its day is over, or the season's last one, the earlier
const outcomeOf = (won: Won | null, day: string | null, { to }: Season, today: string): Outcome => {
  if (won !== null) {
    return { state: 'defeated', ...won }
  }
  return today <= earlierDay(day ?? to, to)
    ? { state: 'ahead', in_days: day === null ? null : daysBetween(today, day) }
    : { state: 'missed' }
}

const isIn =
  ({ from, to }: Span) =>
  (day: string) =>
    from <= day && day <= to

const counted = (unit: Counted['unit'], done: number, asked: number): Counted => ({
  unit,
  done,
  asked: asked > done ? asked : null,
})

// Counted from the season's first day to a test's last one, and no further than the season's own: put off
// past it, a test is prepared in the season as far as the season goes
const prepOf = (
  countIn: (span: Span) => Counted | null,
  last: string,
  { from, to }: Season,
  today: string
): Prep | null => {
  const span = { from, to: earlierDay(last, to) }
  const count = span.from > span.to ? null : countIn(span)
  if (count === null) {
    return null
  }
  return today < from ? { state: 'later' } : { state: 'counted', ...count }
}

// A day counts once, whatever its files, done or still planned
const runsIn =
  ({ runs, planned }: BossReads) =>
  (span: Span): Counted => {
    const done = Arr.dedupe(
      Arr.filter(
        Arr.map(runs, ({ day }) => day),
        isIn(span)
      )
    )
    const all = Arr.dedupe([...done, ...Arr.filter(planned, isIn(span))])
    return counted('runs', done.length, all.length)
  }

// What its goal noted, out of what its methods ask: a length foreseen, an illness or a trip not taken off
const notedIn =
  (one: Read) =>
  (span: Span): Counted | null => {
    if (followedIn(one.goal, span).length === 0) {
      return null
    }
    const times = Arr.filter(timesOf(one), ({ day }) => isIn(span)(day))
    const asked = askedOver(one.goal, span)
    return asked.minutes === null
      ? counted(
          'times',
          Arr.countBy(times, ({ done }) => done),
          asked.times
        )
      : counted('minutes', minutesOf(times) ?? 0, asked.minutes)
  }

// So much of its distance makes a run the race's
const WHOLE = 0.9

type RefOf<K extends BossRef['kind']> = Extract<BossRef, { readonly kind: K }>

const raceSeen = (season: Season, reads: BossReads, ref: RefOf<'race'>): BossSeen => {
  const [race] = Arr.flatMap(reads.races ?? [], (one) =>
    one._tag === 'Race' && one.slug === ref.slug ? [one] : []
  )
  if (race === undefined) {
    return { ref, state: 'missing' }
  }
  const { name, date: day, km } = race
  const [raced] = pipe(
    day > season.to ? [] : reads.runs,
    Arr.filter((run) => run.day === day && (run.km ?? 0) >= WHOLE * km),
    Arr.sortWith((run) => Math.abs((run.km ?? 0) - km), Order.Number)
  )
  const won = raced === undefined ? null : { on: day, time_s: raced.elapsed_s }
  return {
    ref,
    name,
    day,
    of: { kind: 'race', km },
    prep: prepOf(runsIn(reads), addDays(day, -1), season, reads.today),
    ...outcomeOf(won, day, season, reads.today),
  }
}

const milestoneSeen = (season: Season, reads: BossReads, ref: RefOf<'milestone'>): BossSeen => {
  const [found] = Arr.flatMap(reads.goals ?? [], (one) =>
    one.goal.id === ref.goal
      ? Arr.flatMap(one.goal.milestones ?? [], (milestone) =>
          milestone.id === ref.milestone ? [{ one, milestone }] : []
        )
      : []
  )
  if (found === undefined) {
    return { ref, state: 'missing' }
  }
  const { one, milestone } = found
  const { text: name, by: day, done } = milestone
  const won = done === null || done > season.to ? null : { on: done, time_s: null }
  return {
    ref,
    name,
    day,
    of: { kind: 'milestone', goal: one.goal.title },
    prep: prepOf(notedIn(one), won?.on ?? day ?? season.to, season, reads.today),
    ...outcomeOf(won, day, season, reads.today),
  }
}

// By day, those without one after, those that are gone last
const byDay = Order.combine(
  Order.mapInput(Order.Boolean, (boss: BossSeen) => boss.state === 'missing'),
  Order.mapInput(Order.String, (boss: BossSeen) =>
    boss.state === 'missing' ? '' : (boss.day ?? '9999-12-31')
  )
)

// Those of a part that is off are left out
export const bossesOf = (season: Season, reads: BossReads): ReadonlyArray<BossSeen> =>
  Arr.sort(
    Arr.flatMap(season.bosses, (ref) => {
      if (ref.kind === 'race') {
        return reads.races === null ? [] : [raceSeen(season, reads, ref)]
      }
      return reads.goals === null ? [] : [milestoneSeen(season, reads, ref)]
    }),
    byDay
  )

// What a season may take, of the parts that are on: every goal, every race, every milestone
export const choicesOf = ({ races, goals }: Pick<BossReads, 'goals' | 'races'>): Choices => {
  const closedOn = ({ state }: Goal) => (state.kind === 'open' ? null : state.on)
  return {
    goals:
      goals &&
      Arr.map(goals, ({ goal }) => ({ ref: goal.id, name: goal.title, until: closedOn(goal) })),
    races:
      races &&
      Arr.flatMap(races, (race) =>
        race._tag === 'Race'
          ? [
              {
                ref: { kind: 'race' as const, slug: race.slug },
                name: race.name,
                day: race.date,
                until: race.date,
              },
            ]
          : []
      ),
    milestones:
      goals &&
      Arr.flatMap(goals, ({ goal }) =>
        Arr.map(goal.milestones ?? [], ({ id, text, by, done }) => ({
          ref: { kind: 'milestone' as const, goal: goal.id, milestone: id },
          name: text,
          day: by,
          until: done ?? closedOn(goal),
        }))
      ),
  }
}

// The first of them still to come
export const nextBoss = (bosses: ReadonlyArray<BossSeen>): Option.Option<BossAhead> =>
  Arr.findFirst(bosses, (boss) => boss.state === 'ahead')
