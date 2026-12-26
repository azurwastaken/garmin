import { Array as Arr, Option, String as Str } from 'effect'

import { addDays } from '../../days.ts'
import { fmt, longDay, withYear } from '../../format.ts'
import type { Due } from '../../memory/due.ts'
import type { Thing, Things } from '../../memory/thing.ts'

import type { Shelf, ShelfKey } from './shelves.ts'

// What the memory's rows and its box say of a date, in French

const at = (said: string, due: Due) => (due.clock === null ? said : `${said} à ${due.clock}`)

// « mardi », out of « mardi 29 décembre »
const weekday = (day: string) => Arr.headNonEmpty(Str.split(longDay(day), ' '))

// A row's date: hier, aujourd’hui, demain, else the day in full (its year when not this one)
export const whenWords = (due: Due, today: string) => {
  const near: Readonly<Record<string, string>> = {
    [addDays(today, -1)]: 'hier',
    [today]: 'aujourd’hui',
    [addDays(today, 1)]: 'demain',
  }
  return at(near[due.day] ?? withYear(longDay, due.day, today), due)
}

// A date kept, in full: « vendredi 25 décembre à 14:00 », or « sans date »
export const dueWords = (due: Due | null, today: string) =>
  due === null ? 'sans date' : at(withYear(longDay, due.day, today), due)

// What the box says back once it kept: what was understood in full, so a wrong date is seen
export const keptWords = (kept: ReadonlyArray<Thing>, today: string) => {
  const [thing] = kept
  if (kept.length > 1 || thing === undefined) {
    return `${kept.length} choses gardées.`
  }
  return thing.due === null ? 'Gardé, sans date.' : `Gardé pour le ${dueWords(thing.due, today)}.`
}

// « 14 h », « 9 h 30 »: a clock as it is said in a sentence, kept on one line
export const clockSaid = (clock: string) => {
  const [hour, minute] = Str.split(clock, ':')
  const said = `${Str.replace(/^0(?=\d)/u, '')(hour)}\u00A0h`
  return minute === undefined || minute === '00' ? said : `${said}\u00A0${minute}`
}

// A row's moment, its shelf's title saying the rest: « 19:00 » today, « mardi à 14:00 » within
// the week, the day in full later and when late; null when the shelf says it all
export const rowWhen = (due: Due | null, today: string, shelf: ShelfKey | 'done') => {
  if (due === null) {
    return null
  }
  switch (shelf) {
    case 'today':
    case 'tomorrow': {
      return due.clock
    }
    case 'week': {
      return at(weekday(due.day), due)
    }
    case 'late':
    case 'later':
    case 'done':
    case 'undated': {
      return whenWords(due, today)
    }
  }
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

// « une », « trois », « 12 »: a count of things in words while it is short
const counted = (count: number) => NUMBERS[count] ?? fmt(count)
const things = (count: number) => `${counted(count)} ${count > 1 ? 'choses' : 'chose'}`
const sentence = (text: string) => `${Str.toUpperCase(Str.slice(text, 0, 1))}${Str.slice(text, 1)}.`

// « à 19 h » for one, « , la première à 19 h » for several, nothing without a clock
const firstAt = (open: Things) => {
  const clock = Arr.findFirst(open, (thing) => (thing.due?.clock ?? null) !== null).pipe(
    Option.flatMapNullishOr((thing) => thing.due?.clock)
  )
  return Option.match(clock, {
    onNone: () => '',
    onSome: (found) =>
      open.length === 1 ? ` à ${clockSaid(found)}` : `, la première à ${clockSaid(found)}`,
  })
}

// What waits, in one or two sentences, for the page's lead: what is late, then today, else
// tomorrow, else the next one, else what is kept without a date. Done things count for nothing
export const memoryLead = (shelves: ReadonlyArray<Shelf>, today: string) => {
  const open = (key: ShelfKey) =>
    Arr.filter(
      Arr.findFirst(shelves, (shelf) => shelf.key === key).pipe(
        Option.match({ onNone: () => [], onSome: (shelf) => shelf.things })
      ),
      (thing) => thing.done === null
    )
  const late = open('late')
  const due = open('today')
  const tomorrow = open('tomorrow')
  const next = Arr.head([...open('week'), ...open('later')])
  const undated = open('undated')
  if (late.length > 0) {
    return due.length === 0
      ? sentence(`${things(late.length)} en retard, rien d’autre aujourd’hui`)
      : sentence(
          `${things(late.length)} en retard, et ${counted(due.length)} aujourd’hui${firstAt(due)}`
        )
  }
  if (due.length > 0) {
    return sentence(`${things(due.length)} aujourd’hui${firstAt(due)}`)
  }
  if (tomorrow.length > 0) {
    return `Rien aujourd’hui. ${sentence(`demain, ${things(tomorrow.length)}${firstAt(tomorrow)}`)}`
  }
  if (Option.isSome(next) && next.value.due !== null) {
    const { day, clock } = next.value.due
    const when = withYear(longDay, day, today)
    return `Rien aujourd’hui ni demain. ${sentence(`la prochaine, ${clock === null ? when : `${when} à ${clockSaid(clock)}`}`)}`
  }
  return undated.length > 0
    ? `Rien de daté. ${sentence(`tu gardes ${things(undated.length)} sans date`)}`
    : 'Rien à retenir pour l’instant.'
}
