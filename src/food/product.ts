import { Array as Arr, Number as Num, Option, Schema, String as Str } from 'effect'

import type { Code } from './code.ts'
import { MAX_NAME } from './food.ts'
import type { Known } from './portion.ts'

// A product of Open Food Facts, without I/O: what is read of their answer (version 3.6), and what the
// form starts from. Only a figure the pack or its maker gives is taken, for 100 g or 100 ml of the
// product as sold; what they worked out themselves, or give for anything else, is not known.

export interface Product {
  readonly code: Code
  readonly name: string
  // Its figures are for 100 of them
  readonly unit: 'g' | 'ml'
  readonly nutrients: Known['nutrients']
}

const maybe = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))
const FigureJson = maybe(
  Schema.Struct({ value: maybe(Schema.Finite), source: maybe(Schema.String) })
)
type Figure = typeof FigureJson.Type

export const AnswerJson = Schema.Struct({
  product: maybe(
    Schema.Struct({
      product_name: maybe(Schema.String),
      product_name_fr: maybe(Schema.String),
      brands: maybe(Schema.String),
      nutrition: maybe(
        Schema.Struct({
          aggregated_set: maybe(
            Schema.Struct({
              per: maybe(Schema.String),
              preparation: maybe(Schema.String),
              nutrients: maybe(
                Schema.Struct({
                  'energy-kcal': FigureJson,
                  'energy-kj': FigureJson,
                  carbohydrates: FigureJson,
                  proteins: FigureJson,
                  fat: FigureJson,
                })
              ),
            })
          ),
        })
      ),
    })
  ),
})

const READ = ['packaging', 'manufacturer']
const KJ_PER_KCAL = 4.184

// A figure for 100, to 0.1 as the form shows it; null: not said, not read, or not possible
const figureOf = (figure: Figure, max: number, per = 1) => {
  const value = figure?.value ?? null
  if (value === null || !Arr.contains(READ, figure?.source)) {
    return null
  }
  const shown = Num.round(value / per, 1)
  return Num.between(shown, { minimum: 0, maximum: max }) ? shown : null
}

// What they count by, as the app says it; null: neither
const unitOfPer = (per: string | null | undefined) => {
  if (per === '100g') {
    return 'g'
  }
  return per === '100ml' ? 'ml' : null
}

export const productOf = (code: Code, { product }: typeof AnswerJson.Type): Product | null => {
  if (product === undefined || product === null) {
    return null
  }
  const set = product.nutrition?.aggregated_set
  const unit = unitOfPer(set?.per)
  const held = unit !== null && set?.preparation === 'as_sold' ? set.nutrients : null
  const names = Arr.map([product.product_name_fr, product.product_name, product.brands], (name) =>
    Str.trim(name ?? '')
  )
  const name = Option.getOrElse(Arr.findFirst(names, Str.isNonEmpty), () => `Produit ${code}`)
  return {
    code,
    name: Str.slice(name, 0, MAX_NAME),
    unit: unit ?? 'g',
    nutrients: {
      kcal: figureOf(held?.['energy-kcal'], 900) ?? figureOf(held?.['energy-kj'], 900, KJ_PER_KCAL),
      protein_g: figureOf(held?.proteins, 100),
      carb_g: figureOf(held?.carbohydrates, 100),
      fat_g: figureOf(held?.fat, 100),
    },
  }
}

// What the form starts from: the amount eaten is the owner's to say, never a serving of theirs
export const knownOfProduct = ({ nutrients, unit }: Product): Known => ({
  nutrients,
  quantity: { amount: null, per: 100, unit },
})
