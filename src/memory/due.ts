import {
  Array as Arr,
  DateTime,
  Number as Num,
  Option,
  Order,
  Result,
  Schema,
  String as Str,
  pipe,
} from 'effect'

import { ClockSchema } from '../caffeine/intake.ts'
import { addDays, daysBetween, isDay, mondayOf, monthEnd, parisWall } from '../days.ts'
import { StatusDay } from '../morning/status.ts'
import { fold } from '../words.ts'

// The day, and the clock when one is said, of a thing to remember, read out of what the user
// wrote in French, without I/O (RULES « Memory »). Nothing is guessed: what it cannot read has no
// date, and the page says back what was understood. Neither Effect nor Intl parses a French date.
//
// Four steps: every day the line names, each where it stands; the days side by side made one; the
// earliest of those due; its clock. A day named and not due (behind, comes back, does not exist,
// not read) stays in the line with no day, so that it is never another day.

export const DueJson = Schema.Struct({ day: StatusDay, clock: Schema.NullOr(ClockSchema) })
export type Due = typeof DueJson.Type

// What a reader is given: the line folded (its places are those of this text), and when it is said
interface Said {
  readonly text: string
  readonly today: string
  readonly at: number
  // An anniversary always comes back: its date is never behind
  readonly anniversary: boolean
}

// How precise a day is: a date (« demain », « le 12 ») over a weekday over a week or a month
const DATE = 3
const WEEKDAY = 2
const SPAN = 1

// A day the line names, from `start` to `end` of the folded text
interface Named {
  readonly start: number
  readonly end: number
  readonly rank: number
  // None when it is named and not due
  readonly day: string | null
  // A clock of its own: « dans 2h »
  readonly clock?: string
  // What it combines with beside it: « mardi » with a week, « le 5 » with a month
  readonly weekday?: number
  readonly nth?: number
  readonly week?: string | null
  readonly month?: string | null
}

type Reader = (text: string, said: Said) => ReadonlyArray<Named>

const MONTHS: ReadonlyArray<readonly [string, number]> = [
  ['janvier', 1],
  ['janv', 1],
  ['fevrier', 2],
  ['fevr', 2],
  ['fev', 2],
  ['mars', 3],
  ['avril', 4],
  ['avr', 4],
  ['mai', 5],
  ['juin', 6],
  ['juillet', 7],
  ['juil', 7],
  ['aout', 8],
  ['septembre', 9],
  ['sept', 9],
  ['octobre', 10],
  ['oct', 10],
  ['novembre', 11],
  ['nov', 11],
  ['decembre', 12],
  ['dec', 12],
]
const MONTH = `(${Arr.join(
  Arr.map(MONTHS, ([name]) => name),
  '|'
)})(?![a-z])\\.?`
const monthNumber = (name = '') =>
  Option.getOrElse(
    Option.map(
      Arr.findFirst(MONTHS, ([word]) => word === name),
      ([, month]) => month
    ),
    () => 0
  )
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const exists = (month: number, day: number) =>
  Num.between(day, { minimum: 1, maximum: DAYS_IN[month - 1] ?? 0 })

// Sunday first, as DateTime's weekDay counts them
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const SHORT = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam']
const FULL = Arr.join(WEEKDAYS, '|')
const indexOf = (names: ReadonlyArray<string>, name = '') =>
  Option.getOrElse(
    Arr.findFirstIndex(names, (each) => each === name),
    () => 0
  )

// Numbers in words after « dans », « sous », « d’ici » and « il y a » only: « samedi une lessive »
const NUMBER_WORDS: ReadonlyArray<readonly [string, number]> = [
  ['un', 1],
  ['une', 1],
  ['deux', 2],
  ['trois', 3],
  ['quatre', 4],
  ['cinq', 5],
  ['six', 6],
  ['sept', 7],
  ['huit', 8],
  ['neuf', 9],
  ['dix', 10],
]
const countOf = (written = '') =>
  Option.getOrElse(
    Option.map(
      Arr.findFirst(NUMBER_WORDS, ([word]) => word === written),
      ([, n]) => n
    ),
    () => Number(written)
  )

const pad = (value: number) => Str.padStart(2, '0')(String(value))
const dayOf = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`
const yearOf = (day: string) => Number(Str.slice(day, 0, 4))
const monthOfDay = (day: string) => Number(Str.slice(day, 5, 7))
const dateOf = (day: string) => Number(Str.slice(day, 8, 10))
const weekdayOf = (day: string) =>
  DateTime.getPartUtc(DateTime.makeUnsafe(`${day}T00:00:00Z`), 'weekDay')

// The first day of the month `months` from today's
const monthAfter = (today: string, months: number) => {
  const index = yearOf(today) * 12 + monthOfDay(today) - 1 + months
  return dayOf(Math.floor(index / 12), (index % 12) + 1, 1)
}

// A month added keeps its day, or takes the month's last one
const addMonths = (today: string, months: number) => {
  const month = monthAfter(today, months)
  return dayOf(yearOf(month), monthOfDay(month), Math.min(dateOf(today), dateOf(monthEnd(month))))
}

// The days N there are from today, today included, the first two (« le 30 » said on 31 January
// is 30 March), and the last one before today
const nextDaysN = (today: string, n: number) =>
  pipe(
    Arr.makeBy(4, (months) => `${Str.slice(monthAfter(today, months), 0, 8)}${pad(n)}`),
    Arr.filter((day) => isDay(day) && day >= today),
    Arr.take(2)
  )
const lastDayN = (today: string, n: number) =>
  Arr.findFirst(
    Arr.makeBy(4, (months) => `${Str.slice(monthAfter(today, -months), 0, 8)}${pad(n)}`),
    (day) => isDay(day) && day < today
  )

// A month and a day without their year: the next one there is, today included; the last before
const nextOf = (today: string, month: number, day: number) =>
  Arr.findFirst(
    Arr.makeBy(9, (years) => dayOf(yearOf(today) + years, month, day)),
    (date) => isDay(date) && date >= today
  )
const lastOf = (today: string, month: number, day: number) =>
  Arr.findFirst(
    Arr.makeBy(9, (years) => dayOf(yearOf(today) - years, month, day)),
    (date) => isDay(date) && date < today
  )

// What is behind: a day whose last time was 90 days ago or less (« facture du 12 décembre »)
const BEHIND_DAYS = 90
const isBehind = (last: string, today: string) => daysBetween(last, today) <= BEHIND_DAYS

// A date without its year: the next one, unless its last time is behind; an anniversary is always
// the next one, and « avant » keeps the one past, overdue
const withoutYear = (said: Said, month: number, day: number, before: boolean) => {
  if (!exists(month, day)) {
    return null
  }
  const next = Option.getOrNull(nextOf(said.today, month, day))
  const last = lastOf(said.today, month, day)
  if (next === said.today || said.anniversary || Option.isNone(last)) {
    return next
  }
  if (!isBehind(last.value, said.today)) {
    return next
  }
  return before ? last.value : null
}

const all = (pattern: RegExp, text: string) => [...Str.matchAll(text, pattern)]
const placeOf = ({ index = 0, 0: whole }: RegExpMatchArray) => ({
  start: index,
  end: index + whole.length,
})
const named = (found: RegExpMatchArray, rank: number, day: string | null): Named => ({
  ...placeOf(found),
  rank,
  day,
})

const BEFORE = /(?<![a-z])avant\s+(?:le\s+)?$/u
const isBefore = (text: string, index: number) => BEFORE.test(Str.slice(text, 0, index))

// --- The clocks

// 14h, 14 h 30, 14 heures, 14:30, then « et demie », « et quart », « moins le quart », « moins 10 »
const FIGURE_CLOCK =
  /(?<![\d/,.:])(\d{1,2})(?:\s?(?:heures?|h)(?:\s?([0-5]\d))?(?![a-z\d])|:([0-5]\d)(?![\d:]))/gu
const HALF = /^\s+et\s+(demie?|quart)(?![a-z])/u
const LESS = /^\s+moins\s+(?:le\s+quart|(\d{1,2})(?![\d]|\s?h))(?![a-z])/u
const WORD_CLOCK = /(?<![a-z-])(apres[- ]midi|aprem|midi|matin|soir|minuit)(?![a-z])/gu
const WORD_CLOCKS: Readonly<Record<string, number>> = {
  aprem: 14 * 60,
  midi: 12 * 60,
  matin: 9 * 60,
  soir: 20 * 60,
  minuit: 23 * 60 + 59,
}
// What makes a clock count without a day, and keeps it from being how long: « à 9h », « vers
// midi », « avant 18h »
const ANCHORED = /(?<![a-z])(?:a|vers|avant)\s+$/u
// « soir » or « après-midi » right before or right after a clock under 12:00 makes it later
const LATER_BEFORE = /(?<![a-z])(?:soir|apres[- ]midi|aprem)\s+(?:a\s+|vers\s+)?$/u
const LATER_AFTER = /^\s+(?:du\s+|de\s+l'|l')?(?:soir|apres[- ]midi|aprem)(?![a-z])/u
const PART_AFTER = /^\s+(?:du\s+|de\s+l')(?:matin|soir|apres[- ]midi|aprem)(?![a-z])/u
// A whole hour before « de » and a bare word is how long: « 5h de route », not « 8h de la maison »
const OF_A_WORD = /^\s+de\s+(?!(?:la|le|les)(?![a-z])|l')[a-z]/u

interface Clock {
  readonly start: number
  readonly end: number
  readonly clock: string
  // Said with a word of the day (« soir »), not in figures
  readonly word: boolean
  readonly anchored: boolean
}

const clockText = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`

// What follows a clock and moves it: its half or quarter, or what it lacks to the hour
const modified = (rest: string): { readonly by: number; readonly length: number } => {
  const half = HALF.exec(rest)
  if (half !== null) {
    return { by: half[1] === 'quart' ? 15 : 30, length: half[0].length }
  }
  const less = LESS.exec(rest)
  if (less !== null) {
    return { by: -(less[1] === undefined ? 15 : Number(less[1])), length: less[0].length }
  }
  return { by: 0, length: 0 }
}

// A clock in figures at the very start of `text`, if one is there
const clockAt = (text: string) =>
  pipe(
    Option.fromNullishOr(new RegExp(FIGURE_CLOCK.source, 'u').exec(text)),
    Option.filter((found) => found.index === 0 && Number(found[1]) <= 23)
  )

// A clock in figures, unless it is how long: under 5 h, or a whole hour before « de » and a bare
// word, without « à », « vers » or « avant » before it nor « du matin », « du soir » after
const figureClock = (text: string, found: RegExpMatchArray): Option.Option<Clock> => {
  const { start, end } = placeOf(found)
  const hour = Number(found[1])
  const minute = found[2] ?? found[3]
  const before = Str.slice(text, 0, start)
  const rest = Str.slice(text, end)
  const anchored = ANCHORED.test(before)
  const partOfDay = PART_AFTER.test(rest)
  const howLong = hour < 5 || (minute === undefined && OF_A_WORD.test(rest))
  if (hour > 23 || (!anchored && !partOfDay && howLong)) {
    return Option.none()
  }
  const later = hour < 12 && (LATER_BEFORE.test(before) || LATER_AFTER.test(rest))
  const { by, length } = modified(rest)
  const minutes = (later ? hour + 12 : hour) * 60 + Number(minute ?? 0) + by
  return minutes < 0
    ? Option.none()
    : Option.some({ start, end: end + length, clock: clockText(minutes), word: false, anchored })
}

const wordClock = (text: string, found: RegExpMatchArray): Clock => {
  const { start, end } = placeOf(found)
  const word = Str.replace(/apres[- ]midi/u, 'aprem')(found[1] ?? '')
  const { by, length } = word === 'midi' ? modified(Str.slice(text, end)) : { by: 0, length: 0 }
  return {
    start,
    end: end + length,
    clock: clockText((WORD_CLOCKS[word] ?? 0) + by),
    word: true,
    anchored: ANCHORED.test(Str.slice(text, 0, start)),
  }
}

// The clocks of the line; a clock inside a day named is its own (« dans 2h ») or none
const clocksIn = (text: string, days: ReadonlyArray<Named>): ReadonlyArray<Clock> => {
  const free = (clock: Clock) =>
    !Arr.some(days, (day) => clock.start < day.end && day.start < clock.end)
  return [
    ...Arr.filter(
      Arr.getSomes(Arr.map(all(FIGURE_CLOCK, text), (found) => figureClock(text, found))),
      free
    ),
    ...Arr.map(all(WORD_CLOCK, text), (found) => wordClock(text, found)),
  ]
}

// --- The days a line names, one reader a kind

// A number is no day before a unit or a word of a street, nor before another number that is no
// clock, alone or after a slash, a colon, a dot or a dash (« rappeler le 06 12 34 56 78 »)
const UNIT = /^\s*(?:kms?|m|kg|g|l|min|€|euros?|%|rue|avenue|av|boulevard|bd|bis|ter)(?![a-z])/u
const endsADay = (rest: string) => {
  if (UNIT.test(rest) || /^\s*[/:.,-]\s*\d/u.test(rest)) {
    return false
  }
  const space = /^\s+(?=\d)/u.exec(rest)
  return space === null || Option.isSome(clockAt(Str.slice(rest, space[0].length)))
}
// The number at `index` of `text`, written `written` (« 12 », « 1er »), is a day: no clock starts
// there, and what follows lets it be one
const isDayNumber = (text: string, index: number, written: string) =>
  Option.isNone(clockAt(Str.slice(text, index))) &&
  endsADay(Str.slice(text, index + written.length))

// Noël, Pâques, the new year: named, not read
const HOLIDAY = /(?<![a-z])(?:noel|paques|nouvel\s+an|jour\s+de\s+l'an|1er\s+de\s+l'an)(?![a-z])/gu
const holidays: Reader = (text) => Arr.map(all(HOLIDAY, text), (found) => named(found, DATE, null))

// dans 3 jours, sous 48h, d'ici 10 jours, dans 1h30; il y a 2h is behind
const COUNTED = new RegExp(
  `(?<![a-z])(dans|sous|d'ici|il\\s+y\\s+a)\\s+(\\d{1,3}|${Arr.join(
    Arr.map(NUMBER_WORDS, ([word]) => word),
    '|'
  )})\\s*(jours?|semaines?|mois|ans?|annees?|heures?|h|minutes?|min)(?![a-z])(?:\\s?([0-5]\\d)(?!\\d))?`,
  'gu'
)
const counted: Reader = (text, said) =>
  Arr.map(all(COUNTED, text), (found): Named => {
    const [, word, written, unit = '', minutes] = found
    const n = countOf(written)
    if (Str.startsWith('il')(word ?? '')) {
      return named(found, DATE, null)
    }
    if (/^(?:h|heures?|min|minutes?)$/u.test(unit)) {
      const total = Str.startsWith('h')(unit) ? n * 60 + Number(minutes ?? 0) : n
      const wall = parisWall(said.at + total * 60_000)
      return { ...named(found, DATE, wall.day), clock: wall.clock }
    }
    if (unit === 'mois') {
      return named(found, DATE, addMonths(said.today, n))
    }
    if (/^(?:ans?|annees?)$/u.test(unit)) {
      return named(found, DATE, addMonths(said.today, n * 12))
    }
    return named(found, DATE, addDays(said.today, Str.startsWith('semaine')(unit) ? n * 7 : n))
  })

// 03/02/2027, 03/02/27, 12.03.2027, 12-03-2027, 2027-01-12, 3 février 2027: past, it is behind
const WITH_YEAR = new RegExp(
  `(?<![\\d/.-])(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})(?![\\d/.-])` +
    `|(?<![\\d-])(\\d{4})-(\\d{2})-(\\d{2})(?![\\d-])` +
    `|(?<![a-z\\d])(\\d{1,2}|premier)(?:er)?\\s+${MONTH}\\s+(\\d{4})(?!\\d)`,
  'gu'
)
const withYear: Reader = (text, said) =>
  Arr.map(all(WITH_YEAR, text), (found) => {
    const [, d1, , m1, y1, y2, m2, d2, d3, m3, y3] = found
    const year = Number(y1 ?? y2 ?? y3)
    const day = dayOf(
      year < 100 ? 2000 + year : year,
      m3 === undefined ? Number(m1 ?? m2) : monthNumber(m3),
      d3 === 'premier' ? 1 : Number(d1 ?? d2 ?? d3)
    )
    const due = day >= said.today || isBefore(text, placeOf(found).start)
    return named(found, DATE, isDay(day) && due ? day : null)
  })

// A range: its end read as any date, its beginning the last such day before that end; it is its
// beginning, or its end once it has begun (« vacances du 20 décembre au 3 janvier »)
interface Bound {
  readonly day: number
  readonly month: number | undefined
}
const lastUpTo = (end: string, { day, month }: Bound) =>
  Arr.findFirst(
    month === undefined
      ? Arr.makeBy(4, (back) => {
          const first = monthAfter(end, -back)
          return dayOf(yearOf(first), monthOfDay(first), day)
        })
      : Arr.makeBy(2, (back) => dayOf(yearOf(end) - back, month, day)),
    (date) => isDay(date) && date <= end
  )
const ranged = (said: Said, from: Bound, to: Bound) => {
  const end =
    to.month === undefined
      ? Option.getOrNull(Arr.head(nextDaysN(said.today, to.day)))
      : withoutYear(said, to.month, to.day, false)
  if (end === null) {
    return null
  }
  return Option.match(lastUpTo(end, from), {
    onNone: () => null,
    onSome: (begin) => (begin >= said.today ? begin : end),
  })
}
const bound = (day = '', month?: string): Bound => ({
  day: Number(day),
  month: month === undefined ? undefined : monthNumber(month),
})
const rangeReader =
  (pattern: RegExp, bounds: (found: RegExpMatchArray) => readonly [Bound, Bound]): Reader =>
  (text, said) =>
    Arr.map(all(pattern, text), (found) => named(found, DATE, ranged(said, ...bounds(found))))
const N = `(\\d{1,2})(?:er)?(?![a-z\\d])`
// du 5 au 10 janvier, du 28 au 3, du 20 décembre au 3 janvier
const fromTo = rangeReader(
  new RegExp(`(?<![a-z])du\\s+${N}(?:\\s+${MONTH})?\\s+au\\s+${N}(?:\\s+${MONTH})?`, 'gu'),
  ([, from, fromMonth, to, toMonth]) => [bound(from, fromMonth), bound(to, toMonth)]
)
// 12-14 mars, 12 au 14 mars
const dashed = rangeReader(
  new RegExp(`(?<![\\d/.-])(\\d{1,2})\\s*(?:-|au)\\s*${N}\\s+${MONTH}`, 'gu'),
  ([, from, to, month]) => [bound(from), bound(to, month)]
)
// entre le 5 et le 8 janvier
const between = rangeReader(
  new RegExp(
    `(?<![a-z])entre\\s+le\\s+${N}(?:\\s+${MONTH})?\\s+et\\s+le\\s+${N}(?:\\s+${MONTH})?`,
    'gu'
  ),
  ([, from, fromMonth, to, toMonth]) => [bound(from, fromMonth), bound(to, toMonth)]
)
// les 12 et 13 janvier, 12, 13 et 14 mars
const joinedDays = rangeReader(
  new RegExp(
    `(?<![a-z\\d])(?:les\\s+)?${N}(?:\\s*,\\s*\\d{1,2}(?:er)?)*\\s+et\\s+${N}\\s+${MONTH}`,
    'gu'
  ),
  ([, from, to, month]) => [bound(from), bound(to, month)]
)

// 12 janvier, 1er mars, premier janvier, 12 fév.
const WITH_MONTH = new RegExp(`(?<![a-z\\d])(\\d{1,2}|premier)(?:er)?\\s+${MONTH}`, 'gu')
const withMonth: Reader = (text, said) =>
  Arr.map(all(WITH_MONTH, text), (found) => {
    const [, written, month] = found
    const day = written === 'premier' ? 1 : Number(written)
    return named(
      found,
      DATE,
      withoutYear(said, monthNumber(month), day, isBefore(text, placeOf(found).start))
    )
  })

// 12/01 (two figures on each side: « 1/2 comprimé » is none); one figure, or a dot, after « le »,
// right after a weekday or right before a clock (« le 3/2 », « mardi 5/1 », « 5/1 14h »)
const IN_FIGURES = /(?<![\d/.:,-])(\d{1,2})([/.])(\d{1,2})(?!\d)(?![/.:-]\d)/gu
const AFTER_LE = /(?<![a-z])le\s+$/u
const AFTER_WEEKDAY = new RegExp(`(?<![a-z])(?:${FULL}|${Arr.join(SHORT, '|')})\\.?\\s+$`, 'u')
const beforeAClock = (rest: string) => {
  const gap = /^\s+(?:a\s+)?/u.exec(rest)
  return gap !== null && Option.isSome(clockAt(Str.slice(rest, gap[0].length)))
}
const inFigures: Reader = (text, said) =>
  Arr.filterMap(all(IN_FIGURES, text), (found): Result.Result<Named, void> => {
    const [, written = '', mark, monthWritten = ''] = found
    const before = Str.slice(text, 0, placeOf(found).start)
    const afterLe = AFTER_LE.test(before)
    const placed =
      afterLe || AFTER_WEEKDAY.test(before) || beforeAClock(Str.slice(text, placeOf(found).end))
    const twoFigures = mark === '/' && written.length === 2 && monthWritten.length === 2
    const day = Number(written)
    const month = Number(monthWritten)
    if (!placed && !twoFigures) {
      return Result.failVoid
    }
    if (!exists(month, day)) {
      return afterLe ? Result.succeed(named(found, DATE, null)) : Result.failVoid
    }
    return Result.succeed(
      named(found, DATE, withoutYear(said, month, day, isBefore(text, placeOf(found).start)))
    )
  })

// What comes back: « chaque … », « tous les … », a weekday in the plural, « du lundi au vendredi »
const RETURNING = new RegExp(
  `(?<![a-z])(?:(?:chaque|tous\\s+les|toutes\\s+les)\\s+(?:\\d+\\s+)?[a-z-]+|(?:${FULL})s(?![a-z])|du\\s+(?:${FULL})\\s+au\\s+(?:${FULL})(?![a-z]))`,
  'gu'
)
const returning: Reader = (text) =>
  Arr.map(all(RETURNING, text), (found) => named(found, DATE, null))

// ce week-end (today on a Saturday or a Sunday), le week-end prochain (never today)
const WEEKEND = /(?<![a-z])(ce|le)\s+(?:week-?end|we)(?:\s+(prochain|dernier))?(?![a-z])/gu
const weekends: Reader = (text, said) =>
  Arr.filterMap(all(WEEKEND, text), (found): Result.Result<Named, void> => {
    const [, which, after] = found
    const weekday = weekdayOf(said.today)
    if (after === 'dernier') {
      return Result.succeed(named(found, SPAN, null))
    }
    if (after === 'prochain') {
      return Result.succeed(named(found, SPAN, addDays(said.today, ((6 - weekday + 6) % 7) + 1)))
    }
    if (which === 'le') {
      return Result.failVoid
    }
    return Result.succeed(
      named(
        found,
        SPAN,
        weekday === 0 || weekday === 6 ? said.today : addDays(said.today, 6 - weekday)
      )
    )
  })

// cette semaine (today), la semaine prochaine (its Monday), la semaine dernière
const WEEK = /(?<![a-z])(la|cette)\s+semaine(?:\s+(prochaine|derniere))?(?![a-z])/gu
const weeks: Reader = (text, said) =>
  Arr.filterMap(all(WEEK, text), (found): Result.Result<Named, void> => {
    const [, which, after] = found
    if (after === 'derniere') {
      return Result.succeed({ ...named(found, SPAN, null), week: null })
    }
    if (after === 'prochaine') {
      const monday = addDays(mondayOf(said.today), 7)
      return Result.succeed({ ...named(found, SPAN, monday), week: monday })
    }
    return which === 'cette'
      ? Result.succeed({ ...named(found, SPAN, said.today), week: mondayOf(said.today) })
      : Result.failVoid
  })

// le mois prochain (its 1st), fin du mois, fin du mois prochain, ce mois-ci, le mois dernier
const MONTH_AROUND =
  /(?<![a-z])(?:(fin)\s+)?(le|du|ce)\s+mois(?:(-ci)|\s+(prochain|dernier))?(?![a-z])/gu
const monthsAround: Reader = (text, said) =>
  Arr.filterMap(all(MONTH_AROUND, text), (found): Result.Result<Named, void> => {
    const [, end, which, here, after] = found
    if (after === 'dernier') {
      return Result.succeed({ ...named(found, SPAN, null), month: null })
    }
    const first = monthAfter(said.today, after === 'prochain' ? 1 : 0)
    if (end !== undefined) {
      return Result.succeed(named(found, SPAN, monthEnd(first)))
    }
    if (after === 'prochain') {
      return Result.succeed({ ...named(found, SPAN, first), month: first })
    }
    return which === 'ce' || here !== undefined
      ? Result.succeed({ ...named(found, SPAN, said.today), month: first })
      : Result.failVoid
  })

// fin de l'année, l'an dernier
const YEAR_AROUND =
  /(?<![a-z])(?:(fin)\s+de\s+)?(?:l'an|l'annee|cette\s+annee)(?:\s+(prochaine?|derniere?))?(?![a-z])/gu
const years: Reader = (text, said) =>
  Arr.filterMap(all(YEAR_AROUND, text), (found): Result.Result<Named, void> => {
    const [, end, after] = found
    if (after !== undefined && Str.startsWith('dernier')(after)) {
      return Result.succeed(named(found, SPAN, null))
    }
    const year = yearOf(said.today) + (after === undefined ? 0 : 1)
    return end === undefined
      ? Result.failVoid
      : Result.succeed(named(found, SPAN, dayOf(year, 12, 31)))
  })

// en février, début mai (the 1st), mi-janvier (the 15th), fin janvier (its last day), with or
// without their year. What runs is today: « en décembre » said in December, « début mai » until
// the 10th, « mi-janvier » from the 15th to the 20th
type Part = 'en' | 'debut' | 'mi' | 'fin'
const PARTS: Readonly<Record<string, Part>> = {
  en: 'en',
  "jusqu'en": 'en',
  debut: 'debut',
  mi: 'mi',
  fin: 'fin',
}
const dayOfPart = (part: Part, first: string) => {
  if (part === 'mi') {
    return dayOf(yearOf(first), monthOfDay(first), 15)
  }
  return part === 'fin' ? monthEnd(first) : first
}
const whileItRuns = (part: Part, first: string, today: string) => {
  const date = dateOf(today)
  if (part === 'fin') {
    return monthEnd(first)
  }
  if (part === 'debut') {
    return date <= 10 ? today : null
  }
  if (part === 'mi' && date < 15) {
    return dayOfPart(part, first)
  }
  return part === 'en' || date <= 20 ? today : null
}
const monthly = (said: Said, part: Part, month: number, year: number | undefined) => {
  const now = monthOfDay(said.today)
  const first = dayOf(year ?? yearOf(said.today) + (month < now ? 1 : 0), month, 1)
  if (Str.slice(first, 0, 7) === Str.slice(said.today, 0, 7)) {
    return whileItRuns(part, first, said.today)
  }
  if (year !== undefined) {
    return first < said.today ? null : dayOfPart(part, first)
  }
  const last = dayOfPart(part, dayOf(yearOf(first) - 1, month, 1))
  return isBehind(last, said.today) ? null : dayOfPart(part, first)
}
const NAMED_MONTH = new RegExp(
  `(?<![a-z])(en|jusqu'en|debut|mi|fin)(?:\\s+|-)(?:de\\s+|d')?${MONTH}(?:\\s+(\\d{4})(?!\\d))?`,
  'gu'
)
const namedMonths: Reader = (text, said) =>
  Arr.map(all(NAMED_MONTH, text), (found) => {
    const [, written = '', month, year] = found
    const part = PARTS[written] ?? 'en'
    return named(
      found,
      SPAN,
      monthly(said, part, monthNumber(month), year === undefined ? undefined : Number(year))
    )
  })

// demain, après-demain, aujourd'hui, ce soir; hier and avant-hier are behind
const RELATIVE =
  /(?<![a-z])(apres[- ]demain|avant[- ]hier|demain|hier|aujourd'?hui|ajd|cet?\s+(?:soir|matin|midi|apres[- ]midi|aprem))(?![a-z])/gu
const relatives: Reader = (text, said) =>
  Arr.map(all(RELATIVE, text), (found) => {
    const word = found[1] ?? ''
    if (Str.endsWith('hier')(word)) {
      return named(found, DATE, null)
    }
    if (Str.endsWith('demain')(word)) {
      return named(found, DATE, addDays(said.today, Str.startsWith('apres')(word) ? 2 : 1))
    }
    return named(found, DATE, said.today)
  })

// A number after a weekday counts things, unless that day is the very next such weekday: a word
// in -s or -x follows (« samedi 2 baguettes »), or any word after « 1 » (« 1er » is a date)
const NOT_COUNTED = ['rendez-vous', 'cours', 'repas']
const countsThings = (rest: string, n: number, er: string | undefined) => {
  const word = /^\s+([a-z'-]+)/u.exec(rest)?.[1]
  if (word === undefined) {
    return false
  }
  return (n === 1 && er === undefined) || (/[sx]$/u.test(word) && !Arr.contains(NOT_COUNTED, word))
}

// « mardi 12 »: the number after the weekday is its date when the next day 12 there is, or the
// one after, is that weekday (« mardi 26 » is 26 January); then the reading takes it
const datedWeekday = (text: string, end: number, said: Said, weekday: number, next: string) => {
  const found = /^(\s+)((\d{1,2})(er)?)(?![a-z\d])/u.exec(Str.slice(text, end))
  if (found === null) {
    return Option.none()
  }
  const [whole, space = '', written = '', figures, er] = found
  const n = Number(figures)
  const rest = Str.slice(text, end + whole.length)
  return pipe(
    Option.liftPredicate(n, () => isDayNumber(text, end + space.length, written)),
    Option.flatMap(() =>
      Arr.findFirst(nextDaysN(said.today, n), (day) => weekdayOf(day) === weekday)
    ),
    Option.filter((day) => day === next || !countsThings(rest, n, er)),
    Option.map((day) => ({ day, end: end + whole.length }))
  )
}

// mardi (the next one, never today, save « ce jeudi » said on a Thursday), mardi prochain, mardi
// dernier (behind), samedi en huit, mardi 12; « ven. » and its like only before a clock or a date
const WEEKDAY_NAME = new RegExp(
  `(?<![a-z])(?:(cet?)\\s+)?(${FULL})(?![a-z])(?:\\s+(prochain|dernier)(?!\\s+(?:delai|jour|carat))(?![a-z]))?(?:\\s+en\\s+(huit|8|quinze|15)(?![a-z\\d]))?`,
  'gu'
)
const SHORT_NAME = new RegExp(`(?<![a-z])(${Arr.join(SHORT, '|')})(?![a-z])\\.?`, 'gu')
const nextWeekday = (today: string, weekday: number) =>
  addDays(today, ((weekday - weekdayOf(today) + 6) % 7) + 1)
const weekdays: Reader = (text, said) => [
  ...Arr.map(all(WEEKDAY_NAME, text), (found): Named => {
    const [, ce, name, after, inSome] = found
    const weekday = indexOf(WEEKDAYS, name)
    const place = placeOf(found)
    if (after === 'dernier') {
      return { ...place, rank: WEEKDAY, day: null, weekday }
    }
    const next =
      ce !== undefined && weekday === weekdayOf(said.today)
        ? said.today
        : nextWeekday(said.today, weekday)
    if (inSome !== undefined) {
      const weeks = inSome === 'huit' || inSome === '8' ? 1 : 2
      return { ...place, rank: WEEKDAY, day: addDays(next, weeks * 7), weekday }
    }
    return Option.match(
      after === undefined ? datedWeekday(text, place.end, said, weekday, next) : Option.none(),
      {
        onNone: () => ({ ...place, rank: WEEKDAY, day: next, weekday }),
        onSome: ({ day, end }) => ({ start: place.start, end, rank: DATE, day }),
      }
    )
  }),
  ...Arr.filterMap(all(SHORT_NAME, text), (found): Result.Result<Named, void> => {
    const { end } = placeOf(found)
    const gap = /^\s+(?:a\s+)?/u.exec(Str.slice(text, end))
    const next = gap === null ? '' : Str.slice(text, end + gap[0].length)
    const weekday = indexOf(SHORT, found[1])
    // A date read before this one is masked with #
    return gap !== null && (Str.startsWith('#')(next) || Option.isSome(clockAt(next)))
      ? Result.succeed({ ...named(found, WEEKDAY, nextWeekday(said.today, weekday)), weekday })
      : Result.failVoid
  }),
]

// le 5 (the next day 5 there is, today included), jusqu'au 15, d'ici au 15, à partir du 15, au
// 15 right before a clock (alone it is a place); « du 12 » alone is the nearest, behind or ahead
const NTH =
  /(?<![a-z])(le|du|au|jusqu'au|d'ici\s+au|a\s+partir\s+du)\s+(?:(\d{1,2})(er)?(?![a-z\d])|(premier)(?![a-z]))/gu
const nearest = (today: string, n: number) => {
  const next = Option.getOrNull(Arr.head(nextDaysN(today, n)))
  return Option.match(lastDayN(today, n), {
    onNone: () => next,
    onSome: (last) =>
      next !== null && daysBetween(last, today) >= daysBetween(today, next) ? next : null,
  })
}
const dayNumbers: Reader = (text, said) =>
  Arr.filterMap(all(NTH, text), (found): Result.Result<Named, void> => {
    const [, word = '', figures, er, premier] = found
    const n = premier === undefined ? Number(figures) : 1
    const written = premier ?? `${figures}${er ?? ''}`
    const numberAt = placeOf(found).end - written.length
    const rest = Str.slice(text, placeOf(found).end)
    const isDayAt = premier !== undefined || isDayNumber(text, numberAt, written)
    if (!isDayAt || n < 1 || n > 31 || (word === 'au' && !beforeAClock(rest))) {
      return Result.failVoid
    }
    const day =
      word === 'du' ? nearest(said.today, n) : Option.getOrNull(Arr.head(nextDaysN(said.today, n)))
    return Result.succeed({ ...named(found, DATE, day), nth: n })
  })

// Each takes its words before the next reads what is left: « le 31 » is not read again inside
// « le 31 avril »
const READERS: ReadonlyArray<Reader> = [
  holidays,
  counted,
  withYear,
  fromTo,
  between,
  dashed,
  joinedDays,
  withMonth,
  inFigures,
  returning,
  weekends,
  weeks,
  monthsAround,
  years,
  namedMonths,
  relatives,
  weekdays,
  dayNumbers,
]

const masked = (text: string, { start, end }: Named) =>
  `${Str.slice(text, 0, start)}${Str.repeat(end - start)('#')}${Str.slice(text, end)}`

// Whatever follows « depuis » is behind
const SINCE = /(?<![a-z])depuis(?:\s+(?:le|la|du|de|l'))*\s*$/u

// Every day the line names, in the order written
const namedIn = (said: Said): ReadonlyArray<Named> => {
  const { found } = Arr.reduce(
    READERS,
    { text: said.text, found: Arr.empty<Named>() },
    ({ text, found: before }, read) => {
      const more = read(text, said)
      return { text: Arr.reduce(more, text, masked), found: [...before, ...more] }
    }
  )
  return Arr.map(
    Arr.sort(
      found,
      Order.mapInput(Order.Number, (day: Named) => day.start)
    ),
    (day) => (SINCE.test(Str.slice(said.text, 0, day.start)) ? { ...day, day: null } : day)
  )
}

// --- Which one is due

// Days side by side: only spaces, « le », « de » or « du » between them. Each blank is read one
// way only, after a word or at the start: a group that holds \s+ and repeats tries every way to cut
// a long blank, and one line pasted from a table would stop the server
const BESIDE = /^\s*(?:(?:le|de|du)(?![a-z])\s*)*$/u

// Two days side by side made one: a weekday in its week, a day N in its month, or the more
// precise kept; two of one kind stay two
const combined = (a: Named, b: Named): Option.Option<Named> => {
  const place = { start: a.start, end: b.end }
  const weekday = a.weekday ?? b.weekday
  const week = a.week === undefined ? b.week : a.week
  if (weekday !== undefined && week !== undefined) {
    return Option.some({
      ...place,
      rank: DATE,
      day: week === null ? null : addDays(week, (weekday + 6) % 7),
    })
  }
  const nth = a.nth ?? b.nth
  const month = a.month === undefined ? b.month : a.month
  if (nth !== undefined && month !== undefined) {
    const day = month === null ? '' : `${Str.slice(month, 0, 8)}${pad(nth)}`
    return Option.some({ ...place, rank: DATE, day: isDay(day) ? day : null })
  }
  if (a.rank === b.rank) {
    return Option.none()
  }
  return Option.some({ ...(a.rank > b.rank ? a : b), ...place })
}

const joined = (text: string, days: ReadonlyArray<Named>) =>
  Arr.reduce(days, Arr.empty<Named>(), (one, next) =>
    pipe(
      Arr.last(one),
      Option.filter((last) => BESIDE.test(Str.slice(text, last.end, next.start))),
      Option.flatMap((last) => combined(last, next)),
      Option.match({
        onNone: () => [...one, next],
        onSome: (both) => [...Arr.dropRight(one, 1), both],
      })
    )
  )

type Due_ = Named & { readonly day: string }
const isDue = (day: Named): day is Due_ => day.day !== null
const earliest = (days: ReadonlyArray<Named>) =>
  Arr.head(
    Arr.sort(
      Arr.filter(days, isDue),
      Order.mapInput(Order.String, (day: Due_) => day.day)
    )
  )

// --- Its clock

const distance = (clock: Clock, day: Named) =>
  Math.max(clock.start - day.end, day.start - clock.end, 0)
const nearestDay = (clock: Clock, days: ReadonlyArray<Named>) =>
  Arr.reduce(days, Option.none<Named>(), (best, day) =>
    Option.isSome(best) && distance(clock, best.value) <= distance(clock, day)
      ? best
      : Option.some(day)
  )

// The clock of the due day: its own, else the clocks given to it, figures over the word of the
// day, the nearest first. A word of the day said of today whose clock is past (« ce soir » at
// 20:30) gives the day alone: the thing is not late the moment it is kept
const clockOf = (
  due: Due_,
  days: ReadonlyArray<Named>,
  clocks: ReadonlyArray<Clock>,
  now: { readonly day: string; readonly clock: string }
) => {
  if (due.clock !== undefined) {
    return due.clock
  }
  const given = Arr.filter(clocks, (clock) => Option.contains(nearestDay(clock, days), due))
  return pipe(
    Arr.sort(
      given,
      Order.combine(
        Order.mapInput(Order.Boolean, (clock: Clock) => clock.word),
        Order.mapInput(Order.Number, (clock: Clock) => distance(clock, due))
      )
    ),
    Arr.head,
    Option.filter(
      ({ clock, word, anchored }) =>
        !(word && !anchored && due.day === now.day && clock < now.clock)
    ),
    Option.map(({ clock }) => clock),
    Option.getOrNull
  )
}

// What says something done, read in the text as written: « mangé » is not « mange »
const DONE =
  /(?<!\p{L})(?:pris|fait|vu|bu|reçu|mangé|payé|appelé|envoyé|donné)e?s?(?!\p{L})|(?<!\p{L})(?:déjà|dernier|dernière)(?!\p{L})/u

// A lone clock, in a line that names no day, counts only after « à », « vers » or « avant »:
// today, or tomorrow when it is past; past in a line that says something done, it is a note
const loneClock = (
  clocks: ReadonlyArray<Clock>,
  now: { readonly day: string; readonly clock: string },
  written: string
): Due | null =>
  pipe(
    Arr.findFirst(clocks, (clock) => clock.anchored),
    Option.flatMap(({ clock }) => {
      if (clock >= now.clock) {
        return Option.some({ day: now.day, clock })
      }
      return DONE.test(Str.toLowerCase(Str.normalize('NFC')(written)))
        ? Option.none()
        : Option.some({ day: addDays(now.day, 1), clock })
    }),
    Option.getOrNull
  )

// The day and the clock read out of `text`, said at `at` (epoch ms) in Paris; null when it says
// none, or names only days that are not due
export const dueIn = (text: string, at: number): Due | null => {
  const now = parisWall(at)
  const folded = Str.replaceAll('’', "'")(fold(text))
  const said: Said = { text: folded, today: now.day, at, anniversary: /anniv/u.test(folded) }
  const found = namedIn(said)
  const days = joined(folded, found)
  const clocks = clocksIn(folded, found)
  if (Arr.isReadonlyArrayEmpty(days)) {
    return loneClock(clocks, now, text)
  }
  return Option.match(earliest(days), {
    onNone: () => null,
    onSome: (due) => ({ day: due.day, clock: clockOf(due, days, clocks, now) }),
  })
}

// A date as typed in the two fields of a thing: both empty is no date; a clock needs its day
export const dueTyped = (typed: {
  readonly day: string
  readonly clock: string
}): Result.Result<Due | null, string> => {
  const day = Str.trim(typed.day)
  const clock = Str.trim(typed.clock)
  if (day === '') {
    return clock === ''
      ? Result.succeed(null)
      : Result.fail('Une heure sans jour ne se garde pas : donne aussi le jour.')
  }
  if (!isDay(day)) {
    return Result.fail(`« ${day} » n’est pas un jour.`)
  }
  if (clock !== '' && !Schema.is(ClockSchema)(clock)) {
    return Result.fail(`« ${Str.trim(typed.clock)} » n’est pas une heure (HH:MM).`)
  }
  return Result.succeed({ day, clock: clock === '' ? null : clock })
}
