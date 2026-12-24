import { Array as Arr, Option, String as Str, pipe } from 'effect'

// The clocks a line says, in figures (« 14h30 », « 9h moins le quart ») or in words (« ce soir »,
// « midi »), each where it stands, without I/O. Which day each belongs to is due.ts's to say.

export const pad = (value: number) => Str.padStart(2, '0')(String(value))

export const all = (pattern: RegExp, text: string) => [...Str.matchAll(text, pattern)]
export const placeOf = ({ index = 0, 0: whole }: RegExpMatchArray) => ({
  start: index,
  end: index + whole.length,
})

// Where a day stands in the line: a clock inside one is not free
interface Span {
  readonly start: number
  readonly end: number
}

// 14h, 14 h 30, 14h30mn, 14 heures, 14:30, then « et demie », « et quart », « moins le quart »,
// « moins 10 »; a comma may touch it after a word (« demain,9h ») but not after a figure (« 37,2 »)
const CLOCK = `(\\d{1,2})(?:\\s?(?:heures?|h)(?:\\s?([0-5]\\d)(?:mn|min)?)?(?![a-z\\d])|:([0-5]\\d)(?![\\d:]))`
const FIGURE_CLOCK = new RegExp(`(?<![\\d/.:]|\\d,)${CLOCK}`, 'gu')
// A range of clocks: « de 9 à 10h », « entre 8h et 12h », « 8-12h », « 14h30/16h », « 9h à 12h »; its
// first figure goes without its « h » after « de » or « entre » and before a dash only, and « et »
// joins two clocks only after « entre » (« à 9h et 21h » is two); rangeClock checks the form
const CLOCK_RANGE = new RegExp(
  `(?<![a-z\\d/.:-]|\\d,)(?:(de|entre)\\s+)?(\\d{1,2})(\\s?(?:heures?|h)(?:\\s?([0-5]\\d))?|:([0-5]\\d))?` +
    `(\\s*[-/]\\s*|\\s+(?:a|et)\\s+)${CLOCK}`,
  'gu'
)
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
// midi », « avant 18h »; after « après » it counts while it is ahead
const ANCHORED = /(?<![a-z])(?:a|vers(?:\s+les)?|avant)\s+$/u
const AFTER = /(?<![a-z])apres\s+$/u
const AT = /(?<![a-z])a\s+$/u
// « soir » or « après-midi » right before or right after a clock under 12:00 makes it later
const LATER_BEFORE = /(?<![a-z])(?:soir|apres[- ]midi|aprem)\s+(?:a\s+|vers\s+)?$/u
const LATER_AFTER = /^\s+(?:du\s+|de\s+l'|l')?(?:soir|apres[- ]midi|aprem)(?![a-z])/u
const PART_AFTER = /^\s+(?:du\s+|de\s+l')(?:matin|soir|apres[- ]midi|aprem)(?![a-z])/u
// A whole hour before « de » and a bare word is how long: « 5h de route », not « 8h de la maison »
const OF_A_WORD = /^\s+de\s+(?!(?:la|le|les)(?![a-z])|l')[a-z]/u
// After « à », under 5 h before « de » is how far (« gîte à 2h de Paris »), and any hour is
// before a way to go (« 6h de marche »)
const OF = /^\s+(?:de(?![a-z])|d')/u
const TRAVEL = /^\s+(?:de\s+(?:route|marche|vol|train|voiture)|d'avion)(?![a-z])/u
// A pace is no clock: « allure 5:30/km »; nor what follows « depuis »: « fièvre depuis 8h »
const PACE = /^\s*\/\s*km(?![a-z])/u
const SINCE = /(?<![a-z])depuis\s+$/u
// What says a figure under 5 h is a clock, said before it: « réveil 4h30 demain matin »
// ... save how long before or after something: « décollage 6h40, être à l'aéroport 2h avant »
const RELATIVE_TO = /^\s+(?:avant|apres)(?![a-z])/u
const EARLY = /(?<![a-z])(?:reveil|lever|depart|decollage|partir|taxi|navette)(?![a-z])/u

// What a clock follows: « à », « vers » or « avant » (at), « après » (after), or none
type Anchor = 'at' | 'after' | null

export interface Clock {
  readonly start: number
  readonly end: number
  readonly clock: string
  // Said with a word of the day (« soir »), not in figures
  readonly word: boolean
  readonly anchor: Anchor
}

const clockText = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`

const anchorOf = (before: string): Anchor => {
  if (ANCHORED.test(before)) {
    return 'at'
  }
  return AFTER.test(before) ? 'after' : null
}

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
export const clockAt = (text: string) =>
  pipe(
    Option.fromNullishOr(new RegExp(FIGURE_CLOCK.source, 'u').exec(text)),
    Option.filter((found) => found.index === 0 && Number(found[1]) <= 23)
  )

// How long it takes or how far, not a clock: before a way to go; after « à », under 5 h before
// « de »; else, without « vers » or « avant », under 5 h (unless a « réveil » or its like is said
// before) or a whole hour before « de » and a bare word. « du matin » after keeps it a clock
const isHowLong = (hour: number, minute: string | undefined, before: string, rest: string) => {
  if (TRAVEL.test(rest) || PACE.test(rest)) {
    return true
  }
  if (PART_AFTER.test(rest)) {
    return false
  }
  if (AT.test(before)) {
    return hour < 5 && OF.test(rest)
  }
  if (ANCHORED.test(before)) {
    return false
  }
  return (
    (minute === undefined && OF_A_WORD.test(rest)) ||
    (hour < 5 && (!EARLY.test(before) || RELATIVE_TO.test(rest)))
  )
}

// The minutes of a clock in figures, later after « soir » or before « de l'après-midi »
const minutesOf = (hour: number, minute: string | undefined, before: string, rest: string) => {
  const later = hour < 12 && (LATER_BEFORE.test(before) || LATER_AFTER.test(rest))
  return (later ? hour + 12 : hour) * 60 + Number(minute ?? 0)
}

const figureClock = (text: string, found: RegExpMatchArray): Option.Option<Clock> => {
  const { start, end } = placeOf(found)
  const hour = Number(found[1])
  const minute = found[2] ?? found[3]
  const before = Str.slice(text, 0, start)
  const rest = Str.slice(text, end)
  if (hour > 23 || isHowLong(hour, minute, before, rest)) {
    return Option.none()
  }
  const { by, length } = modified(rest)
  const minutes = minutesOf(hour, minute, before, rest) + by
  return minutes < 0
    ? Option.none()
    : Option.some({
        start,
        end: end + length,
        clock: clockText(minutes),
        word: false,
        anchor: anchorOf(before),
      })
}

// A range of clocks is one clock, its beginning; it stands from its first figure to its last, so
// that the day nearest the whole is its day
const rangeClock = (text: string, found: RegExpMatchArray): Option.Option<Clock> => {
  const [whole, word, first = '', mark, afterH, afterColon, between = '', last] = found
  const { end } = placeOf(found)
  const start = placeOf(found).start + Option.getOrElse(Str.indexOf(first)(whole), () => 0)
  const hour = Number(first)
  const minute = afterH ?? afterColon
  const before = Str.slice(text, 0, placeOf(found).start)
  const rest = Str.slice(text, end)
  const said = Str.trim(between)
  const formed =
    said === '-' || word !== undefined || (mark !== undefined && (said === '/' || said === 'a'))
  if (!formed || hour > 23 || Number(last) > 23 || isHowLong(hour, minute, before, rest)) {
    return Option.none()
  }
  return Option.some({
    start,
    end,
    clock: clockText(minutesOf(hour, minute, before, rest)),
    word: false,
    anchor: anchorOf(before),
  })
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
    anchor: anchorOf(Str.slice(text, 0, start)),
  }
}

const overlaps = (a: Span) => (b: Span) => a.start < b.end && b.start < a.end

// The clocks of the line: the ranges, then the figures outside them, then the words of the day; a
// clock inside a day named is its own (« dans 2h ») or none
export const clocksIn = (text: string, days: ReadonlyArray<Span>): ReadonlyArray<Clock> => {
  const read = (
    pattern: RegExp,
    clock: (text: string, found: RegExpMatchArray) => Option.Option<Clock>
  ) => Arr.getSomes(Arr.map(all(pattern, text), (found) => clock(text, found)))
  const free = (clock: Clock) =>
    !Arr.some(days, overlaps(clock)) && !SINCE.test(Str.slice(text, 0, clock.start))
  const ranges = Arr.filter(read(CLOCK_RANGE, rangeClock), free)
  return [
    ...ranges,
    ...Arr.filter(
      read(FIGURE_CLOCK, figureClock),
      (clock) => free(clock) && !Arr.some(ranges, overlaps(clock))
    ),
    ...Arr.filter(
      Arr.map(all(WORD_CLOCK, text), (found) => wordClock(text, found)),
      (clock) => !SINCE.test(Str.slice(text, 0, clock.start))
    ),
  ]
}
