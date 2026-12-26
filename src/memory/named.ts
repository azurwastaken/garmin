import {
  Array as Arr,
  DateTime,
  Number as Num,
  Option,
  Order,
  Result,
  String as Str,
  pipe,
} from 'effect'

import { addDays, daysBetween, isDay, mondayOf, monthEnd, parisWall } from '../days.ts'

import { all, clockAt, pad, placeOf } from './clocks.ts'

// The days a line names, each where it stands, read out of what the user wrote in French, without
// I/O: one reader a kind, each taking its words before the next reads what is left. A day named and
// not due (behind, comes back, does not exist, not read) stays in the line with no day, so that it
// is never another day. Which one is due is due.ts's to say.

// What a reader is given: the line folded (its places are those of this text), and when it is said
export interface Said {
  readonly text: string
  readonly today: string
  // In the night, before 04:00, « demain », « après-demain » and a weekday are read as said the
  // evening before: « demain 8h » said on Friday at 00:10 is Friday
  readonly evening: string
  readonly at: number
  // An anniversary always comes back: its date is never behind
  readonly anniversary: boolean
  // What was moved is where it was moved to: a range is its end
  readonly moved: boolean
}

// How precise a day is: a date (« demain », « le 12 ») over a weekday over a week or a month
export const DATE = 3
const WEEKDAY = 2
const SPAN = 1

// A day the line names, from `start` to `end` of the folded text
export interface Named {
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
  ['jan', 1],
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
  ['sep', 9],
  ['octobre', 10],
  ['oct', 10],
  ['novembre', 11],
  ['nov', 11],
  ['decembre', 12],
  ['dec', 12],
]
export const MONTH = `(${Arr.join(
  Arr.map(MONTHS, ([name]) => name),
  '|'
)})(?![a-z])\\.?`
export const monthNumber = (name = '') =>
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
export const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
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
  ['onze', 11],
  ['douze', 12],
  ['treize', 13],
  ['quatorze', 14],
  ['quinze', 15],
  ['seize', 16],
  ['vingt', 20],
  ['trente', 30],
  ['quarante', 40],
  ['cinquante', 50],
  ['soixante', 60],
]
const countOf = (written = '') =>
  Option.getOrElse(
    Option.map(
      Arr.findFirst(NUMBER_WORDS, ([word]) => word === written),
      ([, n]) => n
    ),
    () => Number(written)
  )

const dayOf = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`
const yearOf = (day: string) => Number(Str.slice(day, 0, 4))
const monthOfDay = (day: string) => Number(Str.slice(day, 5, 7))
const dateOf = (day: string) => Number(Str.slice(day, 8, 10))
export const weekdayOf = (day: string) =>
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
export const lastDayN = (today: string, n: number) =>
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

const named = (found: RegExpMatchArray, rank: number, day: string | null): Named => ({
  ...placeOf(found),
  rank,
  day,
})

const BEFORE = /(?<![a-z])avant\s+(?:le\s+)?$/u
const isBefore = (text: string, index: number) => BEFORE.test(Str.slice(text, 0, index))

// A number is no day before a unit or a word of a street, nor before another number that is no
// clock, alone or after a slash, a colon, a dot or a dash (« rappeler le 06 12 34 56 78 »)
const UNIT =
  /^\s*(?:kms?|m|kg|g|l|min|mn|€|euros?|%|rue|avenue|av|boulevard|bd|bis|ter|place|impasse|allee|chemin|quai|square|route|passage)(?![a-z])/u
// « 1er » is no day before what it counts: « le 1er étage », « du 1er trimestre »
const COUNTED_FIRST =
  /^\s*(?:etage|trimestre|semestre|tour|jour|rdv|rendez-vous|comprime|cachet)s?(?![a-z])/u
const endsADay = (rest: string) => {
  if (UNIT.test(rest) || /^\s*[/:.,-]\s*\d/u.test(rest)) {
    return false
  }
  const space = /^\s+(?=\d)/u.exec(rest)
  return space === null || Option.isSome(clockAt(Str.slice(rest, space[0].length)))
}
// The number at `index` of `text`, written `written` (« 12 », « 1er »), is a day: no clock starts
// there, and what follows lets it be one
const isDayNumber = (text: string, index: number, written: string) => {
  const rest = Str.slice(text, index + written.length)
  return (
    Option.isNone(clockAt(Str.slice(text, index))) &&
    endsADay(rest) &&
    !(Str.endsWith('er')(written) && COUNTED_FIRST.test(rest))
  )
}

// Noël, Pâques, the new year: named, not read
const HOLIDAY = /(?<![a-z])(?:noel|paques|nouvel\s+an|jour\s+de\s+l'an|1er\s+de\s+l'an)(?![a-z])/gu
const holidays: Reader = (text) => Arr.map(all(HOLIDAY, text), (found) => named(found, DATE, null))

// So many days, weeks, months, years, hours or minutes
const COUNT = `(\\d{1,3}|${Arr.join(
  Arr.map(NUMBER_WORDS, ([word]) => word),
  '|'
)})\\s*(?:(jours?|semaines?|mois|ans?|annees?|minutes?|min|mn)(?![a-z])|(heures?|h)(?![a-z])(?:\\s?([0-5]\\d)(?!\\d))?)`
type Count = ReadonlyArray<string | undefined>

// The day so many of them away from `at`, ahead or behind; hours and minutes give a clock too
const countedFrom = (
  at: number,
  [written, other, hours, minutes]: Count,
  way: 1 | -1
): { readonly day: string; readonly clock?: string } => {
  const { day: today } = parisWall(at)
  const unit = other ?? hours ?? ''
  const n = way * countOf(written)
  if (/^(?:h|heures?|min|minutes?|mn)$/u.test(unit)) {
    const total = Str.startsWith('h')(unit) ? n * 60 + way * Number(minutes ?? 0) : n
    const wall = parisWall(at + total * 60_000)
    return { day: wall.day, clock: wall.clock }
  }
  if (unit === 'mois') {
    return { day: addMonths(today, n) }
  }
  if (/^(?:ans?|annees?)$/u.test(unit)) {
    return { day: addMonths(today, n * 12) }
  }
  return { day: addDays(today, Str.startsWith('semaine')(unit) ? n * 7 : n) }
}

// dans 3 jours, sous 48h, d'ici 10 jours, dans 1h30; il y a 2h is behind
const COUNTED = new RegExp(`(?<![a-z])(dans|sous|d'ici|il\\s+y\\s+a)\\s+${COUNT}`, 'gu')
const counted: Reader = (text, said) =>
  Arr.map(all(COUNTED, text), (found): Named => {
    const [, word, ...count] = found
    return Str.startsWith('il')(word ?? '')
      ? named(found, DATE, null)
      : { ...named(found, DATE, null), ...countedFrom(said.at, count, 1) }
  })

// il y a 2h, ça fait 3 jours, depuis une semaine: when it was, for what is told as gone by.
// « depuis 8h » is a clock, or a few hours: today
const AGO = new RegExp(`(?<![a-z])(depuis|il\\s+y\\s+a|ca\\s+fait)\\s+${COUNT}`, 'u')
export const agoIn = (folded: string, at: number) => {
  const found = AGO.exec(folded)
  if (found === null) {
    return null
  }
  const [, word, written, other, hours, minutes] = found
  return word === 'depuis' && hours !== undefined
    ? { day: parisWall(at).day }
    : countedFrom(at, [written, other, hours, minutes], -1)
}

// 03/02/2027, 03/02/27, 12.03.2027, 12-03-2027, 2027-01-12, 3 février 2027: past, it is behind
const WITH_YEAR = new RegExp(
  `(?<![\\d/.-])(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})(?![\\d/.-])` +
    `|(?<![\\d-])(\\d{4})-(\\d{2})-(\\d{2})(?![\\d-])` +
    `|(?<![a-z\\d])(\\d{1,2}|premier)(?:er)?\\s+${MONTH}\\s+(\\d{4})(?!\\d)`,
  'gu'
)
// A year in two figures more than 20 years ahead is of the century before: « né le 03/02/86 »
const fullYear = (year: number, today: string) => {
  if (year >= 100) {
    return year
  }
  return 2000 + year > yearOf(today) + 20 ? 1900 + year : 2000 + year
}
const withYear: Reader = (text, said) =>
  Arr.map(all(WITH_YEAR, text), (found) => {
    const [, d1, , m1, y1, y2, m2, d2, d3, m3, y3] = found
    const year = Number(y1 ?? y2 ?? y3)
    const day = dayOf(
      fullYear(year, said.today),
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
    onSome: (begin) => (begin >= said.today && !said.moved ? begin : end),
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
// 12-14 mars, 12 au 14 mars, 4/5 janvier
const dashed = rangeReader(
  new RegExp(`(?<![\\d/.-])(\\d{1,2})\\s*(?:-|/|au)\\s*${N}\\s+${MONTH}`, 'gu'),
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
// right after a weekday or right before a clock (« le 3/2 », « mardi 5/1 », « 5/1 14h »), a dash
// after « le » only (« le 5-01 »). After a weekday such a date is its date only when it falls on
// that weekday; never before a unit (« footing samedi 7.5 km »). The common fractions are dates
// after « le » only (« prendre 1/2 à 20h »), and a line that notes a blood pressure holds none
// (« tension 13/8 »)
const IN_FIGURES = /(?<![\d/.:,-]|\dh)(\d{1,2})([/.-])(\d{1,2})(?!\d)(?![/.:-]\d)/gu
const AFTER_LE = /(?<![a-z])le\s+$/u
const AFTER_WEEKDAY = new RegExp(`(?<![a-z])(${FULL}|${Arr.join(SHORT, '|')})\\.?\\s+$`, 'u')
const FRACTIONS = ['1/2', '1/3', '2/3', '1/4', '3/4', '7/7']
const MEASURE = /(?<![a-z])(?:tension(?![a-z])|ta\s+\d)/u
const BEFORE_A_UNIT = /^\s*(?:kms?|m|kg|g|l|h|min|mn|€|euros?|%)(?![a-z])/u
const beforeAClock = (rest: string) => {
  const gap = /^\s+(?:a\s+)?/u.exec(rest)
  return gap !== null && Option.isSome(clockAt(Str.slice(rest, gap[0].length)))
}
const weekdayNamed = (name = '') =>
  Arr.contains(WEEKDAYS, name) ? indexOf(WEEKDAYS, name) : indexOf(SHORT, name)
const inFigures: Reader = (text, said) =>
  MEASURE.test(text)
    ? []
    : Arr.filterMap(all(IN_FIGURES, text), (found): Result.Result<Named, void> => {
        const [whole, written = '', mark, monthWritten = ''] = found
        const { start, end } = placeOf(found)
        const before = Str.slice(text, 0, start)
        const rest = Str.slice(text, end)
        const afterLe = AFTER_LE.test(before)
        const weekday = AFTER_WEEKDAY.exec(before)
        const twoFigures = mark === '/' && written.length === 2 && monthWritten.length === 2
        const fraction = Arr.contains(FRACTIONS, whole)
        const placed = afterLe || weekday !== null || beforeAClock(rest)
        // A dash joins a date after « le » only: « rdv le 5-01 à 9h »
        if ((fraction && !afterLe) || (!placed && !twoFigures) || (mark === '-' && !afterLe)) {
          return Result.failVoid
        }
        if (!twoFigures && BEFORE_A_UNIT.test(rest)) {
          return Result.failVoid
        }
        const day = Number(written)
        const month = Number(monthWritten)
        if (!exists(month, day)) {
          return afterLe ? Result.succeed(named(found, DATE, null)) : Result.failVoid
        }
        const date = withoutYear(said, month, day, isBefore(text, start))
        const offWeekday =
          !twoFigures &&
          weekday !== null &&
          (date === null || weekdayOf(date) !== weekdayNamed(weekday[1]))
        return offWeekday ? Result.failVoid : Result.succeed(named(found, DATE, date))
      })

// What comes back: « chaque … », « tous les … », a weekday in the plural, « du lundi au vendredi »
const RETURNING = new RegExp(
  `(?<![a-z])(?:(?:chaque|tous\\s+les|toutes\\s+les)\\s+(?:\\d+\\s+)?[a-z-]+|(?:${FULL})s(?![a-z])|du\\s+(?:${FULL})\\s+au\\s+(?:${FULL})(?![a-z]))`,
  'gu'
)
const returning: Reader = (text) =>
  Arr.map(all(RETURNING, text), (found) => named(found, DATE, null))

// ce week-end (today on a Saturday or a Sunday), le week-end prochain (never today); a note drops
// the article before « prochain » and « dernier »
const WEEKEND = /(?<![a-z])(?:(ce|le)\s+)?(?:week[- ]?end|we)(?:\s+(prochain|dernier))?(?![a-z])/gu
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
    if (which !== 'ce') {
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

// cette semaine (today), la semaine prochaine (its Monday), la semaine dernière, with or without
// their article
const WEEK = /(?<![a-z])(?:(la|cette)\s+)?semaine(?:\s+(prochaine|derniere))?(?![a-z])/gu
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

// le mois prochain (its 1st), fin du mois (« fin de mois »), fin du mois prochain, ce mois-ci, le
// mois dernier; a note drops the article. Not before a month's name: « fin du mois de mars » is
// March's (namedMonths)
const MONTH_AROUND = new RegExp(
  `(?<![a-z])(?:(fin)\\s+)?(?:(le|du|de|ce)\\s+)?mois(?:(-ci)|\\s+(prochain|dernier))?(?![a-z])(?!\\s+(?:de\\s+|d')${MONTH})`,
  'gu'
)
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

// fin de l'année (« fin d'année »), l'an dernier
const YEAR_AROUND =
  /(?<![a-z])(?:(fin)\s+(?:de\s+)?)?(?:l'an|l'annee|cette\s+annee|d'annee)(?:\s+(prochaine?|derniere?))?(?![a-z])/gu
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
// without their year, « du mois de » or not (« fin du mois de mars »); « courant », « avant »,
// « d'ici », « dès », « pour », « jusqu'en » and « au mois de » say its 1st as « en » does. What
// runs is today: « en décembre » said in December, « début mai » until the 10th, « mi-janvier »
// from the 15th to the 20th
type Part = 'en' | 'debut' | 'mi' | 'fin'
const PARTS: Readonly<Record<string, Part>> = { debut: 'debut', mi: 'mi', fin: 'fin' }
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
  `(?<![a-z])(en|jusqu'en|debut|mi|fin|courant|avant|d'ici|des|pour|au(?=\\s+mois))(?:(?:\\s+du)?\\s+mois)?(?:\\s+|-)(?:de\\s+|d')?${MONTH}(?:\\s+(\\d{4})(?!\\d))?`,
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
  /(?<![a-z])(apres[- ]demain|avant[- ]hier|demain|hier|aujourd(?:'|\s)?hui|ajd|c(?:e|et|ette)\s+(?:soir|matin|midi|apres[- ]midi|aprem))(?![a-z])/gu
const relatives: Reader = (text, said) =>
  Arr.map(all(RELATIVE, text), (found) => {
    const word = found[1] ?? ''
    if (Str.endsWith('hier')(word)) {
      return named(found, DATE, null)
    }
    if (Str.endsWith('demain')(word)) {
      return named(found, DATE, addDays(said.evening, Str.startsWith('apres')(word) ? 2 : 1))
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
// dernier (behind), samedi en huit, mardi 12; « ven. » and its like only before a clock, a date or
// the number that is their date (« sam 26 »)
const WEEKDAY_NAME = new RegExp(
  `(?<![a-z])(?:(cet?)\\s+)?(${FULL})(?![a-z])(?:\\s+(prochain|dernier)(?!\\s+(?:delai|jour|carat))(?![a-z]))?(?:\\s+en\\s+(huit|8|quinze|15)(?![a-z\\d]))?`,
  'gu'
)
const WORDS_TOO = ['sam', 'mer', 'jeu']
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
        : nextWeekday(said.evening, weekday)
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
    const { start, end } = placeOf(found)
    const gap = /^\s+(?:a\s+)?/u.exec(Str.slice(text, end))
    const next = gap === null ? '' : Str.slice(text, end + gap[0].length)
    const weekday = indexOf(SHORT, found[1])
    // « sam », « mer » and « jeu » are words too: without their full stop, never before « à »
    const aWord =
      Arr.contains(WORDS_TOO, found[1]) &&
      !Str.endsWith('.')(found[0]) &&
      /a\s+$/u.test(gap?.[0] ?? '')
    if (aWord) {
      return Result.failVoid
    }
    const day = nextWeekday(said.evening, weekday)
    const dated = datedWeekday(text, end, said, weekday, day)
    if (Option.isSome(dated)) {
      return Result.succeed({ start, end: dated.value.end, rank: DATE, day: dated.value.day })
    }
    // A date read before this one is masked with #
    return gap !== null && (Str.startsWith('#')(next) || Option.isSome(clockAt(next)))
      ? Result.succeed({ ...named(found, WEEKDAY, day), weekday })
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
// What says a move: « décalé(e)(s) », « décale », « décaler », « reporté », « repoussé »,
// « déplacé », « avancé » (not « en avance », « d'avance »)
const MOVE = `(?<![a-z])(?<!en\\s+|d')(?:decal|report|repouss|deplac|avanc)(?:e|ee|es|ees|er|ez)?(?![a-z])`
export const MOVED = new RegExp(MOVE, 'u')
const AFTER_A_MOVE = new RegExp(`${MOVE}\\s+$`, 'u')
const BESIDE_A_PLACE = /(?<![a-z])(?:devant|derriere|a\s+cote|en\s+face)\s+$/u
const WEEK_OF = /(?<![a-z])semaine\s+$/u

const dayNumbers: Reader = (text, said) =>
  Arr.filterMap(all(NTH, text), (found): Result.Result<Named, void> => {
    const [, word = '', figures, er, premier] = found
    const n = premier === undefined ? Number(figures) : 1
    const written = premier ?? `${figures}${er ?? ''}`
    const numberAt = placeOf(found).end - written.length
    const rest = Str.slice(text, placeOf(found).end)
    // « premier » is a day before « du mois » (before a month it is read already)
    const isDayAt =
      premier === undefined ? isDayNumber(text, numberAt, written) : /^\s+du\s+mois/u.test(rest)
    const before = Str.slice(text, 0, placeOf(found).start)
    // « au N » alone is a place, a day right before a clock or right after a move; « le N » after
    // « devant » and its like is a place
    const place =
      (word === 'au' && !beforeAClock(rest) && !AFTER_A_MOVE.test(before)) ||
      (word === 'le' && BESIDE_A_PLACE.test(before))
    if (!isDayAt || n < 1 || n > 31 || place) {
      return Result.failVoid
    }
    // « du N » is the nearest, behind or ahead, save « semaine du N », the next
    const day =
      word === 'du' && !WEEK_OF.test(before)
        ? nearest(said.today, n)
        : Option.getOrNull(Arr.head(nextDaysN(said.today, n)))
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

// What is read is masked: with « # » a day, which a short weekday may stand before, with « _ »
// what is no day
const masked =
  (mark: string) =>
  (text: string, { start, end }: { readonly start: number; readonly end: number }) =>
    `${Str.slice(text, 0, start)}${Str.repeat(end - start)(mark)}${Str.slice(text, end)}`

// The name of a street is no day, nor one named: « garée rue du 4 septembre »
const STREET = new RegExp(
  `(?<![a-z])(?:rue|avenue|av|boulevard|bd|place|quai|square|metro|station|arret)\\.?\\s+du\\s+(?:\\d{1,2}(?:er)?|premier)\\s+${MONTH}(?:\\s+\\d{4}(?!\\d))?`,
  'gu'
)
const withoutStreets = (text: string) =>
  Arr.reduce(Arr.map(all(STREET, text), placeOf), text, masked('_'))

// Whatever follows « depuis » is behind, and what follows « au lieu de » is not due
const SINCE = /(?<![a-z])depuis(?:\s+(?:le|la|du|de|l'))*\s*$/u
const INSTEAD = /(?<![a-z])au\s+lieu\s+(?:de\s+|du\s+|d')(?:la\s+|le\s+|l')?$/u

// Every day the line names, in the order written
export const namedIn = (said: Said): ReadonlyArray<Named> => {
  const { found } = Arr.reduce(
    READERS,
    { text: withoutStreets(said.text), found: Arr.empty<Named>() },
    ({ text, found: before }, read) => {
      const more = read(text, said)
      return { text: Arr.reduce(more, text, masked('#')), found: [...before, ...more] }
    }
  )
  return Arr.map(
    Arr.sort(
      found,
      Order.mapInput(Order.Number, (day: Named) => day.start)
    ),
    (day) => {
      const before = Str.slice(said.text, 0, day.start)
      return SINCE.test(before) || INSTEAD.test(before) ? { ...day, day: null } : day
    }
  )
}
