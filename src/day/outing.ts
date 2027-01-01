import { Array as Arr, Option, pipe } from 'effect'

import type { StatusPeriod } from '../morning/status.ts'
import { isRun } from '../nutrition/day-type.ts'
import type { WeatherLine } from '../weather/line.ts'

import type { DayRace, Moment, Part } from './day.ts'
import type { SessionToDo } from './moments.ts'

// The run or the walk still to do outside today, near where the user lives: what the weather is
// told for. Without I/O.

export interface Outing {
  readonly kind: 'run' | 'walk'
  // Null until views.ts has asked for it, then when it is off or nothing was read
  readonly weather: WeatherLine | null
}

export interface OutingInput {
  readonly part: Part
  readonly status: StatusPeriod | null
  readonly race: DayRace | null
  readonly sessions: ReadonlyArray<SessionToDo>
  // The day's moments without an hour, a session's state among them
  readonly anytime: ReadonlyArray<Moment>
}

// Garmin plans every run as `running`: one on a treadmill says it in its name alone
const INDOORS = /treadmill|indoor|virtual|tapis|en salle|int[eé]rieur/iu
const WALK = /walk|hiking/u

const kindOf = ({ name, sport }: SessionToDo): Outing['kind'] | null => {
  if (sport === null || INDOORS.test(`${sport} ${name}`)) {
    return null
  }
  if (isRun(sport)) {
    return 'run'
  }
  return WALK.test(sport) ? 'walk' : null
}

// Away, or on a race's day, the outing is not where the weather is asked for; at night nobody goes
export const outingOf = ({ part, status, race, sessions, anytime }: OutingInput): Outing | null => {
  const elsewhere = status?.kind === 'travel' || status?.kind === 'holiday' || race?.days === 0
  if (part === 'night' || elsewhere) {
    return null
  }
  const missed = (session: SessionToDo) =>
    Arr.some(anytime, ({ id, state }) => id === `session:${session.id}` && state === 'missed')
  return pipe(
    sessions,
    Arr.filter((session) => !session.rest && !missed(session)),
    Arr.map(kindOf),
    Arr.findFirst((kind) => kind !== null),
    Option.map((kind) => ({ kind, weather: null })),
    Option.getOrNull
  )
}
