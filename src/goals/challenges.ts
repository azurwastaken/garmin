import { Array as Arr, Option, Order, Result, pipe } from 'effect'

import type { Instant } from '../caffeine/intake.ts'
import { addDays, daysBetween } from '../days.ts'
import type { Changed } from '../json-files.ts'

import { atHome, daysIn, daysOf, dueOf, isDone, shareOf, sumOf, weekOver } from './adherence.ts'
import type { ActionDay, DayState, Judged, Known, Rate } from './adherence.ts'
import {
  changedGoal,
  editedGoal,
  formOn,
  formsOf,
  methodsOf,
  openOf,
  withAction,
  withChallenge,
} from './goal.ts'
import type { Challenge, Goal, GoalList, Method } from './goal.ts'
import type { Lever } from './levers.ts'

// Seven days of trying something on an action, and what a change brought back, without I/O. A challenge
// is on file as it was accepted: what is tried, and from when. How it goes is worked out from the days
// at each read, so that a day put right later counts.

// A goal, and what the app knows of its days, as of its last one once it is closed
type Read = Pick<Judged, 'goal' | 'known'>

const CHALLENGE_DAYS = 7

// Under way; over, on the day it was decided: won as soon as it has all it asked, else expired after its
// last day; or passed: too few of its days can be known to say, and it tried nothing
type Standing =
  | { readonly state: 'active' }
  | { readonly state: 'passed' }
  | { readonly state: 'expired' | 'won'; readonly over: string }

// whole: only the times done to their whole length count; open: its days that can still be done, today
// until it is; before: the seven days before it, null when too few of them say something, or when they
// were counted another way
export type ChallengeSeen = Challenge &
  Standing & {
    readonly until: string
    readonly rate: Rate
    readonly whole: boolean
    readonly open: number
    readonly before: Rate | null
  }

// The days left can no longer hold what it still asks
export const isOutOfReach = ({ rate, open }: Pick<ChallengeSeen, 'open' | 'rate'>) =>
  rate.done + open < rate.due

// The methods a goal had, each with its last day, null for the one followed
const spansOf = ({
  method,
  past,
}: Goal): ReadonlyArray<{ readonly method: Method; readonly until: string | null }> => [
  ...Arr.map(past, (one) => ({ method: one, until: one.until })),
  ...(method === null ? [] : [{ method, until: null }]),
]

// Its days, read for what is tried. One not done, or not to its whole length when a target was brought
// down, is still open today, excused in bed, or away unless the trip is what it is about, else a miss
const daysTried = (
  { lever }: Challenge,
  whole: boolean,
  { today, resting, away }: Known,
  days: ReadonlyArray<ActionDay>
): ReadonlyArray<ActionDay> => {
  const undone = ({ day, state }: ActionDay): DayState => {
    // A night's was over before its form was chosen
    if (day >= today && state !== 'before') {
      return 'open'
    }
    const isExcused = resting.has(day) || (away.has(day) && lever !== 'use_short')
    return state === 'unknown' || isExcused ? 'unknown' : 'missed'
  }
  const isHeld = ({ state }: ActionDay) => (whole ? state === 'kept' : isDone(state))
  return Arr.map(days, (day) => (isHeld(day) ? day : { ...day, state: undone(day) }))
}

// How its days stand: due is over those that can be known, all those to come among them. Its first day
// counts too, though it may have been over when it was chosen: gone by undone, no more is asked than the
// days after it. Read day after day, so that once won, no day after takes it back
const standingOf = (
  { days, perWeek }: { readonly days: ReadonlyArray<ActionDay>; readonly perWeek: number },
  until: string,
  today: string
): Standing & { readonly rate: Rate } => {
  const isLate = Option.exists(Arr.head(days), ({ state }) => state === 'missed')
  const askedBy = (gone: ReadonlyArray<ActionDay>) => {
    const known = CHALLENGE_DAYS - Arr.filter(gone, ({ state }) => state === 'unknown').length
    return Math.min(dueOf(perWeek, known, CHALLENGE_DAYS), known - (isLate ? 1 : 0))
  }
  const heldIn = (gone: ReadonlyArray<ActionDay>) => Arr.filter(gone, ({ state }) => isDone(state))
  const won = Arr.findFirst(days, (_, index) => {
    const gone = Arr.take(days, index + 1)
    const due = askedBy(gone)
    return Option.map(Arr.get(heldIn(gone), due - 1), ({ day }) => ({
      state: 'won' as const,
      over: day,
      rate: { done: due, due },
    }))
  })
  if (Option.isSome(won)) {
    return won.value
  }
  const due = askedBy(days)
  const rate = { done: heldIn(days).length, due }
  if (due === 0) {
    return { state: 'passed', rate: { done: 0, due } }
  }
  return today > until ? { state: 'expired', over: until, rate } : { state: 'active', rate }
}

// A challenge as its days say it goes, read under the form it was begun with; none: that form, or its
// method, gave way to another before it was decided
const seenIn =
  ({ goal, known }: Read) =>
  (challenge: Challenge): Option.Option<ChallengeSeen> =>
    Option.gen(function* () {
      const { action: id, from, lever } = challenge
      const span = yield* Arr.findFirst(spansOf(goal), ({ method }) =>
        Arr.some(method.actions, (action) => action.id === id)
      )
      const action = yield* Arr.findFirst(span.method.actions, (one) => one.id === id)
      const forms = formsOf(span.method, action)
      const form = yield* formOn(forms, from)
      const until = addDays(from, CHALLENGE_DAYS - 1)
      const last = form.until ?? span.until
      const isCut = last !== null && last < until
      const whole = lever === 'lower_target'
      const within = { from, to: isCut ? last : until }
      const days = daysTried(challenge, whole, known, daysOf(forms, goal.ticks, known, within))
      const standing = standingOf({ days, perWeek: form.action.per_week }, until, known.today)
      if (isCut && standing.state !== 'won') {
        return yield* Option.none()
      }
      const eve = daysOf(forms, goal.ticks, known, {
        from: addDays(from, -7),
        to: addDays(from, -1),
      })
      const { judged, rate } = weekOver(forms)(Arr.map(eve, atHome(known)))
      return {
        ...challenge,
        ...standing,
        until,
        whole,
        open: Arr.filter(days, ({ state }) => state === 'open').length,
        before: judged && !whole ? rate : null,
      }
    })

// Every challenge of a goal, the latest first
export const challengesOf = (one: Read): ReadonlyArray<ChallengeSeen> =>
  pipe(one.goal.challenges ?? [], Arr.map(seenIn(one)), Arr.getSomes, Arr.reverse)

const LEFT_ALONE_DAYS = 28

// What is being tried, or was so lately that it is not proposed again
export const triedLately = (
  challenges: ReadonlyArray<ChallengeSeen>,
  today: string
): ReadonlyArray<ChallengeSeen> =>
  Arr.filter(
    challenges,
    (one) =>
      one.state === 'active' ||
      (one.state !== 'passed' && daysBetween(one.over, today) <= LEFT_ALONE_DAYS)
  )

// What a proposal changes, then its seven days on the action it is about, from today
export const startedChallenge = (
  goals: GoalList,
  id: Instant,
  { kind, action, idea, change }: Lever,
  at: number
): Result.Result<Changed<GoalList, Goal>, string> => {
  const others =
    change?.of === 'goal'
      ? Result.map(
          changedGoal(goals, change.id, (other) =>
            Result.flatMap(openOf(other), (open) =>
              editedGoal(open, { priority: change.priority }, at)
            )
          ),
          ({ next }) => next
        )
      : Result.succeed(goals)
  return Result.flatMap(others, (next) =>
    changedGoal(next, id, (goal) =>
      pipe(
        openOf(goal),
        Result.flatMap((open) =>
          change?.of === 'action' ? withAction(open, action, change.to, at) : Result.succeed(open)
        ),
        Result.flatMap(openOf),
        Result.map((open) => withChallenge(open, { action, lever: kind, idea }, at))
      )
    )
  )
}

// A rhythm found again: since: the day of the change; before: the weeks before it that can be told;
// weeks: the first two in a row that held since; on: the last day of the second
export interface Comeback {
  readonly since: string
  readonly on: string
  readonly before: Rate
  readonly weeks: readonly [Rate, Rate]
}

interface Block {
  readonly to: string
  readonly rate: Rate
}

// Seven days of a goal, its actions together, under the method followed on the last of them; none: too
// few of these days, at home and well, are known
const blockIn =
  ({ goal, known }: Read) =>
  (days: Arr.NonEmptyReadonlyArray<string>): Option.Option<Block> => {
    const to = Arr.lastNonEmpty(days)
    const actions = pipe(
      Arr.findFirst(
        spansOf(goal),
        ({ method, until }) => method.from <= to && (until === null || to <= until)
      ),
      Option.match({
        onNone: () => [],
        onSome: ({ method }) => Arr.map(method.actions, (action) => formsOf(method, action)),
      })
    )
    const span = { from: Arr.headNonEmpty(days), to }
    const weeks = pipe(
      actions,
      Arr.map((forms) =>
        weekOver(forms)(Arr.map(daysOf(forms, goal.ticks, known, span), atHome(known)))
      ),
      Arr.filter(({ judged }) => judged)
    )
    return weeks.length === 0
      ? Option.none()
      : Option.some({ to, rate: sumOf(Arr.map(weeks, ({ rate }) => rate)) })
  }

// The days something was changed, the latest first: an action given another form, a challenge begun, a
// method in place of another
const changesOf = (goal: Goal): ReadonlyArray<string> => {
  const adapted = Arr.flatMap(methodsOf(goal), (method) =>
    Arr.flatMap(method.actions, (action) =>
      Arr.map(Arr.drop(formsOf(method, action), 1), (form) => form.action.from)
    )
  )
  const replaced = Arr.flatMap(goal.past, ({ until, ended }) =>
    ended === 'replaced' ? [addDays(until, 1)] : []
  )
  const tried = Arr.map(goal.challenges ?? [], ({ from }) => from)
  return Arr.sort(Arr.dedupe([...adapted, ...replaced, ...tried]), Order.flip(Order.String))
}

const WEEKS_BEFORE = 4

// Under half before the change, over two weeks at least of the four, then two weeks in a row at 80 %
const comebackSince =
  (one: Read) =>
  (since: string): Option.Option<Comeback> => {
    const blocksIn = (from: string, to: string) =>
      pipe(
        Arr.chunksOf(daysIn({ from, to }), 7),
        Arr.filter((days) => days.length === 7),
        Arr.map(blockIn(one)),
        Arr.getSomes
      )
    const earlier = blocksIn(addDays(since, -7 * WEEKS_BEFORE), addDays(since, -1))
    const before = sumOf(Arr.map(earlier, ({ rate }) => rate))
    if (earlier.length < 2 || (shareOf(before) ?? 1) >= 0.5) {
      return Option.none()
    }
    const holds = ({ rate }: Block) => (shareOf(rate) ?? 0) >= 0.8
    const later = blocksIn(since, one.known.today)
    return pipe(
      Arr.zip(later, Arr.drop(later, 1)),
      Arr.findFirst(([first, second]) => holds(first) && holds(second)),
      Option.map(([first, second]) => ({
        since,
        on: second.to,
        before,
        weeks: [first.rate, second.rate],
      }))
    )
  }

// The rhythm a goal found again, after the latest of its changes that tells; null: none
export const comebackOf = (one: Read): Comeback | null =>
  Option.getOrNull(Arr.findFirst(changesOf(one.goal), comebackSince(one)))
