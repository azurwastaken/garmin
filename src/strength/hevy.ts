import {
  Array as Arr,
  Effect,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from 'effect'
import { Csv } from 'effect/encoding'

import { instantOf } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisInstant } from '../days.ts'
import { fold, inFrench, words } from '../words.ts'

import { movementsOf } from './catalogue.ts'
import type { Catalogue, Known } from './catalogue.ts'
import { equipmentOf } from './loads.ts'
import type { Effort, Equipment } from './loads.ts'
import type { Chosen, SessionLog } from './log.ts'

// Hevy's export of a user's workouts, read without I/O: a CSV, a row a set, its session repeated on
// each (its columns and its types of sets as three public readers of it have them, for no page of Hevy
// says them). Its times are the phone's clock without a zone, read as Paris's; its warm-ups are left out, as
// the player notes none.

class NotHevy extends Schema.TaggedError<NotHevy>()('NotHevy', {
  message: Schema.String,
}) {}

interface HevySet {
  readonly name: string
  readonly reps: number | null
  readonly weight_kg: number | null
  readonly seconds: number | null
  readonly effort: Effort | null
}

export interface HevySession {
  readonly time: Instant
  readonly finished: Instant
  // The file's own day
  readonly day: string
  readonly title: string
  readonly sets: ReadonlyArray<HevySet>
}

const COLUMNS = ['title', 'start_time', 'end_time', 'exercise_title', 'set_type', 'reps']
const NOT_HEVY = 'Les colonnes attendues sont absentes. Vérifie que le fichier est un export Hevy.'
const CUT = 'Ce fichier ne se lit pas jusqu’au bout. Exporte-le de nouveau depuis Hevy.'
const NO_SESSION = 'Ce fichier ne contient aucune séance. Vérifie ton export Hevy.'

const MONTHS = Arr.flatMap(['fr', 'en'], (locale) => {
  const name = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })
  return Arr.makeBy(
    12,
    (month) => [fold(name.format(Date.UTC(2026, month, 1))), month + 1] as const
  )
})
const monthNamed = (word: string) =>
  Option.map(
    Arr.findFirst(MONTHS, ([name]) => Str.startsWith(fold(word))(name)),
    ([, month]) => month
  )

const TIME = String.raw`,? (\d{1,2}):(\d{2})(?::\d{2})?(?: ([ap])m)?$`
const DAY_FIRST = new RegExp(
  String.raw`^(?<day>\d{1,2}) (?<month>\p{L}+)\.? (?<year>\d{4})${TIME}`,
  'iu'
)
const MONTH_FIRST = new RegExp(
  String.raw`^(?<month>\p{L}+)\.? (?<day>\d{1,2}), (?<year>\d{4})${TIME}`,
  'iu'
)

const two = (value: number) => Str.padStart(2, '0')(value.toString())

// '23 Oct 2026, 13:56', '20 janv. 2025, 12:00', 'Oct 23, 2026, 1:56 PM', '2026-10-23 13:56:00'
const momentOf = (text: string): Option.Option<{ readonly day: string; readonly at: number }> => {
  const plain = pipe(text, Str.replaceAll(/\s+/gu, ' '), Str.trim)
  const iso = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/u.exec(plain)
  const parts =
    iso === null
      ? Option.flatMap(
          Option.fromNullishOr(DAY_FIRST.exec(plain) ?? MONTH_FIRST.exec(plain)),
          (found) => {
            const [hour = '', minute = '', half] = found.slice(-3)
            const { day = '', month = '', year = '' } = found.groups ?? {}
            const h =
              half === undefined
                ? Number(hour)
                : (Number(hour) % 12) + (fold(half) === 'p' ? 12 : 0)
            return Option.map(monthNamed(month), (number) => ({
              day: `${year}-${two(number)}-${two(Number(day))}`,
              clock: `${two(h)}:${minute}`,
            }))
          }
        )
      : Option.some({ day: `${iso[1]}-${iso[2]}-${iso[3]}`, clock: `${iso[4]}:${iso[5]}` })
  return Option.flatMap(parts, ({ day, clock }) =>
    Option.map(parisInstant(day, clock), (at) => ({ day, at }))
  )
}

const numberIn = (cell: string) =>
  Option.getOrNull(Num.parse(pipe(cell, Str.trim, Str.replace(',', '.'))))

const KG_PER_LB = 0.453_592_37
// Longer than any hold: a treadmill's row
const MOST_HELD_S = 600
const MOST_REPS = 300
const MOST_KG = 500
// The logbook's: of one exercise, of one session
const MOST_SETS = 30
const MOST_ROWS = 400

const effortOf = (type: string, rpe: number | null): Effort | null => {
  if (type === 'failure' || (rpe !== null && rpe >= 10)) {
    return 'hard'
  }
  if (rpe === null) {
    return null
  }
  return rpe <= 7 ? 'easy' : 'right'
}

type Cells = (column: string) => string

// A row's set, null for what is not one: a warm-up, a run, a number past the logbook's
const setOf = (cell: Cells): HevySet | null => {
  const type = pipe(cell('set_type'), Str.trim, Str.toLowerCase)
  const name = Str.trim(cell('exercise_title'))
  const pounds = numberIn(cell('weight_lbs'))
  const typed = numberIn(cell('weight_kg')) ?? (pounds === null ? null : pounds * KG_PER_LB)
  const reps = numberIn(cell('reps'))
  const seconds = numberIn(cell('duration_seconds'))
  // « (Assisted) »: what the machine lifts, no load
  const kg = typed === null || /assisted|assist[ée]/iu.test(name) ? null : Num.round(typed, 2)
  const isSet =
    name !== '' &&
    !Str.startsWith('warm')(type) &&
    (reps === null
      ? seconds !== null && Num.between(seconds, { minimum: 1, maximum: MOST_HELD_S })
      : Num.between(reps, { minimum: 0, maximum: MOST_REPS })) &&
    (kg === null || Num.between(kg, { minimum: 0, maximum: MOST_KG }))
  return isSet
    ? {
        name,
        reps: reps === null ? null : Math.round(reps),
        weight_kg: kg,
        seconds: reps === null && seconds !== null ? Math.round(seconds) : null,
        effort: effortOf(type, numberIn(cell('rpe'))),
      }
    : null
}

const MISSING: Cells = () => ''

// The sessions of an export, oldest first, each with the sets the logbook can take
export const readHevy = Effect.fnUntraced(function* (text: string) {
  const [header = [], ...rows] = yield* Stream.make(text).pipe(
    Stream.pipeThroughChannel(Csv.decodeString({ ignoreEmptyLines: true })),
    Stream.runCollect,
    Effect.mapError(({ record }) => new NotHevy({ message: record === 1 ? NOT_HEVY : CUT }))
  )
  const at = new Map<string, number>(
    Arr.map(header, (name, index) => [pipe(name, Str.trim, Str.toLowerCase), index])
  )
  if (
    !Arr.every(COLUMNS, (column) => at.has(column)) ||
    !(at.has('weight_kg') || at.has('weight_lbs'))
  ) {
    return yield* new NotHevy({ message: NOT_HEVY })
  }
  // Its columns alone: cut there, or an account without a session, nothing says which
  if (rows.length === 0) {
    return yield* new NotHevy({ message: NO_SESSION })
  }
  // A row cut short: nothing in an export says where it ends
  if (!Arr.every(rows, (each) => each.length === header.length)) {
    return yield* new NotHevy({ message: CUT })
  }
  const cellsOf =
    (row: ReadonlyArray<string>): Cells =>
    (column) =>
      row[at.get(column) ?? -1] ?? ''
  const workouts = Map.groupBy(Arr.map(rows, cellsOf), (cell) =>
    Arr.join([cell('start_time'), cell('title')], '\n')
  )
  const sessions = yield* Effect.forEach(workouts.values(), (sets) => {
    const cell = sets[0] ?? MISSING
    const started = momentOf(cell('start_time'))
    return Option.match(started, {
      onNone: () =>
        Effect.fail(
          new NotHevy({ message: `Une date du fichier ne se lit pas : « ${cell('start_time')} ».` })
        ),
      onSome: ({ day, at: ms }) => {
        const end = Option.match(momentOf(cell('end_time')), {
          onNone: () => ms,
          onSome: (e) => e.at,
        })
        return Effect.succeed({
          time: instantOf(ms),
          finished: instantOf(Math.max(ms, end)),
          day,
          title: Str.trim(cell('title')),
          sets: Arr.flatMap(sets, (each) => Arr.fromNullishOr(setOf(each))),
        })
      },
    })
  })
  return Arr.sortWith(sessions, (session) => session.time, Order.String)
})

// --- Its names against the catalogue's

const singular = (word: string) =>
  word.length > 2 && Str.endsWith('s')(word) && !Str.endsWith('ss')(word)
    ? Str.slice(0, -1)(word)
    : word
const SAID: Readonly<Record<string, string>> = {
  flye: 'fly',
  flie: 'fly',
  pec: 'chest',
  overhead: 'shoulder',
  military: 'shoulder',
}
const LINKS = new Set(
  words('a and for in of on the to with au aux avec de des du en et la le les sur un une')
)
const TOOLS = new Set(
  words(
    'barbell dumbbell cable machine kettlebell band bodyweight weighted barre haltère poulie élastique'
  )
)

const tokensOf = (name: string) =>
  pipe(
    words(name),
    Arr.map(singular),
    Arr.map((word) => SAID[word] ?? word),
    Arr.filter((word) => !LINKS.has(word)),
    Arr.dedupe
  )
// A movement's words but its equipment's, whatever their order, « push down » and « pushdown » alike
const moveOf = (name: string) =>
  pipe(
    tokensOf(name),
    Arr.filter((word) => !TOOLS.has(word)),
    Arr.join(''),
    (joined) => Arr.join(Arr.sort(Arr.fromIterable(joined), Order.String), '')
  )

// MoveKit's plain barbell row is another one, underhand and lowered slowly: the plain name means the
// overhand one. The one wrong tie of Hevy's 430 names, read one by one on 2026-12-28
const MEANT: Readonly<Record<string, string>> = {
  barbell_bent_over_row: 'barbell_bent_over_row_overhand',
}

const toolOf = (name: string): Equipment =>
  equipmentOf({ load: name, garmin: { exercise_name: Str.toUpperCase(name) } })

export interface HevyNames {
  // The exercise each name surely is: its own words, and its equipment
  readonly tied: ReadonlyMap<string, Known>
  // The others, the most done first, for the user to say
  readonly unsure: ReadonlyArray<{
    readonly name: string
    readonly sets: number
    // The one that also goes by this name; null: none, or several
    readonly guess: Known | null
    // Itself, then the closest, the best first
    readonly among: ReadonlyArray<Known>
  }>
}

const MOST_AMONG = 8
const only = <A>(some: ReadonlyArray<A>) => (some.length === 1 ? Arr.head(some) : Option.none<A>())

export const namesOf = (sessions: ReadonlyArray<HevySession>, catalogue: Catalogue): HevyNames => {
  const known = Arr.map(Arr.fromIterable(movementsOf(catalogue)), (each) => ({
    each,
    moves: Arr.map(each.names, moveOf),
    tokens: new Set(Arr.flatMap(each.names, tokensOf)),
  }))
  const byMove = Map.groupBy(
    Arr.flatMap(known, ({ each, moves }) => Arr.map(Arr.dedupe(moves), (move) => ({ move, each }))),
    ({ move }) => move
  )
  // The one exercise whose own name has these words, of the equipment said. A name that says none is
  // the body's weight, or nobody knows once a set of it has a load: for the user to see
  const tieOf = (name: string, sets: ReadonlyArray<HevySet>) => {
    const move = moveOf(name)
    const tool = toolOf(name)
    const isUnsaid =
      !Arr.some(tokensOf(name), (word) => TOOLS.has(word)) &&
      Arr.some(sets, ({ weight_kg }) => weight_kg !== null && weight_kg > 0)
    const same = Arr.map(
      byMove.get(move) ?? [],
      ({ each }) => catalogue.get(MEANT[each.id] ?? each.id) ?? each
    )
    const fitting = isUnsaid ? [] : Arr.filter(same, (each) => each.equipment === tool)
    const others =
      tool === 'bodyweight'
        ? Arr.filter(same, (each) => !isUnsaid || each.equipment !== 'bodyweight')
        : []
    const isNamed = (each: Known, own: string) =>
      moveOf(own) === move || Rec.values(MEANT).includes(each.id)
    return {
      sure: Arr.findFirst(
        [
          Arr.filter(fitting, (each) => isNamed(each, each.english)),
          Arr.filter(fitting, (each) => isNamed(each, each.name)),
        ],
        only
      ),
      guess: Arr.findFirst([fitting, others], only),
    }
  }
  const closest = (name: string) => {
    const wanted = tokensOf(name)
    const move = moveOf(name)
    const tool = toolOf(name)
    type Near = { readonly each: Known; readonly same: boolean; readonly shared: number }
    return pipe(
      known,
      Arr.map(({ each, moves, tokens }): Near => ({
        each,
        same: Arr.contains(moves, move),
        shared: Arr.countBy(wanted, (word) => tokens.has(word)),
      })),
      Arr.filter(({ shared }) => shared > 0),
      Arr.sortBy(
        Order.mapInput(Order.Number, ({ shared }: Near) => -shared),
        Order.mapInput(Order.Number, ({ same }: Near) => (same ? 0 : 1)),
        Order.mapInput(Order.Number, ({ each }: Near) => (each.equipment === tool ? 0 : 1)),
        Order.mapInput(Order.Number, ({ each }: Near) => each.level),
        Order.mapInput(inFrench, ({ each }: Near) => each.name)
      ),
      Arr.take(MOST_AMONG),
      Arr.map(({ each }) => each)
    )
  }
  const counts = Map.groupBy(
    Arr.flatMap(sessions, (session) => session.sets),
    (set) => set.name
  )
  const named = Arr.map(Arr.fromIterable(counts.entries()), ([name, sets]) => ({
    name,
    sets: sets.length,
    ...tieOf(name, sets),
  }))
  return {
    tied: new Map(
      Arr.flatMap(named, ({ name, sure }) => Arr.map(Option.toArray(sure), (each) => [name, each]))
    ),
    unsure: pipe(
      named,
      Arr.filter(({ sure }) => Option.isNone(sure)),
      Arr.map(({ name, sets, guess }) => ({
        name,
        sets,
        guess: Option.getOrNull(guess),
        among: pipe(
          [...Option.toArray(guess), ...closest(name)],
          Arr.dedupeWith((one, other) => one.id === other.id),
          Arr.take(MOST_AMONG)
        ),
      })),
      Arr.sortWith(({ sets }) => sets, Order.flip(Order.Number))
    ),
  }
}

// Of the names to ask, those the sessions to add have: nothing is written of the others
export const askedOf = (
  { unsure }: HevyNames,
  add: ReadonlyArray<HevySession>
): HevyNames['unsure'] => {
  const written = new Set(Arr.flatMap(add, ({ sets }) => Arr.map(sets, ({ name }) => name)))
  return Arr.filter(unsure, ({ name }) => written.has(name))
}

// Of the names asked, those without an answer that holds: nothing was said, or its exercise is no more
export const unansweredOf = (
  asked: HevyNames['unsure'],
  chosen: Chosen,
  catalogue: Catalogue
): ReadonlyArray<string> =>
  pipe(
    asked,
    Arr.map(({ name }) => name),
    Arr.filter(
      (name) => !Option.exists(Rec.get(chosen, name), (id) => id === null || catalogue.has(id))
    )
  )

// What was said of the names asked, set against their lists of now. It stays while the name's own list has
// that exercise, and while a name kept as it is is asked; the others are lost, to be said again: nothing
// is chosen in their place
export const keptOf = (
  asked: HevyNames['unsure'],
  chosen: Chosen,
  catalogue: Catalogue
): { readonly chosen: Chosen; readonly lost: ReadonlyArray<string> } => {
  const said = Arr.filter(asked, ({ name }) => Rec.has(chosen, name))
  const kept = Rec.fromEntries(
    Arr.flatMap(said, ({ name, among }) => {
      const id = chosen[name] ?? null
      // By the movement: one the programme has taken in since is there under another id
      const same: ReadonlyArray<Known | null> =
        id === null ? [null] : Arr.filter(among, (each) => each === catalogue.get(id))
      return Arr.map(same, (each) => [name, each?.id ?? null] as const)
    })
  )
  return {
    chosen: kept,
    lost: Arr.flatMap(said, ({ name }) => (Rec.has(kept, name) ? [] : [name])),
  }
}

// The exercise of each name: what it surely is, or what was chosen; a name without one is kept as it
// is
export const tiesOf = (
  { tied }: HevyNames,
  chosen: Chosen,
  catalogue: Catalogue
): ReadonlyMap<string, Known> => {
  const ties = Arr.flatMap(Rec.toEntries(chosen), ([name, id]) => {
    const known = id === null ? undefined : catalogue.get(id)
    return known === undefined ? [] : [[name, known] as const]
  })
  return new Map([...tied, ...ties])
}

// The sessions left out: without a set to note; still to come
export interface LeftOut {
  readonly unset: number
  readonly ahead: number
}

export interface HevyPlan {
  // The sessions to add, oldest first
  readonly add: ReadonlyArray<HevySession>
  // Those of the days the logbook already has
  readonly aside: ReadonlyArray<HevySession>
  readonly left: LeftOut
}

// What an export brings to a logbook that has these days
export const planOf = (
  sessions: ReadonlyArray<HevySession>,
  { noted, now }: { readonly noted: ReadonlySet<string>; readonly now: number }
): HevyPlan => {
  const aside = Arr.filter(sessions, ({ day }) => noted.has(day))
  const ahead = Arr.filter(sessions, ({ day, time }) => !noted.has(day) && Date.parse(time) > now)
  const free = Arr.difference(sessions, [...aside, ...ahead])
  const add = Arr.filter(free, ({ sets }) => sets.length > 0)
  return { add, aside, left: { unset: free.length - add.length, ahead: ahead.length } }
}

// A name kept as it is: an id of its own, never a catalogue's
const keptId = (name: string) => {
  const said = words(name)
  // A name without a letter of ours, « スクワット », as an address writes it
  const spelled = said.length === 0 ? words(encodeURIComponent(name)) : said
  return Str.slice(0, 80)(`hevy_${Arr.join(spelled, '_')}`)
}

// The sessions as the logbook writes them, a name without an exercise kept as it is
export const logsOf = (
  sessions: ReadonlyArray<HevySession>,
  ties: ReadonlyMap<string, Known>
): ReadonlyArray<SessionLog> => {
  const setsOf = ({ sets }: HevySession): SessionLog['sets'] => {
    const [, numbered] = Arr.mapAccum(sets, new Map<string, number>(), (done, set) => {
      const known = ties.get(set.name)
      const exercise = known?.id ?? keptId(set.name)
      const number = (done.get(exercise) ?? 0) + 1
      return [
        new Map([...done, [exercise, number]]),
        {
          exercise,
          name: known?.name ?? Str.slice(0, 120)(set.name),
          set: number,
          side: null,
          reps: set.reps,
          weight_kg: set.weight_kg,
          seconds: set.seconds,
          effort: set.effort,
          target_reps: null,
          target_seconds: null,
          target_kg: null,
          equipment: known?.equipment ?? toolOf(set.name),
        },
      ] as const
    })
    return pipe(
      numbered,
      Arr.filter(({ set }) => set <= MOST_SETS),
      Arr.take(MOST_ROWS)
    )
  }
  // Two sessions of one minute: each its own instant, the logbook's key
  const [, logs] = Arr.mapAccum(sessions, -Infinity, (last, session) => {
    const time = Math.max(Date.parse(session.time), last + 1)
    return [
      time,
      {
        time: instantOf(time),
        finished: instantOf(Math.max(time, Date.parse(session.finished))),
        source: 'hevy' as const,
        session: 'hevy',
        title: session.title === '' ? 'Séance Hevy' : Str.slice(0, 120)(session.title),
        variant: null,
        sets: setsOf(session),
      },
    ] as const
  })
  return logs
}
