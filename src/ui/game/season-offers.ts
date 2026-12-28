import { Array as Arr, Order } from 'effect'

import type { Instant } from '../../caffeine/intake.ts'
import { dayMonthYear } from '../../format.ts'
import { isOpenAt } from '../../game/season.ts'
import type { BossChoice, BossRef, Choices, GoalChoice } from '../../game/season.ts'
import type { Span } from '../../goals/adherence.ts'

// What a season's form offers for the dates typed: what is open on its first day, and what is kept of it,
// already in the season or chosen since, whatever became of it

// A box of a list, with its line under the name
export interface Offer<Ref> {
  readonly ref: Ref
  readonly name: string
  readonly day: string | null
  readonly line: string | null
}

// Those kept that are no longer there, so that one may take them out
const goneOf = <Ref>(
  kept: ReadonlyArray<Ref>,
  known: ReadonlyArray<{ readonly ref: Ref }>
): ReadonlyArray<Offer<Ref>> =>
  Arr.map(
    Arr.difference(
      kept,
      Arr.map(known, ({ ref }) => ref)
    ),
    (ref) => ({ ref, name: 'Référence indisponible', day: null, line: 'À remplacer' })
  )

export const offeredGoals = (
  goals: ReadonlyArray<GoalChoice>,
  from: string,
  kept: ReadonlyArray<Instant>
): ReadonlyArray<Offer<Instant>> => [
  ...Arr.map(
    Arr.filter(goals, (goal) => isOpenAt(from)(goal) || Arr.contains(kept, goal.ref)),
    ({ ref, name }) => ({ ref, name, day: null, line: null })
  ),
  ...goneOf(kept, goals),
]

const bossOffer = ({ ref, name, day }: BossChoice): Offer<BossRef> => {
  const kind = ref.kind === 'race' ? 'Course' : 'Jalon'
  return { ref, name, day, line: day === null ? kind : `${kind} · ${dayMonthYear(day)}` }
}

// By date, those without one after, those that are gone last; nothing of a part that is off
export const offeredBosses = (
  { races, milestones }: Choices,
  { from, to }: Span,
  kept: ReadonlyArray<BossRef>
): ReadonlyArray<Offer<BossRef>> => {
  const known = [...(races ?? []), ...(milestones ?? [])]
  // Without a first day, none is within
  const isWithin = ({ day }: BossChoice) => from !== '' && day !== null && from <= day && day <= to
  const shown = Arr.filter(
    known,
    (choice) => (isWithin(choice) && isOpenAt(from)(choice)) || Arr.contains(kept, choice.ref)
  )
  return [
    ...Arr.map(
      Arr.sortWith(shown, ({ day }) => day ?? '9999-12-31', Order.String),
      bossOffer
    ),
    ...Arr.filter(
      goneOf(kept, known),
      ({ ref }) => (ref.kind === 'race' ? races : milestones) !== null
    ),
  ]
}
