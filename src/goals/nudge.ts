import { Array as Arr, Option, pipe } from 'effect'

import { daysBetween } from '../days.ts'

import { adviceOf } from './adherence.ts'
import type { DoseAdvice, Judged } from './adherence.ts'
import { challengesOf, comebackOf, triedLately } from './challenges.ts'
import type { ChallengeSeen, Comeback } from './challenges.ts'
import { leverOf, skipAskOf } from './levers.ts'
import type { Front, Lever, SkipAsk } from './levers.ts'

// The one thing a goal's card says to do next, without I/O: a challenge under way, else why the week was
// lost, else how the last challenge ended, a rhythm found again, what to try, and the step of a dose.

export type Nudge =
  | { readonly kind: 'challenge'; readonly challenge: ChallengeSeen }
  | ({ readonly kind: 'ask' } & SkipAsk)
  | { readonly kind: 'comeback'; readonly comeback: Comeback }
  | { readonly kind: 'lever'; readonly lever: Lever }
  | { readonly kind: 'step'; readonly step: DoseAdvice }

// What is over is said for so many days after it
const SAID_FOR = 7

// One step at a time: down first; up only while the method holds, and never for a goal only kept going
const stepOf = ({ goal, method, known, verdict }: Judged): Option.Option<DoseAdvice> => {
  const steps = adviceOf(method, goal.ticks, known)
  return pipe(
    Arr.findFirst(steps, ({ way }) => way === 'down'),
    Option.orElse(() =>
      verdict?.kind === 'keep' && goal.priority !== 'maintain' ? Arr.head(steps) : Option.none()
    )
  )
}

// Null: the goal is closed, or there is nothing to say. Nothing but a challenge under way on a day the
// method is not judged; a goal only kept going is asked nothing, and nothing new is tried on it. A
// challenge passed over is never said
export const nudgeOf = (judged: Judged, front: Front | null): Nudge | null => {
  const { goal, known, verdict } = judged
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
  const isPushed = goal.priority !== 'maintain'
  return pipe(
    active,
    Option.orElse(() =>
      Option.map(Option.fromNullOr(isPushed ? skipAskOf(judged) : null), (ask): Nudge => ({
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
        Option.fromNullOr(comebackOf(judged)),
        Option.filter(({ on }) => isLate(on)),
        Option.map((comeback): Nudge => ({ kind: 'comeback', comeback }))
      )
    ),
    Option.orElse(() =>
      Option.map(
        Option.fromNullOr(
          isPushed ? leverOf(judged, front, triedLately(challenges, known.today)) : null
        ),
        (lever): Nudge => ({ kind: 'lever', lever })
      )
    ),
    Option.orElse(() => Option.map(stepOf(judged), (step): Nudge => ({ kind: 'step', step }))),
    Option.getOrNull
  )
}
