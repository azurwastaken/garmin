import { Array as Arr, Number as Num, Option, Result, Schema, String as Str } from 'effect'
import { UiSchema } from 'effect/ui'

import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { plural } from '../../format.ts'
import { EQUIPMENT, kgLabel, perHand, STEP_KG } from '../../strength/loads.ts'
import { ExerciseId } from '../../strength/log.ts'
import type { SavedLog } from '../../strength/log.ts'
import type { Choice } from '../../strength/strength.ts'
import { fold, words } from '../../words.ts'

import { holdWords } from './words.ts'

// A session noted freely, exercise after exercise, without I/O: what this browser keeps of it, the
// sets a form adds, what goes to the logbook, and its words.

// So many equal sets of an exercise, noted in one go; when they were is their name
const BlockJson = Schema.Struct({
  at: InstantSchema,
  exercise: ExerciseId,
  name: Schema.String,
  equipment: Schema.Literals(EQUIPMENT),
  one_side: Schema.Boolean,
  sets: Schema.Int,
  // Of each side, one at a time
  reps: Schema.NullOr(Schema.Finite),
  seconds: Schema.NullOr(Schema.Finite),
  weight_kg: Schema.NullOr(Schema.Finite),
})
export type Block = typeof BlockJson.Type

export const DraftJson = Schema.Struct({
  // Its first exercise's, its name in the logbook: kept when that one is taken out
  begun: InstantSchema,
  blocks: Schema.NonEmptyArray(BlockJson),
})
export type Draft = typeof DraftJson.Type

export const KeptDraft = UiSchema.TaggedEnum({
  // null: its last exercise was taken out
  Open: { draft: Schema.NullOr(DraftJson) },
  // In the logbook, from this window or another
  Ended: { draft: DraftJson },
})
type Kept = typeof KeptDraft.Type

// Where this browser keeps it, beside the player's run
export const FREE_KEY = 'garmin.renfo.free'

const KeptJson = Schema.fromJsonString(KeptDraft)
const decodeKept = Schema.decodeUnknownOption(KeptJson)
const encodeKept = Schema.encodeOption(KeptJson)

// What this browser has; the page's own copy where it has nothing, or nothing that reads
export const keptIn = (stored: string | null, own: Draft | null): Kept =>
  Option.getOrElse(decodeKept(stored), () => KeptDraft.Open({ draft: own }))
export const written = (kept: Kept) => Option.getOrNull(encodeKept(kept))

// --- The sets a form adds

// An exercise added the next day would make a session of a day
const OPEN_MS = 4 * 3_600_000
export const takesMore = (draft: Draft | null, now: number) =>
  draft === null || now - Date.parse(Arr.lastNonEmpty(draft.blocks).at) <= OPEN_MS

const MOST_SETS = 30
const MOST_IN_ALL = 400
const MOST_KG = 500
const mostOf = ({ held }: Pick<Choice, 'held'>) => (held ? 3600 : 300)
// The body's weight and a band have none to read
export const takesLoad = ({ equipment }: Pick<Choice, 'equipment'>) => STEP_KG[equipment] !== null

const setsOf = (blocks: ReadonlyArray<Block>, exercise: string) =>
  Num.sumAll(Arr.flatMap(blocks, (each) => (each.exercise === exercise ? [each.sets] : [])))

const isCount = (typed: number | null, maximum: number): typed is number =>
  typed !== null && Number.isInteger(typed) && Num.between(typed, { minimum: 1, maximum })

// full: too many sets in all; late: too long after the last exercise
export const WrongJson = Schema.Literals(['amount', 'full', 'kg', 'late', 'sets'])
type Wrong = typeof WrongJson.Type
export type Typed = Readonly<Record<'amount' | 'kg' | 'sets', number | null>>

// The sets typed, or the first thing wrong, in the order of the fields
export const blockOf = (
  { sets, amount, kg }: Typed,
  to: { readonly choice: Choice; readonly draft: Draft | null; readonly at: Instant }
): Result.Result<Block, Wrong> => {
  const { choice, draft, at } = to
  const noted = draft?.blocks ?? []
  if (!takesMore(draft, Date.parse(at))) {
    return Result.fail('late')
  }
  if (!isCount(sets, MOST_SETS - setsOf(noted, choice.id))) {
    return Result.fail('sets')
  }
  if (sets + Num.sumAll(Arr.map(noted, (each) => each.sets)) > MOST_IN_ALL) {
    return Result.fail('full')
  }
  if (!isCount(amount, mostOf(choice))) {
    return Result.fail('amount')
  }
  const loaded = takesLoad(choice)
  if (loaded && (kg === null || !Num.between(kg, { minimum: 0, maximum: MOST_KG }))) {
    return Result.fail('kg')
  }
  return Result.succeed({
    at,
    exercise: choice.id,
    name: choice.name,
    equipment: choice.equipment,
    one_side: choice.one_side,
    sets,
    reps: choice.held ? null : amount,
    seconds: choice.held ? amount : null,
    weight_kg: loaded ? kg : null,
  })
}

export const withBlock = (draft: Draft | null, block: Block): Draft =>
  draft === null
    ? { begun: block.at, blocks: [block] }
    : { ...draft, blocks: Arr.append(draft.blocks, block) }

// null: it was the last one
export const withoutBlock = (draft: Draft, at: Instant): Draft | null => {
  const blocks = Arr.filter(draft.blocks, (each) => each.at !== at)
  return Arr.isArrayNonEmpty(blocks) ? { ...draft, blocks } : null
}

// --- What goes to the logbook

const rowsOf = (block: Block, before: number): SavedLog['sets'] =>
  Arr.flatMap(Arr.range(1, block.sets), (set) =>
    Arr.map(block.one_side ? (['left', 'right'] as const) : [null], (side) => ({
      exercise: block.exercise,
      name: block.name,
      set: before + set,
      side,
      reps: block.reps,
      weight_kg: block.weight_kg,
      seconds: block.seconds,
      effort: null,
      target_reps: null,
      target_seconds: null,
      target_kg: null,
      equipment: block.equipment,
    }))
  )

export const logOf = ({ begun, blocks }: Draft): SavedLog => ({
  time: begun,
  finished: Arr.lastNonEmpty(blocks).at,
  source: 'free',
  session: 'libre',
  title: 'Séance libre',
  variant: null,
  // An exercise come back to goes on from its last set
  sets: Arr.flatMap(blocks, (block, index) =>
    rowsOf(block, setsOf(Arr.take(blocks, index), block.exercise))
  ),
})

// --- Its words

const WRONG = {
  sets: 'Vérifie le nombre de séries. La limite est de 30 par exercice.',
  full: 'Vérifie le nombre de séries. La limite est de 400 par séance.',
  reps: 'Saisis de 1 à 300 répétitions.',
  seconds: 'Saisis une durée de 1 à 3\u00A0600 secondes.',
  kg: 'Saisis une charge entre 0 et 500\u00A0kg.',
} as const

export const wrongWords = (wrong: Exclude<Wrong, 'late'>, { held }: Choice) => {
  if (wrong !== 'amount') {
    return WRONG[wrong]
  }
  return held ? WRONG.seconds : WRONG.reps
}

// « 3 séries de 30 s », « 3 séries de 10 par côté · 16 kg par main »
export const blockWords = (block: Block) => {
  const amount = block.reps ?? holdWords(block.seconds ?? 0)
  const load =
    block.weight_kg === null
      ? ''
      : ` · ${kgLabel(block.weight_kg)}${perHand(block.equipment) ? ' par main' : ''}`
  return `${plural(block.sets, 'série')} de ${amount}${block.one_side ? ' par côté' : ''}${load}`
}

// --- The list an exercise is added from

export const matching = (choices: ReadonlyArray<Choice>, text: string) => {
  const asked = words(text)
  return Arr.filter(choices, ({ name, needs }) => {
    const said = fold(`${name} ${needs}`)
    return Arr.every(asked, (word) => Str.includes(word)(said))
  })
}

// --- Where its page is

export const UndoJson = Schema.Struct({ draft: DraftJson, at: InstantSchema })

export const FreeStage = UiSchema.TaggedEnum({
  // What this browser keeps is not read yet
  Restoring: {},
  Noting: {
    draft: Schema.NullOr(DraftJson),
    // When it was read: the page offers to add by it, the write looks at the clock again
    now: Schema.Finite,
    // The exercise just taken out, and the draft it was taken from
    undo: Schema.NullOr(UndoJson),
    // What the form has wrong, why the logbook refused it
    wrong: Schema.NullOr(WrongJson),
    refused: Schema.NullOr(Schema.String),
    // What was just done, for a screen reader
    said: Schema.String,
  },
  Saving: { draft: DraftJson, now: Schema.Finite },
  Noted: { draft: DraftJson },
})
