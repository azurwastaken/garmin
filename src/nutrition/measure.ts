import { Array as Arr, Equal, Option, Order, Record as Rec, Result, Schema, Struct } from 'effect'

import type { Changed } from '../json-files.ts'
import { StatusDay } from '../morning/status.ts'
import { round } from '../numbers.ts'

// The body's measurements, without I/O: one sheet a day, in centimetres, each part taken or not. A part
// is followed by itself, compared with the last time it was taken, whatever day that was.

// One bound for every part: no adult's is past it (21.6 to 146.9 in ANSUR II), ten times one is, or a
// tenth of it: a comma lost
export const CM = { min: 15, max: 210 }
const Centimetres = Schema.Finite.check(Schema.isBetween({ minimum: CM.min, maximum: CM.max }))

// In the order they are asked and read
const Sheet = Schema.Struct({
  waist: Centimetres,
  chest: Centimetres,
  shoulders: Centimetres,
  left_arm: Centimetres,
  right_arm: Centimetres,
  left_thigh: Centimetres,
  right_thigh: Centimetres,
  hips: Centimetres,
})
export const PARTS = Struct.keys(Sheet.fields)
export type Part = (typeof PARTS)[number]

const Values = Sheet.mapFields(Struct.map(Schema.optionalKey))

// A sheet's values, in the order of the parts
export const valuesOf = (
  values: typeof Values.Type
): ReadonlyArray<{ readonly part: Part; readonly cm: number }> =>
  Arr.flatMap(PARTS, (part) => {
    const cm = values[part]
    return cm === undefined ? [] : [{ part, cm }]
  })

export const EntryJson = Schema.Struct({ day: StatusDay, ...Values.fields }).check(
  Schema.makeFilter((entry) => valuesOf(entry).length > 0 || 'one measurement at least')
)
export type Entry = typeof EntryJson.Type
type Entries = ReadonlyArray<Entry>

// What changes of a day's sheet: a part left out stays as it is, null takes it away
export const ChangeJson = Sheet.mapFields(Struct.map(Schema.NullOr)).mapFields(
  Struct.map(Schema.optionalKey)
)
export type Change = typeof ChangeJson.Type

const latestFirst = Order.mapInput(Order.flip(Order.String), (entry: Entry) => entry.day)

const entryOn = (entries: Entries, day: string) =>
  Option.getOrNull(Arr.findFirst(entries, (entry) => entry.day === day))

const without = (entries: Entries, day: string) => Arr.filter(entries, (entry) => entry.day !== day)

// A change laid over its day's sheet, to 0.1 cm; null: nothing is left of that day
export const withMeasures = (
  current: Entries | null,
  { day, change, today }: { readonly day: string; readonly change: Change; readonly today: string }
): Result.Result<Changed<Entries, Entry | null>, string> => {
  if (day > today) {
    return Result.fail('Un jour à venir ne se note pas encore.')
  }
  const entries = current ?? []
  const laid = { ...entryOn(entries, day), ...change }
  const values = Arr.flatMap(PARTS, (part) => {
    const cm = round(laid[part], 1)
    return cm === null ? [] : [[part, cm] as const]
  })
  const entry = values.length === 0 ? null : { day, ...Rec.fromEntries(values) }
  const others = without(entries, day)
  return Result.succeed({ next: entry === null ? others : [...others, entry], answer: entry })
}

export type Erased =
  | { readonly kind: 'erased' }
  | { readonly kind: 'changed'; readonly entry: Entry }

// The sheet that was shown, taken away. Gone already, it is done; changed since, it stays, and is given
// back as it is
export const withoutMeasures = (current: Entries | null, was: Entry): Changed<Entries, Erased> => {
  const entries = current ?? []
  const entry = entryOn(entries, was.day)
  return entry === null || Equal.equals(entry, was)
    ? { next: without(entries, was.day), answer: { kind: 'erased' } }
    : { next: entries, answer: { kind: 'changed', entry } }
}

interface Taken {
  readonly day: string
  readonly cm: number
}

export interface MeasurementsView {
  readonly today: string
  // The latest first
  readonly days: Entries
  // Those taken at least once, in the order of the parts
  readonly parts: ReadonlyArray<{
    readonly part: Part
    readonly latest: Taken
    // The time before it was taken, and the change since; null: never
    readonly before: (Taken & { readonly change_cm: number }) | null
  }>
}

export const measurementsView = (current: Entries | null, today: string): MeasurementsView => {
  const days = Arr.sort(current ?? [], latestFirst)
  return {
    today,
    days,
    parts: Arr.flatMap(PARTS, (part) => {
      const [latest, before] = Arr.flatMap(days, ({ day, ...values }): ReadonlyArray<Taken> => {
        const cm = values[part]
        return cm === undefined ? [] : [{ day, cm }]
      })
      if (latest === undefined) {
        return []
      }
      return [
        {
          part,
          latest,
          before:
            before === undefined
              ? null
              : { ...before, change_cm: round(latest.cm - before.cm, 1) ?? 0 },
        },
      ]
    }),
  }
}
