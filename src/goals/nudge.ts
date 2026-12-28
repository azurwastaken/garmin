import { Array as Arr, Option, pipe } from 'effect'

import { addDays, daysBetween } from '../days.ts'

import { adviceOf, isHolding } from './adherence.ts'
import type { DoseAdvice, Judged } from './adherence.ts'
import { challengesOf, comebackOf, triedLately } from './challenges.ts'
import type { ChallengeSeen, Comeback } from './challenges.ts'
import { leverOf, skipAskOf } from './levers.ts'
import type { Front, Lever, SkipAsk } from './levers.ts'

// The one thing a goal's card says to do next, without I/O: a challenge under way, else why the week was
// lost, else how the last challenge ended, a rhythm found again that still holds, what to try, and the
// step of a dose.

export type Nudge =
  | { readonly kind: 'challenge'; readonly challenge: ChallengeSeen }
  | ({ readonly kind: 'ask' } & SkipAsk)
  | { readonly kind: 'comeback'; readonly comeback: Comeback }
  | { readonly kind: 'lever'; readonly lever: Lever }
  | { readonly kind: 'step'; readonly step: DoseAdvice }

// What is over is said for so many days after it
const SAID_FOR = 7

// A goal only kept going: less is asked of it, and nothing new is tried
const isPushed = ({ goal }: Judged) => goal.priority !== 'maintain'

// One step at a time: down first; up only while the method holds, and never for a goal only kept going
const stepOf = (judged: Judged): Option.Option<DoseAdvice> => {
  const { goal, method, known, verdict } = judged
  const steps = adviceOf(method, goal.ticks, known)
  return pipe(
    Arr.findFirst(steps, ({ way }) => way === 'down'),
    Option.orElse(() =>
      verdict?.kind === 'keep' && isPushed(judged) ? Arr.head(steps) : Option.none()
    )
  )
}

// What to try today, whatever else there is to say first; null too on a day the method is not judged
export const leverNow = (judged: Judged, front: Front | null): Lever | null => {
  const { today, resting } = judged.known
  return isPushed(judged) && !resting.has(today)
    ? leverOf(judged, front, triedLately(challengesOf(judged), today))
    : null
}

// The lever: the one to try now (see leverNow). Null: the goal is closed, or there is nothing to say.
// Nothing but a challenge under way on a day the method is not judged. A challenge passed over is never
// said
export const nudgeOf = (judged: Judged, lever: Lever | null): Nudge | null => {
  const { known, method, adherence, verdict } = judged
  if (verdict === null) {
    return null
  }
  const isLate = (day: string) => daysBetween(day, known.today) <= SAID_FOR
  const challenges = challengesOf(judged)
  const challenge = Option.map((one: ChallengeSeen): Nudge => ({
    kind: 'challenge',
    challenge: one,
  }))
  const active = challenge(Arr.findFirst(challenges, ({ state }) => state === 'active'))
  if (known.resting.has(known.today)) {
    return Option.getOrNull(active)
  }
  return pipe(
    active,
    Option.orElse(() =>
      Option.map(Option.fromNullOr(isPushed(judged) ? skipAskOf(judged) : null), (ask): Nudge => ({
        kind: 'ask',
        ...ask,
      }))
    ),
    Option.orElse(() =>
      challenge(
        Arr.findFirst(
          challenges,
          (one) => (one.state === 'won' || one.state === 'expired') && isLate(one.over)
        )
      )
    ),
    Option.orElse(() =>
      pipe(
        Option.fromNullOr(isHolding(adherence) ? comebackOf(judged) : null),
        // Not the rhythm of a method before this one: a week is read under the one it began with
        Option.filter(({ on }) => isLate(on) && addDays(on, -6) >= method.from),
        Option.map((comeback): Nudge => ({ kind: 'comeback', comeback }))
      )
    ),
    Option.orElse(() =>
      Option.map(Option.fromNullOr(lever), (one): Nudge => ({ kind: 'lever', lever: one }))
    ),
    Option.orElse(() => Option.map(stepOf(judged), (step): Nudge => ({ kind: 'step', step }))),
    Option.getOrNull
  )
}
