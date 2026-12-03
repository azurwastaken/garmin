import { Schema } from 'effect'

// The athlete's status periods, without I/O: ill, injured, travelling or on holiday from one day
// to another (or until further notice). One file each in data/status/ (the source of truth, as
// every file of data/), named by its first day and its kind, its key: the same period set twice
// is one file, rewritten.

// Its own pattern: this module must not load the API's
const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))

// The order of precedence: an illness outweighs an injury, which outweighs a trip
export const STATUS_KINDS = ['ill', 'injured', 'travel', 'holiday'] as const
export type StatusKind = (typeof STATUS_KINDS)[number]

export const StatusJson = Schema.Struct({
  // Its first day
  from: Day,
  // Its last day, included; none while it lasts
  to: Schema.optionalKey(Day),
  kind: Schema.Literals(STATUS_KINDS),
  note: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
}).check(
  Schema.makeFilter(
    (status) => status.to === undefined || status.from <= status.to || 'to: on or after from'
  )
)
export type StatusPeriod = typeof StatusJson.Type

export const decodeStatus = Schema.decodeUnknownOption(Schema.fromJsonString(StatusJson))

// Its file, relative to data/
export const statusPath = ({ from, kind }: Pick<StatusPeriod, 'from' | 'kind'>) =>
  `status/${from}.${kind}.json`

export const isActiveOn = (status: StatusPeriod, day: string) =>
  status.from <= day && (status.to === undefined || day <= status.to)

// The period that weighs most on `day` (STATUS_KINDS' order), null on a day none covers
export const activeOn = (statuses: ReadonlyArray<StatusPeriod>, day: string): StatusPeriod | null =>
  statuses
    .filter((status) => isActiveOn(status, day))
    .toSorted((a, b) => STATUS_KINDS.indexOf(a.kind) - STATUS_KINDS.indexOf(b.kind))[0] ?? null

// The kinds that keep sessions off a day
export type RestingKind = 'ill' | 'injured'
type Resting = StatusPeriod & { readonly kind: RestingKind }

// The illness or the injury that covers a day (no session goes there), the heaviest
export const restingOn = (statuses: ReadonlyArray<StatusPeriod>, day: string): Resting | null =>
  statuses
    .filter(
      (status): status is Resting =>
        (status.kind === 'ill' || status.kind === 'injured') && isActiveOn(status, day)
    )
    .toSorted((a, b) => STATUS_KINDS.indexOf(a.kind) - STATUS_KINDS.indexOf(b.kind))[0] ?? null
