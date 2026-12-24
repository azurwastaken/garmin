import {
  Array as Arr,
  DateTime,
  Option,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from 'effect'

import { ClockSchema } from '../caffeine/intake.ts'
import { addDays, isDay, monthEnd, parisWall } from '../days.ts'
import { StatusDay } from '../morning/status.ts'
import { fold } from '../words.ts'

// The day, and the clock when one is said, of a thing to remember, read out of what the user
// wrote in French, without I/O. Nothing is guessed: a sentence with no date stays undated, and the
// page says back what was understood. Neither Effect nor Intl parses a French date.

export const DueJson = Schema.Struct({ day: StatusDay, clock: Schema.NullOr(ClockSchema) })
export type Due = typeof DueJson.Type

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
const MONTH = Arr.join(
  Arr.map(MONTHS, ([name]) => name),
  '|'
)
const monthNumber = (name: string) =>
  Option.getOrElse(
    Option.map(
      Arr.findFirst(MONTHS, ([word]) => word === name),
      ([, month]) => month
    ),
    () => 0
  )

// Sunday first, as DateTime's weekDay counts them
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']

// Read as numbers after « dans » only: « samedi une lessive » is no day
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
}

// The words of the day and their clocks; « après-midi » is read before « midi »
const DAY_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/apres[- ]midi(?![a-z])/u, '14:00'],
  [/(?<![a-z-])midi(?![a-z])/u, '12:00'],
  [/(?<![a-z])matin(?![a-z])/u, '09:00'],
  [/(?<![a-z])soir(?![a-z])/u, '20:00'],
]

// 14h, 14 h 30, 14 heures, 14:30
const CLOCK =
  /(?<![\d/])(\d{1,2})(?:\s?(?:heures?|h)(?:\s?([0-5]\d))?(?![a-z\d])|:([0-5]\d)(?!\d))/u
// What a number before it is no day: a unit
const UNIT = /^\s*(?:km|kg|min|euros?|m|g|l|€|%)(?![a-z])/u
// What makes a clock without a day count: « à 9h », « vers midi », « avant 18h »
const ANCHORED = /(?:^|[^a-z])(?:a|vers|avant)\s+$/u

const pad = (value: number) => Str.padStart(String(value), 2, '0')
const dayOf = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`
const yearOf = (day: string) => Number(Str.slice(day, 0, 4))
const monthOf = (day: string) => Number(Str.slice(day, 5, 7))
const weekdayOf = (day: string) =>
  DateTime.getPartUtc(DateTime.makeUnsafe(`${day}T00:00:00Z`), 'weekDay')

// A real day on or after today, else none
const ahead = (day: string, today: string) => isDay(day) && day >= today

// The first month from today's, `months` later, as its first day
const monthAfter = (today: string, months: number) => {
  const index = yearOf(today) * 12 + monthOf(today) - 1 + months
  return dayOf(Math.floor(index / 12), (index % 12) + 1, 1)
}

// A month added keeps its day, or takes the month's last one
const addMonths = (today: string, months: number) => {
  const month = monthAfter(today, months)
  const last = monthEnd(month)
  const day = Math.min(Number(Str.slice(today, 8, 10)), Number(Str.slice(last, 8, 10)))
  return `${Str.slice(month, 0, 8)}${pad(day)}`
}

// The next days N there are, today included (« le 30 » said on 31 January is 30 March), the
// first two
const nextDaysN = (today: string, n: number) =>
  pipe(
    Arr.makeBy(4, (months) => `${Str.slice(monthAfter(today, months), 0, 8)}${pad(n)}`),
    Arr.filter((day) => ahead(day, today)),
    Arr.take(2)
  )

// A date without a year: the next one there is, today included (29 February waits for its year)
const nextDate = (today: string, month: number, day: number) =>
  Arr.findFirst(
    Arr.makeBy(9, (years) => dayOf(yearOf(today) + years, month, day)),
    (date) => ahead(date, today)
  )

// A clock at the start of `text`, if it is one
const clockAt = (text: string) =>
  pipe(
    Option.fromNullishOr(CLOCK.exec(text)),
    Option.filter((found) => found.index === 0 && Number(found[1]) <= 23),
    Option.map((found) => ({ hour: Number(found[1]), minute: Number(found[2] ?? found[3] ?? 0) }))
  )

// What comes after a number says it is no day: a unit, or another number that is no clock
// (« rappeler le 06 12 34 56 78 » is a phone)
const endsADay = (rest: string) => {
  if (UNIT.test(rest) || /^[/:\d]/u.test(rest)) {
    return false
  }
  const space = /^\s+(?=\d)/u.exec(rest)
  return space === null || Option.isSome(clockAt(Str.slice(rest, space[0].length)))
}

// The number at `index` of `text`, written `written` (« 12 », « 1er »), is a day: no clock
// starts there, and what follows lets it be one
const isDayNumber = (text: string, index: number, written: string) =>
  Option.isNone(clockAt(Str.slice(text, index))) &&
  endsADay(Str.slice(text, index + written.length))

const match = (pattern: RegExp, text: string) => Option.fromNullishOr(pattern.exec(text))
const monthPattern = (before: string, after: string) =>
  new RegExp(`${before}(\\d{1,2})(?:er)?\\s+(${MONTH})${after}`, 'u')

// 03/02/2027, 3 février 2027
const fullDate = (text: string) =>
  pipe(
    match(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/u, text),
    Option.map(([, day, month, year]) => dayOf(Number(year), Number(month), Number(day))),
    Option.orElse(() =>
      Option.map(
        match(monthPattern('(?<!\\d)', '\\.?\\s+(\\d{4})(?!\\d)'), text),
        ([, day, month, year]) => dayOf(Number(year), monthNumber(month ?? ''), Number(day))
      )
    ),
    Option.filter(isDay)
  )

// 12 janvier, 1er mars, 12 fév.; le 3/2, 12/01 (two figures on each side without « le »: « 1/2
// comprimé » is none)
const dateWithoutYear = (text: string, today: string) =>
  pipe(
    match(monthPattern('(?<!\\d)', '(?![a-z])'), text),
    Option.flatMap(([, day, month]) => nextDate(today, monthNumber(month ?? ''), Number(day))),
    Option.orElse(() =>
      Option.flatMap(
        match(/(?:(?<![a-z])le\s+(\d{1,2})\/(\d{1,2})|(?<![\d/])(\d{2})\/(\d{2}))(?![\d/])/u, text),
        ([, leDay, leMonth, day, month]) =>
          nextDate(today, Number(leMonth ?? month), Number(leDay ?? day))
      )
    )
  )

const DANS = new RegExp(
  `(?<![a-z])dans\\s+(\\d{1,3}|${Arr.join(Rec.keys(NUMBER_WORDS), '|')})\\s+(jours?|semaines?|mois)(?![a-z])`,
  'u'
)

// dans 3 jours, dans une semaine, dans deux mois
const inSome = (text: string, today: string) =>
  Option.map(match(DANS, text), ([, count = '', unit = '']) => {
    const n = NUMBER_WORDS[count] ?? Number(count)
    if (unit === 'mois') {
      return addMonths(today, n)
    }
    return addDays(today, Str.startsWith('semaine')(unit) ? n * 7 : n)
  })

// le 5, le 1er, le 28 14h
const theNth = (text: string, today: string) =>
  pipe(
    match(/(?<![a-z])le(\s+)((\d{1,2})(?:er)?)(?![a-z])/u, text),
    Option.filter((found) =>
      isDayNumber(text, found.index + 2 + (found[1] ?? '').length, found[2] ?? '')
    ),
    Option.flatMap((found) => Arr.head(nextDaysN(today, Number(found[3]))))
  )

// aujourd'hui, demain, après-demain, ce soir
const relative = (text: string, today: string) => {
  if (/apres[- ]demain(?![a-z])/u.test(text)) {
    return Option.some(addDays(today, 2))
  }
  if (/(?<![a-z])demain(?![a-z])/u.test(text)) {
    return Option.some(addDays(today, 1))
  }
  return /aujourd['’]hui|(?<![a-z])cet?\s+(?:soir|matin|midi|apres[- ]midi)(?![a-z])/u.test(text)
    ? Option.some(today)
    : Option.none()
}

const WEEKDAY = new RegExp(`(?<![a-z])(${Arr.join(WEEKDAYS, '|')})(?![a-z])`, 'u')

// « mardi 12 »: the number after the weekday, at `after`, when the next day 12 there is, or the
// one after, is that weekday
const datedWeekday = (text: string, after: number, today: string, named: number) =>
  pipe(
    match(/^(\s+)((\d{1,2})(?:er)?)/u, Str.slice(text, after)),
    Option.filter(([, space = '', written = '']) =>
      isDayNumber(text, after + space.length, written)
    ),
    Option.flatMap((found) =>
      Arr.findFirst(nextDaysN(today, Number(found[3])), (day) => weekdayOf(day) === named)
    )
  )

// mardi: the next one, never today
const weekday = (text: string, today: string) =>
  Option.map(match(WEEKDAY, text), (found) => {
    const named = Option.getOrElse(
      Arr.findFirstIndex(WEEKDAYS, (name) => name === found[1]),
      () => 0
    )
    const after = found.index + found[0].length
    return Option.getOrElse(datedWeekday(text, after, today, named), () =>
      addDays(today, ((named - weekdayOf(today) + 6) % 7) + 1)
    )
  })

// The day written, what is written first: a date over the weekday beside it
const dayIn = (text: string, today: string) =>
  pipe(
    fullDate(text),
    Option.orElse(() => dateWithoutYear(text, today)),
    Option.orElse(() => inSome(text, today)),
    Option.orElse(() => theNth(text, today)),
    Option.orElse(() => relative(text, today)),
    Option.orElse(() => weekday(text, today))
  )

interface ClockRead {
  readonly clock: string
  // Said with a word of the day (« soir »), not in figures
  readonly word: boolean
  // After « à », « vers » or « avant »: a clock that counts without a day
  readonly anchored: boolean
}

const anchoredAt = (text: string, index: number) => ANCHORED.test(Str.slice(text, 0, index))
const CLOCKS = new RegExp(CLOCK.source, 'gu')

// A clock in figures wins over the word of the day; before 12:00 with « soir » or « après-midi »
// it is 12 hours later (« 7h du soir » is 19:00)
const clockIn = (text: string): Option.Option<ClockRead> => {
  const later = /(?<![a-z])soir(?![a-z])|apres[- ]midi/u.test(text)
  return pipe(
    Arr.findFirst([...Str.matchAll(text, CLOCKS)], ({ index = 0 }) =>
      Option.map(clockAt(Str.slice(text, index)), ({ hour, minute }) => ({
        clock: `${pad(later && hour < 12 ? hour + 12 : hour)}:${pad(minute)}`,
        word: false,
        anchored: anchoredAt(text, index),
      }))
    ),
    Option.orElse(() =>
      Arr.findFirst(DAY_WORDS, ([pattern, clock]) =>
        Option.map(match(pattern, text), (found) => ({
          clock,
          word: true,
          anchored: anchoredAt(text, found.index),
        }))
      )
    )
  )
}

// The day and the clock read out of `text`, said at `at` (epoch ms) in Paris; null when it says
// none. A clock without a day counts only after « à », « vers » or « avant »: today, or tomorrow
// when it is past. A word of the day said of today whose clock is past (« ce soir » at 20:30)
// gives the day alone: the thing is not late the moment it is kept.
export const dueIn = (text: string, at: number): Due | null => {
  const now = parisWall(at)
  const folded = fold(text)
  const day = dayIn(folded, now.day)
  const clock = clockIn(folded)
  if (Option.isSome(day)) {
    if (Option.isNone(clock)) {
      return { day: day.value, clock: null }
    }
    const { clock: said, word } = clock.value
    const past = day.value === now.day && said < now.clock
    return { day: day.value, clock: past && word ? null : said }
  }
  if (Option.isSome(clock) && clock.value.anchored) {
    const { clock: said } = clock.value
    return { day: said < now.clock ? addDays(now.day, 1) : now.day, clock: said }
  }
  return null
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
