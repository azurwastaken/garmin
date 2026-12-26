// Number helpers shared by the ingest, the MCP tools and the pages' queries
import { Array as Arr, Number as Num, Option, Order, pipe, String as Str } from 'effect'

export const round = (value: number | null | undefined, digits = 0) =>
  value === null || value === undefined ? null : Number(value.toFixed(digits))

export const mean = (values: ReadonlyArray<number>) =>
  Option.getOrNull(Num.divide(Num.sumAll(values), values.length))

// The middle value, the mean of the two middle ones for an even count
export const median = (values: ReadonlyArray<number>) => {
  const sorted = Arr.sort(values, Order.Number)
  const half = Math.floor(sorted.length / 2)
  if (sorted.length === 0) {
    return null
  }
  return sorted.length % 2 === 1
    ? (sorted[half] ?? null)
    : ((sorted[half - 1] ?? 0) + (sorted[half] ?? 0)) / 2
}

// The population standard deviation, of 2 values or more
export const spread = (values: ReadonlyArray<number>) => {
  const average = mean(values)
  if (average === null || values.length < 2) {
    return null
  }
  return Math.sqrt(
    Arr.reduce(values, 0, (sum, value) => sum + (value - average) ** 2) / values.length
  )
}

// The values that are there
export const present = <A>(values: ReadonlyArray<A | null>) =>
  Arr.filter(values, (value): value is A => value !== null)

// What was typed, a comma or a point for the decimals (« 14,1 »), a space (plain, thin or no-break)
// between a digit and three more for the thousands (« 250 000 »); null when it is no number
export const typedNumber = (text: string): number | null => {
  const trimmed = pipe(
    text,
    Str.trim,
    Str.replaceAll(/(?<=\d)[ \u00A0\u2009\u202F](?=\d{3}(?!\d))/gu, ''),
    Str.replace(',', '.')
  )
  const parsed = Number(trimmed)
  return trimmed === '' || !Number.isFinite(parsed) ? null : parsed
}

// An amount typed: never under zero
export const typedAmount = (text: string): number | null => {
  const typed = typedNumber(text)
  return typed === null ? null : Math.max(0, typed)
}

// A number as a French field shows it: 2,7
export const fieldNumber = (value: number | null) =>
  value === null ? '' : Str.replace('.', ',')(String(value))

// 1:02:05 or 42:05, from seconds
export const clock = (seconds: number) => {
  const whole = Math.round(seconds)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = Str.padStart(String(whole % 60), 2, '0')
  return h > 0 ? `${h}:${Str.padStart(String(m), 2, '0')}:${s}` : `${m}:${s}`
}
