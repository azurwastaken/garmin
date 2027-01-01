import { Array as Arr, Result } from 'effect'

import { addDays } from '../days.ts'
import { longDay, namesSaid, quoted, sessionName } from '../format.ts'
import { KIND_LABEL, sessionSaid } from '../morning/decision.ts'
import type { SessionDecision } from '../morning/decision.ts'
import type { Morning } from '../morning/morning.ts'

import { lengthWords } from './words.ts'

// What the home says of a day the morning rests whole (a red light, an illness), without I/O: its
// sentences are all here, put together by what each session left can do. The morning's own (decision.ts)
// is left to those who say it as it is.

// One of today's sessions left; kept: its owner keeps it today against the advice
export interface Rested extends Pick<SessionDecision, 'kind' | 'move_to' | 'name'> {
  readonly minutes: number | null
  readonly kept: boolean
}
type Sessions = ReadonlyArray<Rested>
type Today = Pick<Morning, 'day' | 'status'>

// Before what can be done; an illness said above it says the rest already (brief.ts)
export const REST_ADVISED = 'Repos conseillé. '

const lengthOf = ({ minutes }: Rested) => (minutes === null ? '' : ` (${lengthWords(minutes)})`)

// As its row names it, and by its length too when that tells it from another of its name
const namedIn = (left: Sessions) => (session: Rested) => {
  const name = sessionName(session.name)
  const lengths = Arr.map(
    Arr.filter(left, (other) => sessionName(other.name) === name),
    lengthOf
  )
  const differ = Arr.dedupe(lengths).length > 1 && !Arr.contains(lengths, '')
  return `${quoted(name)}${differ ? lengthOf(session) : ''}`
}

// A session kept: by its kind beside another, by its name when they are of the same kind
const stillPlanned = (kept: Rested, others: Sessions, name: string) => {
  const mine = Arr.some(others, ({ kind }) => kind === kept.kind)
    ? `La séance ${name}`
    : `Ta ${Arr.isReadonlyArrayEmpty(others) ? 'séance' : sessionSaid(kept.kind)}`
  return `${mine} est toujours prévue aujourd’hui. Le repos reste conseillé.`
}

// What one put off waits for: the day the morning names, or the end of an illness that has none yet;
// null: it is skipped
const whenOf = ({ kind, move_to: to }: Rested, { day, status }: Today) => {
  if (to !== null) {
    return to === addDays(day, 1) ? 'à demain' : `au ${longDay(to)}`
  }
  const isOpen = status?.kind === 'ill' && status.to === undefined
  return isOpen && kind !== 'easy' ? 'quand tu iras mieux' : null
}

// « pour le renfo »: those without a day by their kinds, when these tell them from the others left
const whose = (full: Sessions, left: Sessions) => {
  const isOnlyOne = ({ kind }: Rested) => Arr.filter(left, (one) => one.kind === kind).length === 1
  const kinds = Arr.map(
    full,
    ({ kind }) => `pour ${kind === 'strength' ? 'le' : 'la'} ${KIND_LABEL[kind]}`
  )
  return Arr.every(full, isOnlyOne) ? ` ${namesSaid(kinds, 'ni')}` : ''
}

// « Tu peux reporter « Sortie longue » à demain et sauter « Footing ». »
const canDo = (others: Sessions, left: Sessions, today: Today) => {
  const nameOf = namedIn(left)
  const [putOff, skipped] = Arr.partition(others, (session) => {
    const when = whenOf(session, today)
    return when === null ? Result.fail(session) : Result.succeed({ name: nameOf(session), when })
  })
  // Those that wait for the same thing say it once
  const waits = Arr.map([...Map.groupBy(putOff, ({ when }) => when)], ([when, same]) => {
    const names = Arr.map(same, ({ name }) => name)
    return `${namesSaid(names)} ${when}`
  })
  const ways = [
    ...(Arr.isReadonlyArrayEmpty(waits) ? [] : [`reporter ${namesSaid(waits)}`]),
    ...(Arr.isReadonlyArrayEmpty(skipped) ? [] : [`sauter ${namesSaid(Arr.map(skipped, nameOf))}`]),
  ]
  const can = `Tu peux ${Arr.join(ways, putOff.length > 1 ? ', et ' : ' et ')}.`
  // An easy one is skipped for what it is, any other for want of a day
  const full = Arr.filter(skipped, ({ kind }) => kind !== 'easy')
  if (Arr.isReadonlyArrayEmpty(full)) {
    return can
  }
  const which = full.length < others.length ? whose(full, left) : ''
  return `${can} Aucun autre créneau ne convient cette semaine${which}.`
}

// What is said of the sessions left, in the calendar's order
export const restSaid = (left: Sessions, today: Today): ReadonlyArray<string> => {
  const [[kept], others] = Arr.partition(left, (session) =>
    session.kept ? Result.succeed(session) : Result.fail(session)
  )
  if (kept === undefined) {
    return [REST_ADVISED, canDo(others, left, today)]
  }
  const still = stillPlanned(kept, others, namedIn(left)(kept))
  return [Arr.isReadonlyArrayEmpty(others) ? still : `${still} ${canDo(others, left, today)}`]
}
