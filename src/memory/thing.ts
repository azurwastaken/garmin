import { Array as Arr, Option, Order, Result, Schema, String as Str, pipe } from 'effect'

import { freeInstants, instantOf, InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'
import { fmt } from '../format.ts'
import type { Changed } from '../json-files.ts'
import { Text } from '../nutrition/plan.ts'
import { fold, words } from '../words.ts'

import { dueIn, DueJson } from './due.ts'
import type { Due } from './due.ts'

// What the user must not forget, without I/O: one thing a line of the box, dated by what it says
// (due.ts) or undated, done or not. Data/memory.json holds them all (see memory.ts); every change
// here is a pure function of the list, a refusal a French sentence for the page.

export const MAX_TEXT = 2000
const MAX_LINES = 50
// What the box takes at once, 50 lines of 2,000 characters and room for what is cut
export const BOX_LENGTH = 120_000
export const BOX_TOO_LONG = `${fmt(BOX_LENGTH)} caractères au plus à la fois : rien n’est gardé.`

export const ThingJson = Schema.Struct({
  id: InstantSchema,
  text: Text(MAX_TEXT),
  due: Schema.NullOr(DueJson),
  // When it was done
  done: Schema.NullOr(InstantSchema),
})
export type Thing = typeof ThingJson.Type
export const ThingsJson = Schema.Array(ThingJson)
export type Things = ReadonlyArray<Thing>

// What a thing is asked to become: its words, its date, done or not
export interface ThingEdit {
  readonly text?: string
  readonly due?: Due | null
  readonly done?: boolean
}

const GONE = 'Cette chose n’est plus dans ta mémoire.'

const tooLong = (number: number) =>
  `La ligne ${number} dépasse ${fmt(MAX_TEXT)} caractères : rien n’est gardé. Coupe-la en deux.`

// One thing a line of the box, each dated by what it says; empty lines are skipped. A line too
// long, or too many of them, and nothing at all is kept
export const remembered = (
  current: Things | null,
  text: string,
  at: number
): Result.Result<Changed<Things, Arr.NonEmptyReadonlyArray<Thing>>, string> => {
  const lines = pipe(
    Str.split(text, /\r?\n/u),
    Arr.map((line, index) => ({ number: index + 1, text: Str.trim(line) })),
    Arr.filter((line) => line.text !== '')
  )
  if (!Arr.isReadonlyArrayNonEmpty(lines)) {
    return Result.fail('Rien à garder : la boîte est vide.')
  }
  if (lines.length > MAX_LINES) {
    return Result.fail(`${MAX_LINES} lignes au plus à la fois : il y en a ${lines.length}.`)
  }
  const long = Arr.findFirst(lines, (line) => line.text.length > MAX_TEXT)
  if (Option.isSome(long)) {
    return Result.fail(tooLong(long.value.number))
  }
  const things = current ?? []
  const ids = freeInstants(new Set(Arr.map(things, (thing) => thing.id)), at, lines.length)
  const added = Arr.map(lines, (line, index): Thing => ({
    // freeInstants gives one id a line: the fallback never runs
    id: ids[index] ?? instantOf(at),
    text: line.text,
    due: dueIn(line.text, at),
    done: null,
  }))
  return Result.succeed({ next: [...things, ...added], answer: added })
}

const edited = (thing: Thing, edit: ThingEdit, at: number): Result.Result<Thing, string> => {
  const text = edit.text === undefined ? thing.text : Str.trim(edit.text)
  if (text === '') {
    return Result.fail('Écris la chose, ou oublie-la.')
  }
  if (text.length > MAX_TEXT) {
    return Result.fail(`${fmt(MAX_TEXT)} caractères au plus.`)
  }
  let done = thing.done
  if (edit.done !== undefined) {
    // Done twice keeps the first time
    done = edit.done ? (thing.done ?? instantOf(at)) : null
  }
  return Result.succeed({
    ...thing,
    text,
    due: edit.due === undefined ? thing.due : edit.due,
    done,
  })
}

// One thing changed: its words, its date (put right by hand), done or not
export const changed = (
  current: Things | null,
  id: Instant,
  edit: ThingEdit,
  at: number
): Result.Result<Changed<Things, Thing>, string> => {
  const things = current ?? []
  return pipe(
    Result.fromOption(
      Arr.findFirst(things, (thing) => thing.id === id),
      () => GONE
    ),
    Result.flatMap((thing) => edited(thing, edit, at)),
    Result.map((next) => ({
      next: Arr.map(things, (thing) => (thing.id === id ? next : thing)),
      answer: next,
    }))
  )
}

// The things forgotten for good (« Annuler » forgets all that was just kept): the answer is
// those that went; none of them left is refused
export const forgotten = (
  current: Things | null,
  ids: Arr.NonEmptyReadonlyArray<Instant>
): Result.Result<Changed<Things, Things>, string> => {
  const named = (thing: Thing) => ids.includes(thing.id)
  const gone = Arr.filter(current ?? [], named)
  const kept = Arr.filter(current ?? [], (thing) => !named(thing))
  return gone.length === 0 ? Result.fail(GONE) : Result.succeed({ next: kept, answer: gone })
}

// The page's lists: each thing is in exactly one
export interface Board {
  // Its day is past, or today with its clock past
  readonly late: Things
  readonly today: Things
  // All the days to come, by date
  readonly later: Things
  readonly undated: Things
  // The latest done first
  readonly done: Things
}

type Place = keyof Board

const placeOf = (thing: Thing, now: { readonly day: string; readonly clock: string }): Place => {
  if (thing.done !== null) {
    return 'done'
  }
  if (thing.due === null) {
    return 'undated'
  }
  const { day, clock } = thing.due
  if (day < now.day || (day === now.day && clock !== null && clock < now.clock)) {
    return 'late'
  }
  return day === now.day ? 'today' : 'later'
}

// A day before its clocks: what has no clock comes first that day
const byDue = Order.mapInput(Order.String, (thing: Thing) =>
  thing.due === null ? '' : `${thing.due.day}T${thing.due.clock ?? ''}`
)
const newestFirst = Order.flip(Order.mapInput(Order.String, (thing: Thing) => thing.id))
const latestDone = Order.flip(Order.mapInput(Order.String, (thing: Thing) => thing.done ?? ''))

// The things as of `at` (epoch ms), in Paris
export const boardOf = (things: Things, at: number): Board => {
  const now = parisWall(at)
  const of = (place: Place, order: Order.Order<Thing>) =>
    Arr.sort(
      Arr.filter(things, (thing) => placeOf(thing, now) === place),
      order
    )
  return {
    late: of('late', byDue),
    today: of('today', byDue),
    later: of('later', byDue),
    undated: of('undated', newestFirst),
    done: of('done', latestDone),
  }
}

// The things whose words hold every word of the query, accents and case aside
export const matching = (things: Things, query: string): Things => {
  const wanted = words(query)
  return Arr.filter(things, (thing) => {
    const text = fold(thing.text)
    return Arr.every(wanted, (word) => Str.includes(word)(text))
  })
}

// Done things are kept; the last 50 are shown, and a search reads them all
export const DONE_SHOWN = 50
export const doneShown = (done: Things, query: string): Things =>
  Arr.isReadonlyArrayEmpty(words(query)) ? Arr.take(done, DONE_SHOWN) : done
