import { Array as Arr, Option, Order, Result, pipe } from 'effect'

import type { Instant } from '../caffeine/intake.ts'
import { addDays, daysBetween } from '../days.ts'
import type { Changed } from '../json-files.ts'

import {
  atHome,
  daysIn,
  daysOf,
  dueOf,
  followedIn,
  isDone,
  isNight,
  shareOf,
  sumOf,
  valueOn,
  weekOver,
} from './adherence.ts'
import type { ActionDay, DayState, Known, Rate, Read, Span } from './adherence.ts'
import {
  changedGoal,
  editedGoal,
  formOn,
  formsOf,
  methodOn,
  methodsOf,
  openOf,
  spansOf,
  withAction,
  withChallenge,
} from './goal.ts'
import type { Challenge, Form, Goal, GoalList } from './goal.ts'
import type { Lever } from './levers.ts'

// Seven days of trying something on an action, and what a change brought back, without I/O. A challenge
// is on file as it was accepted: what is tried, and from when. How it goes is worked out from the days
// at each read, so that a day put right later counts.

const CHALLENGE_DAYS = 7

// Under way; or over, on the day it was decided: won as soon as it has all it asked, else expired after
// its last day
type Standing =
  | { readonly state: 'active' }
  | { readonly state: 'expired' | 'won'; readonly over: string }

// whole: only the times done to their whole length count; open: its days that can still be done, today
// until it is, or its night is read; before: the seven days before it, null when too few of them say
// something, or when they were counted another way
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

// Its days, read for what is tried. One not done, or not to its whole length when a target was brought
// down, is still open today, excused in bed, or away unless the trip is what it is about, else a miss
const daysTried = (
  { lever }: Challenge,
  whole: boolean,
  { today, resting, away }: Known,
  days: ReadonlyArray<ActionDay>
): ReadonlyArray<ActionDay> => {
  const undone = ({ day, state }: ActionDay): DayState => {
    if (day >= today) {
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
  return today > until ? { state: 'expired', over: until, rate } : { state: 'active', rate }
}

// A challenge as its days say it goes, read under the form it was begun with; none: too few of its days
// can be known, or that form, or its method, gave way to another before it was decided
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
      // A night is over on the day it ends, once it is read
      const isOver = isNight(form.action) && valueOn(form.action, known, known.today) !== null
      const asOf = isOver ? { ...known, today: addDays(known.today, 1) } : known
      const days = daysTried(challenge, whole, asOf, daysOf(forms, goal.ticks, asOf, within))
      const standing = standingOf({ days, perWeek: form.action.per_week }, until, known.today)
      if (standing.rate.due === 0 || (isCut && standing.state !== 'won')) {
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
    (one) => one.state === 'active' || daysBetween(one.over, today) <= LEFT_ALONE_DAYS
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

// An action's forms, each after the first counted from its next day: the day of a change is a day as the
// others, under what was asked that morning
const fromNextDay = (form: Form, index: number): Form =>
  index === 0 ? form : { ...form, action: { ...form.action, from: addDays(form.action.from, 1) } }

// A goal's days, its actions together, read under what was followed on the first of them, its method and
// the times a week of each action: a change taken later counts by the days after it alone. Nothing due:
// too few of these days, at home and well, are known
const rateIn =
  ({ goal, known }: Read) =>
  (span: Span): Rate =>
    pipe(
      Arr.findFirst(daysIn(span), (day) =>
        Option.map(methodOn(goal, day), (method) => ({ day, method }))
      ),
      Option.toArray,
      Arr.flatMap(({ day, method }) =>
        Arr.flatMap(method.actions, (action) => {
          const forms = formsOf(method, action)
          const days = daysOf(Arr.map(forms, fromNextDay), goal.ticks, known, span)
          return Arr.map(Option.toArray(formOn(forms, day)), (form) =>
            weekOver([form])(Arr.map(days, atHome(known)))
          )
        })
      ),
      Arr.filter(({ judged }) => judged),
      Arr.map(({ rate }) => rate),
      sumOf
    )

// Its rows of seven days, the last one the days left
const rowsIn = (span: Span): ReadonlyArray<Span> =>
  Arr.map(Arr.chunksOf(daysIn(span), 7), (days) => ({
    from: Arr.headNonEmpty(days),
    to: Arr.lastNonEmpty(days),
  }))

// A goal over some days, method after method, seven days after seven from the first of each: no week
// makes up for another
export const rateWithin = (one: Read, span: Span): Rate =>
  sumOf(
    Arr.flatMap(followedIn(one.goal, span), (followed) =>
      Arr.map(rowsIn(followed.span), rateIn(one))
    )
  )

const HELD = 0.8
const FEWEST_DAYS = 4

// Seven days of a goal. held: at 80 % of what they asked; null, passed over: they say too little, or are
// short of it with a method begun in them
export interface GoalWeek {
  readonly to: string
  readonly rate: Rate
  readonly held: boolean | null
}

// Read up to the last day a method was followed in it, the goal closed after that; closed all along, it
// is lost
const weekIn =
  (one: Read) =>
  ({ from, to }: Span): GoalWeek =>
    Option.match(
      Arr.findLast(daysIn({ from, to }), (day) => Option.isSome(methodOn(one.goal, day))),
      {
        onNone: () => ({ to, rate: sumOf([]), held: false }),
        onSome: (last) => {
          const rate = rateIn(one)({ from, to: last })
          const share = daysBetween(from, last) + 1 < FEWEST_DAYS ? null : shareOf(rate)
          const isCut = Arr.some(
            methodsOf(one.goal),
            (method) => from < method.from && method.from <= last
          )
          return {
            to,
            rate,
            held: share === null || (isCut && share < HELD) ? null : share >= HELD,
          }
        },
      }
    )

// Its whole weeks among some days, from the first of them
export const weeksIn = (one: Read, span: Span): ReadonlyArray<GoalWeek> =>
  pipe(
    rowsIn(span),
    Arr.filter(({ from, to }) => daysBetween(from, to) === 6),
    Arr.map(weekIn(one))
  )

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

// The weeks before a change, when a rhythm was lost over them: under half, over two at least of the four,
// those passed over left out
const lostBefore =
  (one: Read) =>
  (since: string): Option.Option<Rate> => {
    const span = { from: addDays(since, -7 * WEEKS_BEFORE), to: addDays(since, -1) }
    const told = Arr.map(
      Arr.filter(weeksIn(one, span), ({ held, rate }) => held !== null && rate.due > 0),
      ({ rate }) => rate
    )
    const before = sumOf(told)
    return told.length >= 2 && (shareOf(before) ?? 1) < 0.5 ? Option.some(before) : Option.none()
  }

// The days of the changes that came after a rhythm was lost, the latest first
export const lostRhythms = (one: Read): ReadonlyArray<string> =>
  Arr.filter(changesOf(one.goal), (since) => Option.isSome(lostBefore(one)(since)))

// Then two weeks in a row at 80 %
const comebackSince =
  (one: Read) =>
  (since: string): Option.Option<Comeback> =>
    Option.flatMap(lostBefore(one)(since), (before) => {
      const weeks = weeksIn(one, { from: since, to: one.known.today })
      const told = Arr.filter(weeks, ({ held }) => held !== null)
      return pipe(
        Arr.zip(told, Arr.drop(told, 1)),
        Arr.findFirst(([first, second]) => first.held === true && second.held === true),
        Option.map(([first, second]) => ({
          since,
          on: second.to,
          before,
          weeks: [first.rate, second.rate],
        }))
      )
    })

// The rhythm a goal found again, after the latest of its changes that tells; null: none
export const comebackOf = (one: Read): Comeback | null =>
  Option.getOrNull(Arr.findFirst(changesOf(one.goal), comebackSince(one)))
