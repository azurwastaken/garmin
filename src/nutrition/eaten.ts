import { Array as Arr, Number as Num, Record as Rec, Struct, pipe } from 'effect'

import { addDays } from '../days.ts'
import { MEAL_KINDS } from '../meals/meal.ts'
import type { MealKind } from '../meals/meal.ts'
import { mean, round } from '../numbers.ts'
import type { FoodRow } from '../tables.ts'

// What the user ate, from the food table (the app's own diary and Yazio's, see food/food.ts and
// yazio/diary.ts), without I/O: a day's totals, by meal with its entries, and the days before it.
// A nutrient an entry does not give counts for nothing, and its total says so: it is at least what
// it shows.

export type FoodEntry = FoodRow

const NUTRIENTS = ['kcal', 'carb_g', 'protein_g', 'fat_g'] as const
type Nutrient = (typeof NUTRIENTS)[number]

interface EatenTotals {
  readonly kcal: number
  readonly carb_g: number
  readonly protein_g: number
  readonly fat_g: number
  // The totals one of the entries does not give (kcal: a product Yazio no longer knows)
  readonly partial: ReadonlyArray<Nutrient>
}

interface EatenMeal extends EatenTotals {
  readonly meal: MealKind
  // In the order logged
  readonly entries: ReadonlyArray<FoodEntry>
}

export interface EatenDay extends EatenTotals {
  readonly day: string
  // False: nothing logged that day, which is not « nothing eaten »
  readonly logged: boolean
}

export interface Eaten extends EatenDay {
  // The meals logged, breakfast to dinner
  readonly meals: ReadonlyArray<EatenMeal>
}

// The days shown, today included
export const EATEN_DAYS = 7

const totalsOf = (entries: ReadonlyArray<FoodEntry>): EatenTotals => {
  const sum = (nutrient: Nutrient) =>
    Math.round(Num.sumAll(Arr.map(entries, (entry) => entry[nutrient] ?? 0)))
  return {
    kcal: sum('kcal'),
    carb_g: sum('carb_g'),
    protein_g: sum('protein_g'),
    fat_g: sum('fat_g'),
    partial: Arr.filter(NUTRIENTS, (nutrient) =>
      Arr.some(entries, (entry) => entry[nutrient] === null)
    ),
  }
}

// `day` as eaten, from its entries in the order logged (any other day's are left out)
export const eatenOn = (entries: ReadonlyArray<FoodEntry>, day: string): Eaten => {
  const ofDay = Arr.filter(entries, (entry) => entry.day === day)
  return {
    day,
    logged: ofDay.length > 0,
    ...totalsOf(ofDay),
    meals: pipe(
      MEAL_KINDS,
      Arr.map((meal) => {
        const ofMeal = Arr.filter(ofDay, (entry) => entry.meal === meal)
        return { meal, ...totalsOf(ofMeal), entries: ofMeal }
      }),
      Arr.filter(({ entries: ofMeal }) => ofMeal.length > 0)
    ),
  }
}

// The EATEN_DAYS days up to `today`, oldest first
export const eatenDays = (
  entries: ReadonlyArray<FoodEntry>,
  today: string
): ReadonlyArray<EatenDay> =>
  Arr.makeBy(EATEN_DAYS, (index) =>
    Struct.omit(eatenOn(entries, addDays(today, index - (EATEN_DAYS - 1))), ['meals'])
  )

// Under so many days noted, no mean: it would speak of a few meals
export const PROTEIN_DAYS = 7

export interface ProteinDays {
  readonly from: string
  readonly to: string
  // The days that count
  readonly noted: number
  // Null under PROTEIN_DAYS of them
  readonly mean_g: number | null
}

// The protein eaten a day, over the days of a window noted whole enough: each food gives its own, and
// the kcal reach half of the day's base. A breakfast alone is not a day
export const proteinDays = (
  entries: ReadonlyArray<FoodEntry>,
  { from, to }: { readonly from: string; readonly to: string },
  baseOf: (day: string) => number
): ProteinDays => {
  const counted = pipe(
    entries,
    Arr.filter(({ day }) => from <= day && day <= to),
    Arr.groupBy(({ day }) => day),
    Rec.toEntries,
    Arr.flatMap(([day, foods]) => {
      const { kcal, protein_g, partial } = totalsOf(foods)
      return Arr.contains(partial, 'protein_g') || kcal < baseOf(day) / 2 ? [] : [protein_g]
    })
  )
  const noted = counted.length
  return { from, to, noted, mean_g: noted < PROTEIN_DAYS ? null : round(mean(counted), 0) }
}
