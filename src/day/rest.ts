import { Array as Arr, Result } from 'effect'

import { addDays } from '../days.ts'
import { longDay, namesSaid, quoted, sessionName } from '../format.ts'
import { sessionSaid } from '../morning/decision.ts'
import type { SessionDecision } from '../morning/decision.ts'

// What the home says of a rest the morning advises, without I/O: its sentences are all here. The
// morning's own (decision.ts) is left to those who say it as it is.

type Named = Pick<SessionDecision, 'name' | 'kind'>

// Before what can be done; an illness said above it says the rest already (brief.ts)
export const REST_ADVISED = 'Repos conseillé. '

// As its row names it
const nameOf = ({ name }: Named) => quoted(sessionName(name))

// A session kept today against the advice: by its kind beside another, by its name when they are of the
// same kind
const stillPlanned = (kept: Named, others: ReadonlyArray<Named>) => {
  const mine = Arr.some(others, ({ kind }) => kind === kept.kind)
    ? `La séance ${nameOf(kept)}`
    : `Ta ${Arr.isReadonlyArrayEmpty(others) ? 'séance' : sessionSaid(kept.kind)}`
  return `${mine} est toujours prévue aujourd’hui. Le repos reste conseillé.`
}

// « Tu peux reporter « Sortie longue » à demain et sauter « Footing ». »
const canDo = (sessions: ReadonlyArray<SessionDecision>, today: string) => {
  const [moved, skipped] = Arr.partition(sessions, (session) => {
    const to = session.move_to
    return to === null
      ? Result.fail(session)
      : Result.succeed(
          `${nameOf(session)} ${to === addDays(today, 1) ? 'à demain' : `au ${longDay(to)}`}`
        )
  })
  const ways = [
    ...(Arr.isReadonlyArrayEmpty(moved) ? [] : [`reporter ${namesSaid(moved)}`]),
    ...(Arr.isReadonlyArrayEmpty(skipped) ? [] : [`sauter ${namesSaid(Arr.map(skipped, nameOf))}`]),
  ]
  // An easy one is skipped for what it is, any other for want of a day
  const why = Arr.some(skipped, ({ kind }) => kind !== 'easy')
    ? ', aucun jour libre sûr cette semaine'
    : ''
  return `Tu peux ${namesSaid(ways)}${why}.`
}

// The sentence of today's sessions left, `kept` the one that stays against the advice; null: no answer
// yet and nothing that can move, the morning's own words say it
export const restSaid = (
  kept: Named | undefined,
  others: ReadonlyArray<SessionDecision>,
  today: string
): ReadonlyArray<string> | null => {
  if (kept !== undefined) {
    const still = stillPlanned(kept, others)
    return [Arr.isReadonlyArrayEmpty(others) ? still : `${still} ${canDo(others, today)}`]
  }
  return Arr.some(others, ({ move_to }) => move_to !== null)
    ? [REST_ADVISED, canDo(others, today)]
    : null
}
