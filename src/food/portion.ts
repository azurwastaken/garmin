import { Array as Arr, Number as Num, Record as Rec, Result, Schema, String as Str } from 'effect'

import { namesSaid } from '../format.ts'
import { fieldNumber, typedNumber } from '../numbers.ts'

import { inPortion, PORTION_FIELDS, portionRefusal, unitOf } from './food.ts'
import type { Held, Portion, Unit, Wrong } from './food.ts'

// The form of a portion, without I/O: an entry of the diary put right, or a product completed. Its
// figures are shown for 100 g, 100 ml or one portion, to 0.1, which the diary does not keep: a field
// left as it was shown keeps the figure it came from, so that nothing is ever worked out of a
// rounded one. What is not known stays so, and is never 0.

const FIGURES = { kcal: 'kcal', protein: 'protein_g', carb: 'carb_g', fat: 'fat_g' } as const
type Figure = keyof typeof FIGURES
export type Macro = Exclude<Figure, 'kcal'>
const MACROS = ['protein', 'carb', 'fat'] as const

// The form's fields, as typed
export const TypedPortionJson = Schema.Record(Schema.Literals(PORTION_FIELDS), Schema.String)
export type TypedPortion = typeof TypedPortionJson.Type

// What a form starts from: an entry's figures are those of its own amount; a product's are for 100
// of its unit, its amount still to say (null). No quantity: the figures are the whole food's
export interface Known {
  readonly nutrients: Readonly<Record<(typeof FIGURES)[Figure], number | null>>
  readonly quantity: {
    readonly amount: number | null
    readonly per: number
    readonly unit: Unit
  } | null
}

const UNKNOWN: Known['nutrients'] = { kcal: null, protein_g: null, carb_g: null, fat_g: null }

// An entry of the diary. Of Yazio's, a unit that is none of ours, or nothing of it: the whole
// food's figures, without an amount to change
export const knownOf = ({ amount, nutrients, unit }: Held): Known => {
  const ours = unitOf(unit)
  return {
    nutrients: nutrients ?? UNKNOWN,
    quantity:
      amount === null || amount <= 0 || ours === undefined
        ? null
        : { amount, per: amount, unit: ours },
  }
}

// How many of a unit the form shows its figures for
const shownPer = (unit: Unit) => (unit === 'portion' ? 1 : 100)

// What a figure of `known` is multiplied by to be shown
const scaleOf = ({ quantity }: Known) =>
  quantity === null ? 1 : shownPer(quantity.unit) / quantity.per

export const portionShown = (known: Known): TypedPortion => {
  const scale = scaleOf(known)
  const shown = (figure: Figure) => {
    const value = known.nutrients[FIGURES[figure]]
    return fieldNumber(value === null ? null : Num.round(value * scale, 1))
  }
  return {
    amount: fieldNumber(known.quantity?.amount ?? null),
    kcal: shown('kcal'),
    protein: shown('protein'),
    carb: shown('carb'),
    fat: shown('fat'),
  }
}

// The macros `known` does not have: a correction may leave them so
export const unknownMacros = ({ nutrients }: Known): ReadonlyArray<Macro> =>
  Arr.filter(MACROS, (macro) => nutrients[FIGURES[macro]] === null)

const TO_COMPLETE = 'Complète les valeurs à partir de l’étiquette.'

const quantityTyped = (
  typed: TypedPortion,
  { quantity }: Known
): Result.Result<Portion['quantity'], Wrong> => {
  if (quantity === null) {
    return Result.succeed(null)
  }
  const amount = typedNumber(typed.amount)
  return amount === null || amount <= 0
    ? Result.fail({ field: 'amount', words: 'Précise la quantité mangée.' })
    : Result.succeed({ ...quantity, amount })
}

// A figure as `known` keeps it, the one it keeps when the field is as it was shown; null: empty
const figureTyped = (
  figure: Figure,
  typed: TypedPortion,
  known: Known
): Result.Result<number | null, Wrong> => {
  if (typed[figure] === portionShown(known)[figure]) {
    return Result.succeed(known.nutrients[FIGURES[figure]])
  }
  if (Str.trim(typed[figure]) === '') {
    return Result.succeed(null)
  }
  const value = typedNumber(typed[figure])
  return value === null || value < 0
    ? Result.fail({ field: figure, words: TO_COMPLETE })
    : Result.succeed(value / scaleOf(known))
}

// What the amount typed holds, as it will be saved; null: cannot be told
export const portionHeld = (typed: TypedPortion, known: Known): Record<Figure, number | null> => {
  const quantity = quantityTyped(typed, known)
  return Rec.map(FIGURES, (_, figure) => {
    const value = Result.getOrNull(figureTyped(figure, typed, known))
    return value === null || Result.isFailure(quantity) ? null : inPortion(value, quantity.success)
  })
}

// The form read: the portion, or the first field that is wrong, from the top. optional: the macros
// that may stay unknown; the energy never may
export const portionTyped = (
  typed: TypedPortion,
  known: Known,
  optional: ReadonlyArray<Macro>
): Result.Result<Portion, Wrong> =>
  Result.gen(function* () {
    const needed = (figure: Figure) =>
      Result.flatMap(figureTyped(figure, typed, known), (value) =>
        value === null ? Result.fail({ field: figure, words: TO_COMPLETE }) : Result.succeed(value)
      )
    const macro = (figure: Macro) =>
      Arr.contains(optional, figure) ? figureTyped(figure, typed, known) : needed(figure)
    const quantity = yield* quantityTyped(typed, known)
    const kcal = yield* needed('kcal')
    const protein_g = yield* macro('protein')
    const carb_g = yield* macro('carb')
    const fat_g = yield* macro('fat')
    const portion = { nutrients: { kcal, protein_g, carb_g, fat_g }, quantity }
    const refusal = portionRefusal(portion)
    return refusal === null
      ? portion
      : yield* Result.fail({ ...refusal, words: Str.capitalize(refusal.words) })
  })

const NAMES: Record<Figure, string> = {
  kcal: 'l’énergie',
  protein: 'les protéines',
  carb: 'les glucides',
  fat: 'les lipides',
}

// What the form needs and nobody gave; null: nothing
export const missingWords = (known: Known, optional: ReadonlyArray<Macro>): string | null => {
  const needed = ['kcal', ...Arr.difference(MACROS, optional)] as const
  const missing = Arr.filter(needed, (figure) => known.nutrients[FIGURES[figure]] === null)
  return missing.length === 0
    ? null
    : `Il manque ${namesSaid(Arr.map(missing, (figure) => NAMES[figure]))}. Recopie les valeurs de l’étiquette.`
}
