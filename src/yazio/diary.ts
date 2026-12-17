import { Option, Result, Schema } from 'effect'

import { MEAL_KINDS, type MealKind } from '../meals/meal.ts'
import type { food } from '../schema.ts'

// The Yazio diary, without I/O: Yazio's answers decoded, a day's entries with their nutrients, one
// file per day in data/yazio/YYYY/YYYY-MM-DD.json (the source of truth of the food table). A
// product's nutrients are per g or ml, a recipe's per portion, a quick entry's its own: each entry
// is stored with what its amount holds. A day's file keeps Yazio's own totals of the day, which
// tell the next sync whether the day changed.

export const FOOD_DIR = 'yazio'

// Its file, relative to data/
export const foodPath = (day: string) => `${FOOD_DIR}/${day.slice(0, 4)}/${day}.json`

const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))

// The tokens

const TokenAnswer = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.String,
  // Seconds
  expires_in: Schema.Finite,
})
const decodeTokenAnswer = Schema.decodeUnknownOption(TokenAnswer)

export const YazioTokensJson = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.String,
  // ISO 8601
  expires_at: Schema.String,
})
export type YazioTokens = typeof YazioTokensJson.Type

// The token endpoint's answer, null without its tokens
export const tokensOf = (answer: unknown, nowMs: number): YazioTokens | null =>
  Option.match(decodeTokenAnswer(answer), {
    onNone: () => null,
    onSome: (token) => ({
      access_token: token.access_token,
      refresh_token: token.refresh_token,
      expires_at: new Date(nowMs + token.expires_in * 1000).toISOString(),
    }),
  })

// Refreshed 15 minutes before it expires: a sync's calls never meet the end
export const expiresSoon = (tokens: YazioTokens, nowMs: number) =>
  Date.parse(tokens.expires_at) - nowMs < 15 * 60 * 1000

// The nutrients

export const TotalsJson = Schema.Struct({
  kcal: Schema.Finite,
  carb_g: Schema.Finite,
  protein_g: Schema.Finite,
  fat_g: Schema.Finite,
})
export type Totals = typeof TotalsJson.Type

export const NO_TOTALS: Totals = { kcal: 0, carb_g: 0, protein_g: 0, fat_g: 0 }

const round1 = (value: number) => Math.round(value * 10) / 10

// Yazio's nutrients: { 'energy.energy': kcal, 'nutrient.carb': g, … }, a number or nothing each
const NutrientsJson = Schema.Record(Schema.String, Schema.Unknown)
type Nutrients = typeof NutrientsJson.Type

const KEYS = {
  kcal: 'energy.energy',
  carb_g: 'nutrient.carb',
  protein_g: 'nutrient.protein',
  fat_g: 'nutrient.fat',
} as const

// The nutrients times `factor`, each rounded to 0.1; none without the energy
const totalsOf = (nutrients: Nutrients, factor: number): Totals | null => {
  const value = (key: string) => {
    const raw = nutrients[key]
    return typeof raw === 'number' && Number.isFinite(raw) ? raw * factor : null
  }
  const kcal = value(KEYS.kcal)
  if (kcal === null) return null
  return {
    kcal: round1(kcal),
    carb_g: round1(value(KEYS.carb_g) ?? 0),
    protein_g: round1(value(KEYS.protein_g) ?? 0),
    fat_g: round1(value(KEYS.fat_g) ?? 0),
  }
}

// Yazio's answers

const Amount = Schema.optional(Schema.NullOr(Schema.Finite))

// /user/consumed-items/nutrients-daily: one total per day (a day without entries may be missing)
const DailyNutrients = Schema.Array(
  Schema.Struct({
    date: Schema.String,
    energy: Amount,
    carb: Amount,
    protein: Amount,
    fat: Amount,
  })
)
const decodeDailyNutrients = Schema.decodeUnknownOption(DailyNutrients)

// Yazio's totals by day, null when the answer is not one
export const dailyTotalsOf = (answer: unknown): ReadonlyMap<string, Totals> | null =>
  Option.match(decodeDailyNutrients(answer), {
    onNone: () => null,
    onSome: (days) =>
      new Map(
        days.map((day) => [
          day.date.slice(0, 10),
          {
            kcal: round1(day.energy ?? 0),
            carb_g: round1(day.carb ?? 0),
            protein_g: round1(day.protein ?? 0),
            fat_g: round1(day.fat ?? 0),
          },
        ])
      ),
  })

const sameTotals = (a: Totals, b: Totals) =>
  a.kcal === b.kcal && a.carb_g === b.carb_g && a.protein_g === b.protein_g && a.fat_g === b.fat_g

const isEmpty = (totals: Totals) => sameTotals(totals, NO_TOTALS)

// The days to fetch again: those Yazio's totals no longer match the file's, a day logged without a
// file, a file whose day Yazio emptied
export const daysToFetch = (
  days: ReadonlyArray<string>,
  remote: ReadonlyMap<string, Totals>,
  stored: ReadonlyMap<string, Totals>
) =>
  days.filter((day) => {
    const yazio = remote.get(day) ?? NO_TOTALS
    const saved = stored.get(day)
    return saved === undefined ? !isEmpty(yazio) : !sameTotals(yazio, saved)
  })

// An entry's common part: its id, when it was logged, its meal
const Entry = {
  id: Schema.String,
  date: Schema.String,
  daytime: Schema.String,
}

// /user/consumed-items?date=: the products, recipe portions and quick entries of a day
const ConsumedItemsJson = Schema.Struct({
  products: Schema.optional(
    Schema.Array(
      Schema.Struct({
        ...Entry,
        product_id: Schema.String,
        // In the product's base unit (g or ml)
        amount: Schema.Finite,
      })
    )
  ),
  recipe_portions: Schema.optional(
    Schema.Array(
      Schema.Struct({ ...Entry, recipe_id: Schema.String, portion_count: Schema.Finite })
    )
  ),
  simple_products: Schema.optional(
    Schema.Array(Schema.Struct({ ...Entry, name: Schema.String, nutrients: NutrientsJson }))
  ),
})
export type ConsumedItems = typeof ConsumedItemsJson.Type
export const decodeConsumedItems = Schema.decodeUnknownOption(ConsumedItemsJson)

// The products and the recipes a day's entries name
export const referencesOf = (consumed: ConsumedItems) => ({
  products: [...new Set((consumed.products ?? []).map((entry) => entry.product_id))],
  recipes: [...new Set((consumed.recipe_portions ?? []).map((entry) => entry.recipe_id))],
})

// /products/{id}: its nutrients per g or ml of its base unit
const ProductJson = Schema.Struct({
  name: Schema.String,
  nutrients: NutrientsJson,
  base_unit: Schema.optional(Schema.NullOr(Schema.String)),
})
export type Product = typeof ProductJson.Type
export const decodeProduct = Schema.decodeUnknownOption(ProductJson)

// /recipes/{id}: its nutrients per portion
const RecipeJson = Schema.Struct({ name: Schema.String, nutrients: NutrientsJson })
export type Recipe = typeof RecipeJson.Type
export const decodeRecipe = Schema.decodeUnknownOption(RecipeJson)

// The day's file

const MealKindJson = Schema.Literals(MEAL_KINDS)

export const FoodItemJson = Schema.Struct({
  id: Schema.String,
  // When it was logged, Yazio's local YYYY-MM-DD HH:MM:SS
  time: Schema.String,
  meal: MealKindJson,
  name: Schema.String,
  amount: Schema.NullOr(Schema.Finite),
  unit: Schema.NullOr(Schema.String),
  // Of the amount; null when Yazio no longer knows the product or the recipe
  nutrients: Schema.NullOr(TotalsJson),
})
export type FoodItem = typeof FoodItemJson.Type

export const FoodDayJson = Schema.Struct({
  day: Day,
  // Yazio's own totals of the day when it was fetched
  totals: TotalsJson,
  items: Schema.Array(FoodItemJson),
  // ISO 8601
  fetched_at: Schema.String,
})
export type FoodDay = typeof FoodDayJson.Type
export const decodeFoodDay = Schema.decodeUnknownOption(FoodDayJson)

// Yazio's meals are the meal log's; an unknown one is a snack
const mealOf = (daytime: string): MealKind =>
  (MEAL_KINDS as ReadonlyArray<string>).includes(daytime) ? (daytime as MealKind) : 'snack'

const UNKNOWN = 'Aliment inconnu de Yazio'

// A day's entries with what each holds, in the order logged. `products` and `recipes`: those
// Yazio answered, by id (a missing one leaves its entry without nutrients)
export const itemsOf = (
  consumed: ConsumedItems,
  products: ReadonlyMap<string, Product>,
  recipes: ReadonlyMap<string, Recipe>
): ReadonlyArray<FoodItem> => {
  const items: Array<FoodItem> = [
    ...(consumed.products ?? []).map((entry): FoodItem => {
      const product = products.get(entry.product_id)
      return {
        id: entry.id,
        time: entry.date,
        meal: mealOf(entry.daytime),
        name: product?.name ?? UNKNOWN,
        amount: round1(entry.amount),
        unit: product?.base_unit ?? 'g',
        nutrients: product === undefined ? null : totalsOf(product.nutrients, entry.amount),
      }
    }),
    ...(consumed.recipe_portions ?? []).map((entry): FoodItem => {
      const recipe = recipes.get(entry.recipe_id)
      return {
        id: entry.id,
        time: entry.date,
        meal: mealOf(entry.daytime),
        name: recipe?.name ?? UNKNOWN,
        amount: entry.portion_count,
        unit: 'portion',
        nutrients: recipe === undefined ? null : totalsOf(recipe.nutrients, entry.portion_count),
      }
    }),
    ...(consumed.simple_products ?? []).map((entry): FoodItem => ({
      id: entry.id,
      time: entry.date,
      meal: mealOf(entry.daytime),
      name: entry.name,
      amount: null,
      unit: null,
      nutrients: totalsOf(entry.nutrients, 1),
    })),
  ]
  return items.toSorted((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id))
}

// The ingest's part

export type FoodRow = typeof food.$inferSelect

const rowsOf = (file: {
  readonly path: string
  readonly json: Option.Option<unknown>
}): Result.Result<ReadonlyArray<FoodRow>, string> =>
  Option.match(Option.flatMap(file.json, decodeFoodDay), {
    onNone: () => Result.fail('not a Yazio day'),
    onSome: (day) =>
      foodPath(day.day) === file.path
        ? Result.succeed(
            day.items.map((item) => ({
              day: day.day,
              id: item.id,
              time: item.time,
              meal: item.meal,
              name: item.name,
              amount: item.amount,
              unit: item.unit,
              kcal: item.nutrients?.kcal ?? null,
              carb_g: item.nutrients?.carb_g ?? null,
              protein_g: item.nutrients?.protein_g ?? null,
              fat_g: item.nutrients?.fat_g ?? null,
            }))
          )
        : Result.fail(`not a Yazio day: its name is not its day (${day.day})`),
  })

// The food table from the day files read, and why each refused file was
export const foodRows = (
  files: ReadonlyArray<{ readonly path: string; readonly json: Option.Option<unknown> }>
) => {
  const outcomes = files.map((file) => [file.path, rowsOf(file)] as const)
  return {
    rows: outcomes.flatMap(([, outcome]) => (Result.isSuccess(outcome) ? outcome.success : [])),
    errors: new Map(
      outcomes.flatMap(([path, outcome]) =>
        Result.isFailure(outcome) ? [[path, outcome.failure] as const] : []
      )
    ),
  }
}
