import { Array as Arr, Option, Order, Schema, String as Str, pipe } from 'effect'

import { isDay, mondayOf } from '../days.ts'
import { dayWords, longDay, ofWords, spanWords } from '../format.ts'

// The athlete's status periods, without I/O: ill, injured, travelling or on holiday from one day
// to another (or until further notice). One file each in data/status/ (the source of truth, as
// every file of data/), named by its first day and its kind, its key: the same period set twice
// is one file, rewritten. A kind has one period at a time (see overlapping).

// A real day (not 2026-02-30)
export const StatusDay = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u),
  Schema.makeFilter((day) => isDay(day) || 'a real day, YYYY-MM-DD')
)

// A Monday, a week's key (the week's page)
export const Monday = StatusDay.check(
  Schema.makeFilter((day) => (isDay(day) && mondayOf(day) === day) || 'a Monday, YYYY-MM-DD')
)

// The order of precedence: an illness outweighs an injury, which outweighs a trip
export const STATUS_KINDS = ['ill', 'injured', 'travel', 'holiday'] as const
export type StatusKind = (typeof STATUS_KINDS)[number]
export const StatusKindSchema = Schema.Literals(STATUS_KINDS)

// Each kind as the pages say it: « malade depuis lundi », a period « blessé » already noted
export const STATUS_WORDS: Record<StatusKind, string> = {
  ill: 'malade',
  injured: 'blessé',
  travel: 'en voyage',
  holiday: 'en vacances',
}

// « Malade depuis lundi 21 décembre », « Blessé depuis hier, jusqu’à demain », « En vacances du lundi
// 28 au jeudi 31 décembre », « En voyage de demain au dimanche 3 janvier 2027 »
export const periodSaid = (
  period: { readonly kind: StatusKind; readonly from: string; readonly to: string | null },
  today: string
) => {
  const kind = Str.capitalize(STATUS_WORDS[period.kind])
  // A day of one word (« demain ») or named (« lundi 28 décembre »)
  const named = Str.includes(' ')
  const from = dayWords(period.from, today)
  if (period.to === period.from) {
    return `${kind} ${named(from) ? 'le ' : ''}${from}`
  }
  const start = named(from) ? `du ${from}` : ofWords(from)
  if (period.to === null) {
    return `${kind} ${period.from > today ? `à partir ${start}` : `depuis ${from}`}`
  }
  const to = dayWords(period.to, today)
  if (named(from) && named(to)) {
    return `${kind} ${spanWords(longDay, period.from, period.to, today)}`
  }
  const end = named(to) ? `au ${to}` : `à ${to}`
  return period.from <= today && today <= period.to
    ? `${kind} depuis ${from}, jusqu’${end}`
    : `${kind} ${start} ${end}`
}

export const StatusJson = Schema.Struct({
  // Its first day
  from: StatusDay,
  // Its last day, included; none while it lasts
  to: Schema.optionalKey(StatusDay),
  kind: StatusKindSchema,
  note: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
}).check(
  Schema.makeFilter(
    (status) => status.to === undefined || status.from <= status.to || 'to: on or after from'
  )
)
export type StatusPeriod = typeof StatusJson.Type

// A period's key: its first day and its kind
export type StatusKey = Pick<StatusPeriod, 'from' | 'kind'>

// Its file, relative to data/
export const statusPath = ({ from, kind }: StatusKey) => `status/${from}.${kind}.json`

export const isActiveOn = (status: StatusPeriod, day: string) =>
  status.from <= day && (status.to === undefined || day <= status.to)

const KIND_RANK: Record<StatusKind, number> = { ill: 0, injured: 1, travel: 2, holiday: 3 }
const heaviestFirst = Order.mapInput(Order.Number, (status: StatusPeriod) => KIND_RANK[status.kind])

const heaviest = <S extends StatusPeriod>(statuses: ReadonlyArray<S>): S | null =>
  pipe(Arr.sort(statuses, heaviestFirst), Arr.head, Option.getOrNull)

// The period that weighs most on `day` (STATUS_KINDS' order), null on a day none covers
export const activeOn = (statuses: ReadonlyArray<StatusPeriod>, day: string): StatusPeriod | null =>
  heaviest(Arr.filter(statuses, (status) => isActiveOn(status, day)))

// The periods of its kind it overlaps, itself (its key) aside. Two of a kind never overlap: the
// store refuses the second rather than closing the first, since a period sets rest days and only
// the athlete knows where the first one ended
export const overlapping = (
  statuses: ReadonlyArray<StatusPeriod>,
  status: StatusPeriod
): Array<StatusPeriod> =>
  Arr.filter(
    statuses,
    (other) =>
      other.kind === status.kind &&
      other.from !== status.from &&
      (other.to === undefined || status.from <= other.to) &&
      (status.to === undefined || other.from <= status.to)
  )

// The period on file under the key of `status` (its first day and its kind), the one setting
// `status` rewrites; null when there is none
export const sameKey = (
  statuses: ReadonlyArray<StatusPeriod>,
  { from, kind }: StatusKey
): StatusPeriod | null =>
  Option.getOrNull(Arr.findFirst(statuses, (other) => other.from === from && other.kind === kind))

// A period set: as written, and the one of its key it rewrote (null: none)
export interface Rewritten {
  readonly saved: StatusPeriod
  readonly replaced: StatusPeriod | null
}

// The kinds that keep sessions off a day
export type RestingKind = 'ill' | 'injured'
export type Resting = StatusPeriod & { readonly kind: RestingKind }

const isResting = (status: StatusPeriod): status is Resting =>
  status.kind === 'ill' || status.kind === 'injured'

// The illness or the injury that covers a day (no session goes there), the heaviest
export const restingOn = (statuses: ReadonlyArray<StatusPeriod>, day: string): Resting | null =>
  heaviest(
    Arr.filter(
      statuses,
      (status): status is Resting => isResting(status) && isActiveOn(status, day)
    )
  )
