import { addDays } from '../days.ts'
import { MEAL_KINDS, type MealKind } from '../meals/meal.ts'

// What the user ate, from the food table (their Yazio diary, see yazio/diary.ts), without I/O: a
// day's totals, by meal with its entries, and the days before it. An entry Yazio no longer knows
// counts for nothing.

export interface FoodEntry {
  readonly day: string
  // When it was logged, Yazio's local YYYY-MM-DD HH:MM:SS
  readonly time: string
  readonly meal: MealKind
  readonly name: string
  readonly amount: number | null
  readonly unit: string | null
  readonly kcal: number | null
  readonly carb_g: number | null
  readonly protein_g: number | null
  readonly fat_g: number | null
}

export interface EatenTotals {
  readonly kcal: number
  readonly carb_g: number
  readonly protein_g: number
  readonly fat_g: number
}

export interface EatenMeal extends EatenTotals {
  readonly meal: MealKind
  // In the order logged
  readonly entries: ReadonlyArray<FoodEntry>
}

export interface EatenDay extends EatenTotals {
  readonly day: string
  // Nothing logged that day: not « nothing eaten »
  readonly logged: boolean
}

export interface Eaten extends EatenDay {
  // The meals logged, breakfast to dinner
  readonly meals: ReadonlyArray<EatenMeal>
}

// The days shown before today, today included
export const EATEN_DAYS = 7

const round = (value: number) => Math.round(value)

const totalsOf = (entries: ReadonlyArray<FoodEntry>): EatenTotals => {
  const sum = (pick: (entry: FoodEntry) => number | null) =>
    round(entries.reduce((total, entry) => total + (pick(entry) ?? 0), 0))
  return {
    kcal: sum((entry) => entry.kcal),
    carb_g: sum((entry) => entry.carb_g),
    protein_g: sum((entry) => entry.protein_g),
    fat_g: sum((entry) => entry.fat_g),
  }
}

// `day` as eaten, from its entries (any day's may be given)
export const eatenOn = (entries: ReadonlyArray<FoodEntry>, day: string): Eaten => {
  const ofDay = entries
    .filter((entry) => entry.day === day)
    .toSorted((a, b) => a.time.localeCompare(b.time))
  return {
    day,
    logged: ofDay.length > 0,
    ...totalsOf(ofDay),
    meals: MEAL_KINDS.flatMap((meal) => {
      const ofMeal = ofDay.filter((entry) => entry.meal === meal)
      return ofMeal.length === 0 ? [] : [{ meal, ...totalsOf(ofMeal), entries: ofMeal }]
    }),
  }
}

// The EATEN_DAYS days up to `today`, oldest first
export const eatenDays = (
  entries: ReadonlyArray<FoodEntry>,
  today: string
): ReadonlyArray<EatenDay> =>
  Array.from({ length: EATEN_DAYS }, (_, index) => {
    const { meals: _meals, ...day } = eatenOn(entries, addDays(today, index - (EATEN_DAYS - 1)))
    return day
  })
