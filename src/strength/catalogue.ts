import { Array as Arr, Option, Order, Record as Rec, String as Str, pipe } from 'effect'

import { inFrench, words } from '../words.ts'

import { demoOf } from './demos.ts'
import type { Demo } from './demos.ts'
import { runId } from './dose.ts'
import { HOME_SESSIONS } from './home.ts'
import { HOME_EQUIPMENT, SAME_MOVE, SESSION_VIDEOS } from './library.ts'
import { EQUIPMENT_LABEL, STEP_KG } from './loads.ts'
import type { Equipment } from './loads.ts'
import movekit from './movekit.json' with { type: 'json' }
import { workedOf, workedOfMove } from './muscles.ts'
import type { MuscleGroup, Worked } from './muscles.ts'
import { prescribe } from './program.ts'
import type { Exercise, StrengthProgram, Variant } from './program.ts'

// Every exercise the app can log, each movement once, without I/O: the programme's (at the gym and
// at home), the home sessions', then MoveKit's that are none of them.

type Move = (typeof movekit.exercises)[number]

export interface Known {
  // The logbook's id: the app's own exercise's, else MoveKit's slug with _
  readonly id: string
  // The Garmin key its history follows; null: the logbook's own, JARVIS/…
  readonly key: string | null
  readonly name: string
  readonly how: string
  readonly equipment: Equipment
  // What it asks for, as said: « Deux haltères »
  readonly needs: string
  // Where what it asks for is
  readonly places: ReadonlyArray<Variant>
  readonly worked: Worked
  readonly pattern: ReadonlyArray<string>
  readonly one_side: boolean
  readonly held: boolean
  readonly level: number
  // MoveKit's exercise that is the same movement
  readonly slug: string | null
  // Its English name, then every name it goes by
  readonly english: string
  readonly names: ReadonlyArray<string>
  readonly demo: Demo
}

// What each place has, in MoveKit's pieces
const HAS: Readonly<Record<Variant, ReadonlySet<string>>> = {
  gym: new Set([
    'bodyweight',
    'band',
    'barbell',
    'bench',
    'box',
    'cable-machine',
    'chair',
    'dip-bars',
    'dumbbell',
    'kettlebell',
    'landmine',
    'machine',
    'pull-up-bar',
    'squat-rack',
    'suspension-straps',
    'wall',
    'weight-plate',
  ]),
  maison: HOME_EQUIPMENT,
}
const PLACES = ['gym', 'maison'] as const
// Its ankles are held by someone else, whom MoveKit's list of pieces leaves out
const PARTNERED = 'eccentric-nordic-assisted'
const placesOf = ({ slug, equipment }: Move) =>
  Arr.filter(
    PLACES,
    (place) => slug !== PARTNERED && Arr.every(equipment, (piece) => HAS[place].has(piece))
  )

const LOADED: ReadonlyArray<readonly [string, Equipment]> = [
  ['barbell', 'barbell'],
  ['dumbbell', 'dumbbell'],
  ['kettlebell', 'kettlebell'],
  ['machine', 'machine'],
  ['cable-machine', 'cable'],
  ['backpack', 'backpack'],
  ['band', 'band'],
]
// Loads the log has no word for
const NO_WORD: ReadonlySet<string> = new Set([
  'weight-plate',
  'medicine-ball',
  'sled',
  'battle-ropes',
  'wrist-roller',
])
const NOT_SETS: ReadonlySet<string> = new Set(['stretch', 'mobility', 'cardio'])
const LEVELS: Readonly<Record<string, number>> = { beginner: 0, intermediate: 1, advanced: 2 }
const PIECE: Readonly<Record<string, string>> = movekit.equipment
const pieceOf = (equipment: Equipment) =>
  pipe(
    LOADED,
    Arr.findFirst(([, each]) => each === equipment),
    Option.map(([piece]) => piece)
  )

const loadOf = (move: Move): Equipment | null =>
  pipe(
    LOADED,
    Arr.findFirst(([piece]) => move.equipment.includes(piece)),
    Option.match({
      onNone: () => (Arr.some(move.equipment, (piece) => NO_WORD.has(piece)) ? null : 'bodyweight'),
      onSome: ([, equipment]) => equipment,
    })
  )

const COUNTED: Readonly<Record<string, readonly [string, string]>> = {
  dumbbell: ['Un haltère', 'Deux haltères'],
  kettlebell: ['Une kettlebell', 'Deux kettlebells'],
}
const HOLDS = ['pull-up-bar', 'dip-bars', 'suspension-straps', 'chair']
const needsOf = (move: Move, equipment: Equipment) => {
  const counted = COUNTED[equipment]
  if (counted !== undefined) {
    return counted[move.pair ? 1 : 0]
  }
  const piece = pipe(
    pieceOf(equipment),
    Option.orElse(() => Arr.findFirst(HOLDS, (each) => move.equipment.includes(each))),
    Option.getOrElse(() => 'bodyweight')
  )
  return PIECE[piece] ?? piece
}

const bySlug = new Map(Arr.map(movekit.exercises, (move) => [move.slug, move]))
const slugOfKey = new Map(
  Arr.flatMap(Rec.toEntries(SAME_MOVE), ([slug, demo]) =>
    demo.key === null ? [] : [[demo.key, slug] as const]
  )
)
// The movement of MoveKit an app's exercise is: its video's, else the one with the same animation
const twinOf = (id: string, demo: Demo) =>
  SESSION_VIDEOS[id] ??
  (demo.key === null || demo.note !== null ? null : (slugOfKey.get(demo.key) ?? null))

// An animation with a note shows another exercise than the one asked for: its key is not this one's
const keyOf = (demo: Demo) => (demo.note === null ? demo.key : null)

const byName: ReadonlyArray<Move> = Arr.sortWith(movekit.exercises, ({ name }) => name, inFrench)
const MOVES: ReadonlyArray<Known> = Arr.flatMap(byName, (move) => {
  const equipment = loadOf(move)
  const demo = SAME_MOVE[move.slug] ?? demoOf(move.slug, move.name, null)
  return equipment === null ||
    Arr.some(move.pattern, (each) => NOT_SETS.has(each)) ||
    Str.endsWith('-test')(move.slug)
    ? []
    : [
        {
          id: Str.replaceAll(move.slug, '-', '_'),
          key: keyOf(demo),
          name: move.name,
          how: move.how,
          equipment,
          needs: needsOf(move, equipment),
          places: placesOf(move),
          worked: workedOfMove(move),
          pattern: move.pattern,
          one_side: move.one_side,
          held: move.held,
          level: LEVELS[move.level] ?? 1,
          slug: move.slug,
          english: move.english,
          names: [move.english, move.name, ...move.aliases],
          demo,
        },
      ]
})

const own = (exercise: {
  readonly id: string
  readonly name: string
  readonly cue: string
  readonly equipment: Equipment
  readonly per_side: boolean
  readonly seconds: number | null
  readonly primary: ReadonlyArray<string>
  readonly secondary: ReadonlyArray<string>
  readonly garmin: { readonly category: string; readonly exercise_name: string } | null
  readonly places: ReadonlyArray<Variant>
}): Known => {
  const demo = demoOf(exercise.id, exercise.name, exercise.garmin)
  const slug = twinOf(exercise.id, demo)
  const move = slug === null ? undefined : bySlug.get(slug)
  return {
    id: exercise.id,
    key:
      exercise.garmin === null
        ? keyOf(demo)
        : `${exercise.garmin.category}/${exercise.garmin.exercise_name}`,
    name: exercise.name,
    how: exercise.cue,
    equipment: exercise.equipment,
    needs:
      move !== undefined && loadOf(move) === exercise.equipment
        ? needsOf(move, exercise.equipment)
        : Str.capitalize(EQUIPMENT_LABEL[exercise.equipment]),
    places: exercise.places,
    worked: workedOf(exercise),
    pattern: move?.pattern ?? [],
    one_side: exercise.per_side,
    held: exercise.seconds !== null,
    level: 0,
    slug,
    english: move?.english ?? exercise.name,
    names: [
      exercise.name,
      ...(move === undefined ? [] : [move.english, move.name, ...move.aliases]),
    ],
    demo,
  }
}

const DOSES = ['base', 'build', 'mont-blanc'] as const
// Whatever the phase: on the first of its doses that loads it, else the base one
const whole = (exercise: Exercise, variant: Variant) => {
  const asked = Arr.map(DOSES, (doses) => prescribe(exercise, { doses, volume: 1 }, variant))
  return Option.getOrElse(
    Arr.findFirst(asked, (each) => each.equipment !== 'bodyweight'),
    () => asked[0]
  )
}

export type Catalogue = ReadonlyMap<string, Known>

export const catalogueOf = (program: StrengthProgram): Catalogue => {
  const planned = Arr.flatMap(PLACES, (variant) =>
    Arr.map(program.exercises, (each) => {
      const exercise = whole(each, variant)
      // Loaded, or done another way at home: the gym's alone
      const isGyms =
        variant === 'gym' && (each.maison !== null || exercise.equipment !== 'bodyweight')
      return own({
        ...exercise,
        id: runId(exercise),
        places: isGyms ? ['gym'] : PLACES,
        garmin: exercise.garmin.match === 'exact' ? exercise.garmin : null,
      })
    })
  )
  const home = Arr.flatMap(HOME_SESSIONS, (session) =>
    Arr.map(session.exercises, (exercise) =>
      own({ ...exercise, equipment: 'bodyweight', garmin: null, places: PLACES })
    )
  )
  // A home session's copy of the programme's home variant is that one, by side if either is
  const ours = [...planned, ...home]
  const isCopy = (one: Known, other: Known) =>
    one === other || (isSame(one, other) && one.equipment === other.equipment)
  const movements: ReadonlyArray<Known> = Arr.dedupeWith(ours, isCopy)
  const mine = Arr.flatMap(movements, (first) => {
    const copies = Arr.filter(ours, (each) => isCopy(first, each))
    const known = { ...first, one_side: Arr.some(copies, (each) => each.one_side) }
    return Arr.map(copies, ({ id }) => ({ id, known }))
  })
  // MoveKit's own id gives the app's exercise when there is one: what was noted of a movement before a
  // programme took it in still reads
  const twins = new Map(Arr.map(Arr.reverse(mine), ({ known }) => [known.slug, known]))
  const library = Arr.map(MOVES, (move) => ({ id: move.id, known: twins.get(move.slug) ?? move }))
  // The first to have an id keeps it: the app's own, then the library's by their names
  const catalogue = new Map<string, Known>()
  for (const { id, known } of [...mine, ...library]) {
    if (!catalogue.has(id)) {
      catalogue.set(id, known)
    }
  }
  return catalogue
}

// Each movement once, whatever the ids that give it, the app's own first
export const movementsOf = (catalogue: Catalogue): ReadonlySet<Known> => new Set(catalogue.values())

// --- What stands in for an exercise

const MOST_OFFERS = 5

// What there is one of: the bar, the dumbbells, the pull-up bar
const stationOf = (known: Known) =>
  known.equipment === 'bodyweight' ? known.needs : known.equipment
// Another machine is another place, and nobody takes the floor
const isFree = (known: Known) =>
  known.equipment === 'machine' || known.needs === PIECE['bodyweight']

const shared = <A>(one: ReadonlyArray<A>, other: ReadonlyArray<A>) =>
  Arr.countBy(one, (each) => other.includes(each))

// The same movement: one of MoveKit's, or shown by the same demonstration
export const isSame = (one: Known, other: Known) =>
  (one.slug !== null && one.slug === other.slug) ||
  ((one.demo.key !== null || one.demo.move !== null) &&
    one.demo.key === other.demo.key &&
    one.demo.move === other.demo.move &&
    one.demo.note === other.demo.note)

const standsIn = (known: Known, taken: Known, at: Variant) => {
  const { main, second } = known.worked
  const wanted = taken.worked
  return (
    known.id !== taken.id &&
    !isSame(known, taken) &&
    known.held === taken.held &&
    (!known.pattern.includes('plyometric') || taken.pattern.includes('plyometric')) &&
    known.places.includes(at) &&
    Arr.every(wanted.main, (group) => main.includes(group) || second.includes(group)) &&
    Arr.some(main, (group) => wanted.main.includes(group)) &&
    Arr.every(main, (group) => wanted.main.includes(group) || wanted.second.includes(group))
  )
}

export const replacementsOf = (
  taken: Known,
  among: {
    readonly known: ReadonlySet<Known>
    readonly at: Variant
    // The session's own exercises: none is done twice
    readonly beside: ReadonlySet<Known>
    readonly painful: ReadonlySet<MuscleGroup>
    // By the user, once at least
    readonly done: ReadonlySet<Known>
  }
): { readonly offers: ReadonlyArray<Known>; readonly spared: boolean } => {
  const title = Arr.filter(words(taken.name), (word) => word.length > 3)
  const no = (is: boolean) => (is ? 0 : 1)
  const rank = (known: Known) => [
    no(shared(taken.pattern, known.pattern) > 0),
    no(among.done.has(known)),
    -shared(title, words(known.name)),
    no(
      known.worked.main.length === taken.worked.main.length &&
        Arr.every(known.worked.main, (group) => taken.worked.main.includes(group))
    ),
    // A load that can be read, when the taken one's was
    no(STEP_KG[taken.equipment] === null || STEP_KG[known.equipment] !== null),
    known.level,
    no(known.one_side === taken.one_side),
  ]
  // At the gym what is taken is a piece of equipment: the taken one's is left out
  const fitting = Arr.filter(
    Arr.fromIterable(among.known),
    (known) =>
      !among.beside.has(known) &&
      standsIn(known, taken, among.at) &&
      (among.at === 'maison' || isFree(known) || stationOf(known) !== stationOf(taken))
  )
  const bearable = Arr.filter(
    fitting,
    ({ worked }) =>
      !Arr.some([...worked.main, ...worked.second], (group) => among.painful.has(group))
  )
  const ordered = pipe(
    bearable,
    Arr.map((known) => ({ known, rank: rank(known) })),
    Arr.sortBy(
      Order.mapInput(
        Order.Array(Order.Number),
        (each: { readonly rank: Array<number>; readonly known: Known }) => each.rank
      ),
      Order.mapInput(
        inFrench,
        (each: { readonly rank: Array<number>; readonly known: Known }) => each.known.name
      )
    ),
    Arr.map(({ known }) => known)
  )
  // One offer a piece there
  const apart =
    among.at === 'maison'
      ? ordered
      : Arr.dedupeWith(ordered, (one, other) => stationOf(one) === stationOf(other))
  return {
    offers: pipe(
      apart,
      Arr.dedupeWith((one, other) => one.name === other.name && one.needs === other.needs),
      Arr.take(MOST_OFFERS)
    ),
    spared: bearable.length < fitting.length,
  }
}
