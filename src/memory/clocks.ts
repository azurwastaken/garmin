import { Array as Arr, Option, String as Str, pipe } from 'effect'

// The clocks a line says, in figures (« 14h30 », « 9h moins le quart ») or in words (« ce soir »,
// « midi »), each where it stands, without I/O (RULES « Memory »). Which day each belongs to is
// due.ts's to say.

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

export interface Clock {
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
export const clockAt = (text: string) =>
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
export const clocksIn = (text: string, days: ReadonlyArray<Span>): ReadonlyArray<Clock> => {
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
