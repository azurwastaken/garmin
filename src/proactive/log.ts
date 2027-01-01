import { Array as Arr, Option, Schema, pipe } from 'effect'

import { InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'

import type { CoachEvent, Reason } from './events.ts'
import { isQuiet } from './prefs.ts'
import type { CoachPrefs } from './prefs.ts'

// What the coach said (data/proactive-log.json), and what it may still say today, without I/O: when, why,
// how it went and how it was closed, never a word of it.

// sending: claimed, and not known to have left; accepted by the server it was given to, which is not read
const WentJson = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(['accepted', 'app', 'sending']) }),
  // The answer's status; null: no answer
  Schema.Struct({ kind: Schema.Literal('failed'), status: Schema.NullOr(Schema.Finite) }),
])
export type Went = typeof WentJson.Type

export const ReasonJson = Schema.Literals(['evening', 'morning', 'priority'])

const EntryJson = Schema.Struct({
  at: InstantSchema,
  reason: ReasonJson,
  // The morning's: the calendar's id of its session; none in an entry older than this key
  session: Schema.optionalKey(Schema.Int),
  went: WentJson,
  // kept: its session stays today, the move its draft proposed declined
  closed: Schema.Union([Schema.Boolean, Schema.Literal('kept')]),
})
type Entry = typeof EntryJson.Type
export const CoachLogJson = Schema.Array(EntryJson)
export type CoachLog = typeof CoachLogJson.Type

// How long an entry is kept: a failure can still be read in the settings
const KEPT_DAYS = 7
const DAY_MS = 86_400_000

const wallOf = ({ at }: Entry) => parisWall(Date.parse(at))

export interface Speaking {
  readonly prefs: CoachPrefs
  readonly log: CoachLog
  readonly at: number
}

// Whether the coach may say anything now, whatever it said today
export const speaks = (prefs: CoachPrefs, at: number) =>
  prefs.mode !== 'off' && prefs.max_per_day > 0 && !isQuiet(prefs, parisWall(at).clock)

const saidToday = ({ log, at }: Pick<Speaking, 'at' | 'log'>) =>
  Arr.filter(log, (entry) => wallOf(entry).day === parisWall(at).day)

// The goal's message said from then on is fresh enough for the evening's, from 20:00, to add nothing
const FRESH = '19:00'

// The one to say now: one at a time, none past the day's ceiling, none twice a day for a reason
export const dueOf = (
  events: ReadonlyArray<CoachEvent>,
  now: Speaking
): Option.Option<CoachEvent> => {
  const said = saidToday(now)
  const entryOf = (reason: Reason) => Arr.findFirst(said, (entry) => entry.reason === reason)
  // The goal's message, still fresh, already names the only action left
  const isRepeat = (event: CoachEvent) =>
    event.reason === 'evening' &&
    event.actions.length === 1 &&
    Arr.some(events, ({ reason }) => reason === 'priority') &&
    Option.exists(entryOf('priority'), (entry) => wallOf(entry).clock >= FRESH)
  return speaks(now.prefs, now.at) && said.length < now.prefs.max_per_day
    ? Arr.findFirst(events, (event) => Option.isNone(entryOf(event.reason)) && !isRepeat(event))
    : Option.none()
}

// The morning's message stays with the session it was said of, never the next one's
const isOf = ({ reason, session }: Entry, event: CoachEvent) =>
  reason === event.reason && (event.reason !== 'morning' || session === event.session.id)

// Those said today that still hold and were not closed: the app's queue
export const queueOf = (
  events: ReadonlyArray<CoachEvent>,
  now: Speaking
): ReadonlyArray<CoachEvent> =>
  speaks(now.prefs, now.at)
    ? Arr.filter(events, (event) =>
        Arr.some(saidToday(now), (entry) => entry.closed === false && isOf(entry, event))
      )
    : []

// The session its owner keeps today, by the calendar's id, whatever the coach was set to since; null: none
export const keptOf = (now: Pick<Speaking, 'at' | 'log'>): number | null =>
  pipe(
    saidToday(now),
    Arr.findFirst((entry) => entry.closed === 'kept'),
    Option.flatMapNullishOr(({ session }) => session),
    Option.getOrNull
  )

// Written before it leaves, the entries too old taken away
export const claimed = (
  log: CoachLog,
  event: CoachEvent,
  { at: now, went }: Pick<Entry, 'at' | 'went'>
): CoachLog => [
  ...Arr.filter(log, ({ at }) => Date.parse(now) - Date.parse(at) < KEPT_DAYS * DAY_MS),
  {
    at: now,
    reason: event.reason,
    ...(event.reason === 'morning' ? { session: event.session.id } : {}),
    went,
    closed: false,
  },
]

export const settled = (log: CoachLog, { at, went }: Pick<Entry, 'at' | 'went'>): CoachLog =>
  Arr.map(log, (entry) => (entry.at === at ? { ...entry, went } : entry))

// keeps: the session that stays today, its draft declined. The answer is of that one alone: a window left
// open may hold the draft of another
export const ClosingJson = Schema.Struct({
  reason: ReasonJson,
  keeps: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
})
export type Closing = typeof ClosingJson.Type

export const closed = (log: CoachLog, { keeps, reason }: Closing): CoachLog =>
  Arr.map(log, (entry) =>
    entry.reason === reason && (keeps === undefined || keeps === entry.session)
      ? { ...entry, closed: keeps === undefined ? true : 'kept' }
      : entry
  )

// A message that did not get through; status: the answer's, null without one
export interface Failure {
  readonly at: Instant
  readonly status: number | null
}

// The last message's, when it is one
export const lastFailure = (log: CoachLog): Failure | null => {
  const last = Option.getOrNull(Arr.last(log))
  return last?.went.kind === 'failed' ? { at: last.at, status: last.went.status } : null
}
