// How the pages write numbers, durations, paces, days and sports (French, Paris time)
import { Array as Arr, DateTime, Option, String as Str, pipe } from 'effect'

import { addDays } from './days.ts'

// The thousands separator is a narrow no-break space in every ICU we know of, but not in all of
// them: one character for all, so that the server's HTML and the browser's render agree. A minus is
// the sign, as wide as a plus, never the hyphen, and nothing before a zero
export const fmt = (value: number | null | undefined, digits = 0) =>
  value === null || value === undefined
    ? '–'
    : pipe(
        value.toLocaleString('fr-FR', { maximumFractionDigits: digits, signDisplay: 'negative' }),
        Str.replaceAll(/[\u00A0\u202F]/gu, '\u202F'),
        Str.replace('-', '−')
      )

// +0,2, −1, 0: a change, its rise marked too
export const signed = (value: number, digits = 0) => `${value > 0 ? '+' : ''}${fmt(value, digits)}`

// −48 %, +3,5 %: a small one keeps its tenth
export const percentSaid = (percent: number, signed: boolean) => {
  const size = Math.abs(percent)
  const sign = percent < 0 ? '−' : '+'
  return `${signed ? sign : ''}${fmt(size, size < 10 ? 1 : 0)}\u00A0%`
}

// Names as said in a sentence: « Withings », « Withings et Strava », « Withings, Strava et Yazio »
export const namesSaid = (names: ReadonlyArray<string>, link = 'et') =>
  Arr.matchRight(names, {
    onEmpty: () => '',
    onNonEmpty: (init, last) =>
      init.length === 0 ? last : `${Arr.join(init, ', ')} ${link} ${last}`,
  })

// A count and its word, with an s past one
export const plural = (count: number, word: string) =>
  `${fmt(count)} ${word}${count > 1 ? 's' : ''}`

// 2 h 05, from seconds
export const hours = (seconds: number | null | undefined) => {
  if (seconds === null || seconds === undefined) {
    return '–'
  }
  const minutes = Math.round(seconds / 60)
  return `${Math.floor(minutes / 60)} h ${Str.padStart(String(minutes % 60), 2, '0')}`
}

// « 9 h 05 », « 45 g », « 3 sur 10 », « 58 à 70 », « 9 × 4 min », « 11 avril », « d’habitude 64 »,
// « niveau 3 », « par côté »: a figure kept on one line in a sentence, with its unit, its month or what
// it is held against
export const unbroken = (text: string) =>
  pipe(
    text,
    Str.replaceAll(
      /(\d) (h|kcal|kg|mg|g|min|km|ms|m|s|bpm|%|fois|jours?|nuits?|semaines?|mois|ans?)(?!\p{L})/gu,
      '$1\u00A0$2'
    ),
    Str.replaceAll(
      /(\d|1er) (?=(?:janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)\p{L}*)/gu,
      '$1\u00A0'
    ),
    Str.replaceAll(/(\d\u00A0h) (\d\d)(?!\d)/gu, '$1\u00A0$2'),
    Str.replaceAll(/(\d) (à|sur|×) (?=\d)/gu, '$1\u00A0$2\u00A0'),
    Str.replaceAll(/(d’habitude|niveau|fois sur) (?=\d)/gu, '$1\u00A0'),
    Str.replaceAll(/par (?=côté)/gu, 'par\u00A0')
  )

// 1:02:05 or 42:05, from seconds
export const duration = (seconds: number | null | undefined) => {
  if (seconds === null || seconds === undefined) {
    return '–'
  }
  const whole = Math.round(seconds)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = Str.padStart(String(whole % 60), 2, '0')
  return h > 0 ? `${h}:${Str.padStart(String(m), 2, '0')}:${s}` : `${m}:${s}`
}

// 5:12, from seconds per km
export const pace = (seconds: number | null | undefined) =>
  seconds === null || seconds === undefined || seconds <= 0 ? '–' : duration(seconds)

// 23:40, from minutes from noon (see days.ts parisMinutesFromNoon)
export const clock = (minutes: number) => {
  const wrapped = (((Math.round(minutes) + 720) % 1440) + 1440) % 1440
  return `${Str.padStart(String(Math.floor(wrapped / 60)), 2, '0')}:${Str.padStart(String(wrapped % 60), 2, '0')}`
}

// A day written in French, the first of a month as it is said (1er mai); one that is no date reads
// "Invalid Date", as a Date's own writing does
const written = (options: Intl.DateTimeFormatOptions) => {
  const format = DateTime.formatIntl(
    new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' })
  )
  return (day: string) =>
    Option.match(DateTime.make(`${day}T12:00:00Z`), {
      onNone: () => 'Invalid Date',
      onSome: (date) => pipe(format(date), Str.replace(/(?<=^| )1(?= \p{L})/u, '1er')),
    })
}

// mar. 28 oct.
export const dayLabel = written({ weekday: 'short', day: 'numeric', month: 'short' })

// mardi 28 octobre
export const longDay = written({ weekday: 'long', day: 'numeric', month: 'long' })

// 28 octobre 2026
export const fullDate = written({ day: 'numeric', month: 'long', year: 'numeric' })

// L, a Monday's letter
export const dayLetter = written({ weekday: 'narrow' })

// 3 mai
export const shortDate = written({ day: 'numeric', month: 'long' })

// 15 févr.
export const dayMonth = written({ day: 'numeric', month: 'short' })

// 3 janv. 2027
export const dayMonthYear = written({ day: 'numeric', month: 'short', year: 'numeric' })

// mai
export const monthName = written({ month: 'long' })

// mardi
export const weekdayName = written({ weekday: 'long' })

// A day as `write` writes it, with its year when that is not today's: 3 mai 2025
export const withYear = (write: (day: string) => string, day: string, today: string) =>
  Str.slice(day, 0, 4) === Str.slice(today, 0, 4)
    ? write(day)
    : `${write(day)} ${Str.slice(day, 0, 4)}`

// « hier », « aujourd’hui », « demain », null for any other day
export const nearDay = (day: string, today: string) => {
  if (day === today) {
    return 'aujourd’hui'
  }
  if (day === addDays(today, 1)) {
    return 'demain'
  }
  return day === addDays(today, -1) ? 'hier' : null
}

// « hier », « demain », else « le 3 mai », « le 3 mai 2025 »
export const onDay = (day: string, today: string) =>
  nearDay(day, today) ?? `le ${withYear(shortDate, day, today)}`

// A day as said: « hier », « avant-hier », else « jeudi 24 décembre » (its year when not this one)
export const dayWords = (day: string, today: string) =>
  nearDay(day, today) ?? (day === addDays(today, -2) ? 'avant-hier' : withYear(longDay, day, today))

// From a day to another as `write` writes them, what both share said once: « du 13 au 19 décembre »,
// « du lundi 4 au vendredi 8 janvier 2027 », « du 28 décembre au 3 janvier 2027 »
export const spanWords = (
  write: (day: string) => string,
  from: string,
  to: string,
  today: string
) => {
  const share = (length: number) => Str.slice(from, 0, length) === Str.slice(to, 0, length)
  const first = share(4) ? write(from) : withYear(write, from, today)
  // « lundi 4 », « lun. 14 », « 1er »: without its month when the second day says it
  const start = share(7) ? Str.replace(/ \p{L}+\.?$/u, '')(first) : first
  return `du ${start} au ${withYear(write, to, today)}`
}

const NUMBERS = [
  'zéro',
  'une',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
]

// « une », « trois »: a count of feminine things in words, up to ten
export const numberWord = (count: number): string | undefined => NUMBERS[count]

// A name or a title inside a sentence, its marks kept to it
export const quoted = (name: string) => `«\u00A0${name}\u00A0»`

// Whether a phrase starts with a vowel, accented or not: « que », « de » and « ta » elide before it
export const vowelFirst = (phrase: string) => /^[aeiouy]/iu.test(Str.normalize('NFD')(phrase))

// « de 12 min », « d’une heure », « d’hier »: « de » elides before a vowel and the mute h of « hier »
export const ofWords = (phrase: string) =>
  vowelFirst(phrase) || Str.startsWith('hier')(phrase) ? `d’${phrase}` : `de ${phrase}`

// « 14 h », « 9 h 30 », from 14:00 and 09:30: a clock as it is said in a sentence, kept on one line
export const clockSaid = (clock: string) => {
  const [hour, minute] = Str.split(clock, ':')
  const said = `${Str.replace(/^0(?=\d)/u, '')(hour)}\u00A0h`
  return minute === undefined || minute === '00' ? said : `${said}\u00A0${minute}`
}

// A stored local time (YYYY-MM-DDTHH:MM:SS) as 08:47
export const localTime = (local: string) => Str.slice(local, 11, 16)

const SPORTS: Record<string, string> = {
  running: 'Course à pied',
  trail_running: 'Trail',
  treadmill_running: 'Tapis',
  track_running: 'Piste',
  cycling: 'Vélo',
  road_biking: 'Vélo route',
  mountain_biking: 'VTT',
  gravel_cycling: 'Gravel',
  indoor_cycling: 'Home trainer',
  strength_training: 'Renfo',
  hiit: 'HIIT',
  indoor_cardio: 'Cardio',
  elliptical: 'Elliptique',
  hiking: 'Rando',
  walking: 'Marche',
  indoor_climbing: 'Escalade',
  bouldering: 'Bloc',
  lap_swimming: 'Natation',
  open_water_swimming: 'Eau libre',
  yoga: 'Yoga',
  breathwork: 'Respiration',
  meditation: 'Méditation',
}
export const sport = (key: string) => SPORTS[key] ?? Str.capitalize(Str.replaceAll(key, '_', ' '))

// The same inside a sentence, « une séance de renfo »; an acronym keeps its capitals
export const sportSaid = (key: string) => {
  const name = sport(key)
  return name === Str.toUpperCase(name) ? name : Str.toLowerCase(name)
}

// A session's name without the day its plan put in the middle, which the page says already:
// « Renfo A - sam 26/12 - Lourd et lent » is « Renfo A · Lourd et lent »
export const sessionName = (name: string) =>
  pipe(
    name,
    Str.replace(/ - (?:lun|mar|mer|jeu|ven|sam|dim)\.? \d{1,2}\/\d{1,2}(?= - |$)/u, ''),
    Str.replaceAll(' - ', ' · ')
  )

// Garmin's HRV status in words, agreeing with « statut »; a dash for none or an unknown one
const HRV_STATUS: Record<string, string> = {
  BALANCED: 'équilibré',
  UNBALANCED: 'déséquilibré',
  LOW: 'bas',
  POOR: 'faible',
}
export const hrvStatus = (code: string | null | undefined): string => {
  const word = HRV_STATUS[code ?? '']
  return word === undefined ? '–' : `statut ${word}`
}
