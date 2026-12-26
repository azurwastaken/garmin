import { Array as Arr, Option, Order, RegExp as Regex, String as Str } from 'effect'

import { addDays, daysBetween, isDay, parisInstant } from '../days.ts'
import { clocksIn, pad } from '../memory/clocks.ts'
import type { Clock } from '../memory/clocks.ts'
import { foldedOf, writtenOf } from '../memory/done.ts'
import { dueIn } from '../memory/due.ts'
import { agoIn, lastDayN, MONTH, monthNumber, weekdayOf, WEEKDAYS } from '../memory/named.ts'
import type { StatusKind } from '../morning/status.ts'

// When something said to « Dis-moi » was, or will be: the day and the clock read out of the words
// Claude quoted, without I/O. What was eaten, drunk or felt is behind; a trip runs or is to come.

export interface Now {
  readonly at: number
  readonly day: string
  readonly clock: string
}

export const foldedWords = (text: string) => foldedOf(writtenOf(text))

// --- What is behind

// A date said without its year, its month in words or in figures: « 3 février », « 3/02 »
const DATE = new RegExp(
  `(?<![0-9])([0-9]{1,2})(?:er)?(?:\\s+${MONTH}|\\/([0-9]{1,2}))(?![a-z0-9])`,
  'u'
)
// A day of the month alone, after « le » or « du » (« depuis le 20 »), or all that was quoted
const NTH = /^\s*([0-9]{1,2})(?:er)?\s*$|(?<![a-z])(?:le|du|au)\s+([0-9]{1,2})(?:er)?(?![a-z0-9/])/u
const TODAY =
  /(?<![a-z])(?:ce (?:matin|midi|soir)|cet(?:te)? (?:apres[- ]midi|nuit)|aujourd'hui|ajd)(?![a-z])/u

// A date said without its year: this year's, else last year's when it is still to come; a day of
// the month alone, its latest on or before today
const pastDate = (text: string, today: string): string | null => {
  const found = DATE.exec(text)
  if (found === null) {
    const nth = NTH.exec(text)
    if (nth === null) {
      return null
    }
    const n = Number(nth[1] ?? nth[2])
    return `${Str.slice(today, 0, 8)}${pad(n)}` === today
      ? today
      : Option.getOrNull(lastDayN(today, n))
  }
  const month = found[3] === undefined ? monthNumber(found[2]) : Number(found[3])
  const of = (year: number) => `${year}-${pad(month)}-${pad(Number(found[1]))}`
  const year = Number(Str.slice(today, 0, 4))
  const day = of(year) <= today ? of(year) : of(year - 1)
  return isDay(day) ? day : null
}

// The day said, on or before today: hier, a weekday (its latest), a date, « il y a 3 jours »; none
// is read, null
const pastDayIn = (text: string, now: Now): string | null => {
  if (/(?<![a-z])avant[- ]hier(?![a-z])/u.test(text)) {
    return addDays(now.day, -2)
  }
  if (/(?<![a-z])hier(?![a-z])/u.test(text)) {
    return addDays(now.day, -1)
  }
  const weekday = Arr.findFirstIndex(WEEKDAYS, (name) =>
    new RegExp(`(?<![a-z])${name}(?![a-z])`, 'u').test(text)
  )
  if (Option.isSome(weekday)) {
    return addDays(now.day, -((weekdayOf(now.day) - weekday.value + 7) % 7))
  }
  return agoIn(text, now.at)?.day ?? pastDate(text, now.day) ?? (TODAY.test(text) ? now.day : null)
}

// The clock said: a figure over a word of the day (« ce matin à 8h » is 08:00), the first of each
const figuresFirst = Order.combine(
  Order.mapInput(Order.Boolean, (clock: Clock) => clock.word),
  Order.mapInput(Order.Number, (clock: Clock) => clock.start)
)
const clockIn = (text: string) =>
  Option.getOrNull(Arr.head(Arr.sort(clocksIn(text, []), figuresFirst)))

// When something was had: none said is now, « il y a 2h » counts from now. `word`: its clock is
// only a word of the day (« ce matin »)
export const hadAt = (
  when: string | null,
  now: Now
): { readonly day: string; readonly clock: string | null; readonly word: boolean } => {
  const text = foldedWords(when ?? '')
  const ago = agoIn(text, now.at)
  if (ago?.clock !== undefined) {
    return { day: ago.day, clock: ago.clock, word: false }
  }
  const clock = clockIn(text)
  return {
    day: pastDayIn(text, now) ?? now.day,
    clock: clock?.clock ?? null,
    word: clock?.word ?? false,
  }
}

// When a drink was had: a word of the day said of today whose clock is still ahead is now too
// (« un café ce matin » at 08:30); a meal keeps it, to tell which meal it was
export const drankAt = (when: string | null, now: Now) => {
  const { day, clock, word } = hadAt(when, now)
  const ahead = clock !== null && word && day === now.day && clock > now.clock
  return { day, clock: ahead ? null : clock }
}

// The day a pain began, null when the words name none: « depuis la semaine dernière » is no day
export const beganOn = (since: string, now: Now) => pastDayIn(foldedWords(since), now)

// --- A period, behind or ahead

// What says it is behind, that it is ahead, that it lasts until then; and what tells it as over
const GONE = "depuis|hier|avant[- ]hier|ce matin|aujourd'hui|ajd"
const AHEAD = 'demain|prochaine?|dans|a partir d[eu]'
const UNTIL = "jusqu'(?:a|au|en)?"
const OVER = /(?<![a-z])(?:etais|etait|etions|(?:ai|as|a|avons) ete)(?![a-z])/u

// The words quoted, folded, and the clause of the message they stand in
interface Quote {
  readonly text: string
  readonly clause: string
}
const quoteOf = (when: string, message: string): Quote => {
  const text = foldedWords(when)
  const clauses = Str.split(/[,;.!?]|(?<![a-z])(?:et|puis|mais)(?![a-z])/u)(foldedWords(message))
  return {
    text,
    clause: Option.getOrElse(Arr.findFirst(clauses, Str.includes(text)), () => ''),
  }
}
// Whether the words quoted say it, or those right before them: Claude quotes « depuis le 20 » as
// « le 20 » as well
const says = (side: string, { text, clause }: Quote) =>
  new RegExp(`(?<![a-z])(?:${side})(?![a-z])`, 'u').test(text) ||
  new RegExp(`(?<![a-z])(?:${side})\\s*(?:le\\s+)?${Regex.escape(text)}(?![a-z0-9])`, 'u').test(
    clause
  )

// The day ahead some words say, as the memory reads it; a figure that opens them is a day, as after
// « le » (« 3 », « 3/01 »)
const aheadIn = (text: string, at: number) =>
  dueIn(Str.replace(/^\s*(?:(?:du|au)\s+)?(?=\d)/u, 'le ')(text), at)?.day

// A period's last day, from its first: one gone by since (« du 20 au 24 », said on the 26th), else
// the first to come, from its first day when that is still ahead (« de mardi à lundi »)
const endOf = (quote: Quote, from: string, now: Now): string => {
  const past = pastDayIn(quote.text, now) ?? now.day
  const until = says(UNTIL, quote) && !OVER.test(quote.clause)
  if (!until && past < now.day && past >= from) {
    return past
  }
  const due = aheadIn(quote.text, now.at) ?? past
  if (due >= from) {
    return due
  }
  return (
    Option.getOrUndefined(
      Option.map(parisInstant(from, '12:00'), (noon) => aheadIn(quote.text, noon))
    ) ?? due
  )
}

// Its first day: behind or ahead as the words say it, the nearest of a date's two years
// (« 20 décembre »). Else the last « lundi » of an illness, which no one tells ahead, and the next
// one of a trip, unless its days run already (« du 28 au 3 », said on the 30th)
const startOf = (
  quote: Quote,
  kind: StatusKind,
  now: Now,
  endFrom: (from: string) => string | null
): string => {
  const past = pastDayIn(quote.text, now) ?? now.day
  const due = aheadIn(quote.text, now.at) ?? past
  if (says(GONE, quote) || OVER.test(quote.clause)) {
    return past
  }
  if (says(AHEAD, quote)) {
    return due
  }
  if (DATE.test(quote.text)) {
    return daysBetween(past, now.day) <= daysBetween(now.day, due) ? past : due
  }
  const runs = NTH.test(quote.text) && (endFrom(past) ?? '') >= now.day
  return kind === 'ill' || kind === 'injured' || runs ? past : due
}

// A period out of the words that say its first and its last day: none said first is today, none
// said last is no end
export const periodOf = (
  said: { readonly from: string | null; readonly to: string | null; readonly kind: StatusKind },
  message: string,
  now: Now
) => {
  const last = said.to === null ? null : quoteOf(said.to, message)
  const endFrom = (from: string) => (last === null ? null : endOf(last, from, now))
  const from =
    said.from === null ? now.day : startOf(quoteOf(said.from, message), said.kind, now, endFrom)
  return { from, to: endFrom(from) }
}
