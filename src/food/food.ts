import {
  Array as Arr,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from 'effect'

import { freeInstants } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'
import type { Changed } from '../json-files.ts'
import type { MealKind } from '../meals/meal.ts'
import { StatusDay } from '../morning/status.ts'
import { typedNumber } from '../numbers.ts'
import type { FoodRow } from '../tables.ts'
import { fold } from '../words.ts'
import { FoodItemJson } from '../yazio/diary.ts'
import type { FoodItem } from '../yazio/diary.ts'

// The app's own food diary, without I/O, for the server and the browser alike: what a helping holds,
// as Claude read it or as typed, when it was eaten, the foods eaten often, and one file per day in
// data/food/YYYY/ (the source of truth, beside Yazio's days, of the food table). Claude reads a
// food's values per 100 g and its weight; the arithmetic is here.

// What Claude reads of a food: its values per 100 g (or 100 ml). A label rounds each of the three
// macros to 0.5 g, so they can print 101.5 g together
export const Per100gJson = Schema.Struct({
  kcal: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 900 })),
  carb: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  protein: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  fat: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
}).check(
  Schema.makeFilter(
    (per) => per.carb + per.protein + per.fat <= 102 || 'at most 102 g of macros in 100 g'
  )
)

const Name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

export const ReadFoodJson = Schema.Struct({
  name: Name,
  grams: Schema.Finite.check(Schema.isBetween({ minimum: 0.1, maximum: 5000 })),
  // given: the user said it; printed: read on the pack; guessed: by eye
  quantity: Schema.Literals(['given', 'printed', 'guessed']),
  per_100g: Per100gJson,
})
export type ReadFood = typeof ReadFoodJson.Type

const UNITS = ['g', 'ml', 'portion'] as const
type Unit = (typeof UNITS)[number]

const inRange = (minimum: number, maximum: number) => (value: number) =>
  Num.between(value, { minimum, maximum })

// A helping's figures, refused in French; null when they can be
const helpingRefusal = (helping: Pick<Helping, 'nutrients' | 'quantity'>): string | null => {
  const { nutrients, quantity } = helping
  const macros = [nutrients.carb_g, nutrients.protein_g, nutrients.fat_g]
  if (quantity !== null && !Arr.every([quantity.amount, quantity.per], inRange(0.1, 5000))) {
    return 'la quantité va de 0,1 à 5 000.'
  }
  if (
    !inRange(0, 10_000)(nutrients.kcal) ||
    !Arr.every(macros, (g) => g === null || inRange(0, 1000)(g))
  ) {
    return 'ces valeurs ne sont pas possibles.'
  }
  if (quantity === null || quantity.unit === 'portion') {
    return null
  }
  // Figures kept to 0.1 may each be off by 0.05: 2.4 g of oil hold 21.6 kcal
  if (nutrients.kcal > 9 * quantity.per + 0.05) {
    return `pas plus de 900 kcal pour 100 ${quantity.unit}.`
  }
  return Num.sumAll(Arr.map(macros, (g) => g ?? 0)) > 1.02 * quantity.per + 0.15
    ? `pas plus de 102 g de macros pour 100 ${quantity.unit}.`
    : null
}

// The foods one write logs: the call's limit, and the list's, which says it before sending
export const MAX_FOODS = 50

// A helping as the diary takes it: the nutrients are those of `per` units, `amount` what was eaten;
// no quantity: the figures are the whole food's. What is not known stays null, never 0
export const HelpingJson = Schema.Struct({
  name: Name,
  nutrients: Schema.Struct({
    kcal: Schema.Finite,
    carb_g: Schema.NullOr(Schema.Finite),
    protein_g: Schema.NullOr(Schema.Finite),
    fat_g: Schema.NullOr(Schema.Finite),
  }),
  quantity: Schema.NullOr(
    Schema.Struct({ amount: Schema.Finite, per: Schema.Finite, unit: Schema.Literals(UNITS) })
  ),
}).check(Schema.makeFilter((helping) => helpingRefusal(helping) ?? true))
export type Helping = typeof HelpingJson.Type

// A day of the app's diary (its foods' ids are instants)
export const DayFileJson = Schema.Struct({ day: StatusDay, items: Schema.Array(FoodItemJson) })
export type DayFile = typeof DayFileJson.Type

type Added = Pick<FoodItem, 'name' | 'amount' | 'unit'> & {
  readonly nutrients: NonNullable<FoodItem['nutrients']>
}

export const helpingOf = (food: Pick<ReadFood, 'name' | 'grams' | 'per_100g'>): Helping => ({
  name: food.name,
  nutrients: {
    kcal: food.per_100g.kcal,
    carb_g: food.per_100g.carb,
    protein_g: food.per_100g.protein,
    fat_g: food.per_100g.fat,
  },
  quantity: { amount: food.grams, per: 100, unit: 'g' },
})

// The fields of a helping as typed. of null: the figures are the whole food's, its amount in g may
// stay empty
export const TypedHelpingJson = Schema.Struct({
  name: Schema.String,
  amount: Schema.String,
  kcal: Schema.String,
  carb: Schema.String,
  protein: Schema.String,
  fat: Schema.String,
  of: Schema.NullOr(Schema.Struct({ per: Schema.Finite, unit: Schema.Literals(UNITS) })),
})
export type TypedHelping = typeof TypedHelpingJson.Type

// A number as a French field shows it: 2,7
const typed = (value: number | null) => (value === null ? '' : Str.replace('.', ',')(String(value)))

export const typedOf = (helping: Helping): TypedHelping => ({
  name: helping.name,
  amount: typed(helping.quantity?.amount ?? null),
  kcal: typed(helping.nutrients.kcal),
  carb: typed(helping.nutrients.carb_g),
  protein: typed(helping.nutrients.protein_g),
  fat: typed(helping.nutrients.fat_g),
  of: helping.quantity === null ? null : { per: helping.quantity.per, unit: helping.quantity.unit },
})

// An optional field: empty is unknown, else a number; undefined when it is none
const optional = (text: string): number | null | undefined =>
  Str.trim(text) === '' ? null : (typedNumber(text) ?? undefined)

const UNIT_WORDS: Record<Unit, string> = {
  g: 'les grammes',
  ml: 'les millilitres',
  portion: 'les portions',
}

// The fields read on « Ajouter »: name and kcal are enough; refused, said by the food's name
export const helpingTyped = (fields: TypedHelping): Result.Result<Helping, string> => {
  const name = Str.trim(fields.name)
  if (name === '') {
    return Result.fail('Écris le nom de l’aliment.')
  }
  const refused = (why: string) => Result.fail(`${name} : ${why}`)
  const kcal = typedNumber(fields.kcal)
  if (kcal === null) {
    return refused('écris les kcal.')
  }
  const [carb, protein, fat] = Arr.map([fields.carb, fields.protein, fields.fat], optional)
  if (carb === undefined || protein === undefined || fat === undefined) {
    return refused('les macros s’écrivent en chiffres.')
  }
  const amount = optional(fields.amount)
  if (amount === undefined || (amount === null && fields.of !== null)) {
    return refused(`écris ${UNIT_WORDS[fields.of?.unit ?? 'g']}.`)
  }
  const helping: Helping = {
    name: Str.slice(name, 0, 200),
    nutrients: { kcal, carb_g: carb, protein_g: protein, fat_g: fat },
    quantity: quantityOf(amount, fields.of),
  }
  const refusal = helpingRefusal(helping)
  return refusal === null ? Result.succeed(helping) : refused(refusal)
}

// The amount typed against the figures' own: the whole food's figures are those of its amount
const quantityOf = (amount: number | null, of: TypedHelping['of']): Helping['quantity'] => {
  if (amount === null) {
    return null
  }
  return of === null ? { amount, per: amount, unit: 'g' } : { amount, per: of.per, unit: of.unit }
}

const tenth = (value: number | null, times: number) =>
  value === null ? null : Num.round(value * times, 1)

// What the helping eaten holds, to 0.1 as Yazio's: always from the figures read, never from a
// rounded result
export const eaten = (helping: Helping): Added => {
  const { nutrients, quantity } = helping
  const times = quantity === null ? 1 : quantity.amount / quantity.per
  return {
    name: helping.name,
    amount: quantity?.amount ?? null,
    unit: quantity?.unit ?? null,
    nutrients: {
      kcal: Num.round(nutrients.kcal * times, 1),
      carb_g: tenth(nutrients.carb_g, times),
      protein_g: tenth(nutrients.protein_g, times),
      fat_g: tenth(nutrients.fat_g, times),
    },
  }
}

// 4, 4, 9 kcal a gram of carbs, protein and fat: more than 25 % and 30 kcal apart, the figures are
// worth a look (alcohol, 7 kcal a gram, is the usual reason). True when a macro is missing
export const kcalAgree = (nutrients: Helping['nutrients']) => {
  const { carb_g, protein_g, fat_g } = nutrients
  if (carb_g === null || protein_g === null || fat_g === null) {
    return true
  }
  const apart = Math.abs(nutrients.kcal - (4 * carb_g + 4 * protein_g + 9 * fat_g))
  return apart <= 30 || apart <= 0.25 * nutrients.kcal
}

// The meal of a Paris clock
export const mealAt = (clock: string): MealKind => {
  if (clock < '11:00') {
    return 'breakfast'
  }
  if (clock < '15:00') {
    return 'lunch'
  }
  return clock < '18:30' ? 'snack' : 'dinner'
}

// A meal's usual clock, for a food of another day
const USUAL_CLOCKS: Record<MealKind, string> = {
  breakfast: '08:00',
  lunch: '12:30',
  snack: '16:30',
  dinner: '20:00',
}

// When the foods were eaten, as asked at `at` (epoch ms): today by default, its meal by the clock.
// A day to come is refused; another day needs its meal, eaten at its usual clock
export const momentOf = (
  asked: { readonly day?: string | undefined; readonly meal?: MealKind | undefined },
  at: number
): Result.Result<{ day: string; clock: string; meal: MealKind }, string> => {
  const now = parisWall(at)
  const day = asked.day ?? now.day
  if (day > now.day) {
    return Result.fail('Un jour à venir ne se note pas encore.')
  }
  if (day === now.day) {
    return Result.succeed({ day, clock: now.clock, meal: asked.meal ?? mealAt(now.clock) })
  }
  return asked.meal === undefined
    ? Result.fail('Pour un autre jour qu’aujourd’hui, dis le repas.')
    : Result.succeed({ day, clock: USUAL_CLOCKS[asked.meal], meal: asked.meal })
}

const isHelping = Schema.is(HelpingJson)

const unitOf = (unit: string | null) =>
  Option.getOrUndefined(Arr.findFirst(UNITS, (known) => known === unit))

// A row of the food table as a helping of its own portion; none when its figures cannot be one
// (no kcal, a quick entry's unit, figures past a helping's bounds)
const rowHelping = (row: FoodRow): Helping | undefined => {
  const unit = unitOf(row.unit)
  if (row.kcal === null || (row.amount !== null && unit === undefined)) {
    return undefined
  }
  const helping: Helping = {
    name: row.name,
    nutrients: { kcal: row.kcal, carb_g: row.carb_g, protein_g: row.protein_g, fat_g: row.fat_g },
    quantity:
      row.amount === null || unit === undefined
        ? null
        : { amount: row.amount, per: row.amount, unit },
  }
  return isHelping(helping) ? helping : undefined
}

interface Recent {
  readonly uses: number
  // Its latest day and time
  readonly at: string
  readonly helping: Helping
}

// The most used first, then the latest
const BY_USE: Order.Order<Recent> = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (recent: Recent) => recent.uses),
  Order.mapInput(Order.flip(Order.String), (recent: Recent) => recent.at)
)

// The foods eaten most often in `rows` (Yazio's too), one per folded name with its latest portion,
// the most frequent first, then the latest
export const recentHelpings = (
  rows: ReadonlyArray<FoodRow>,
  count: number
): ReadonlyArray<Helping> =>
  pipe(
    Arr.flatMap(rows, (row) => {
      const helping = rowHelping(row)
      return helping === undefined ? [] : [{ row, helping }]
    }),
    Arr.groupBy(({ row }) => fold(Str.trim(row.name))),
    Rec.values,
    Arr.map((group): Recent => {
      const latest = Arr.max(
        group,
        Order.mapInput(Order.String, ({ row }) => `${row.day} ${row.time}`)
      )
      return {
        uses: group.length,
        at: `${latest.row.day} ${latest.row.time}`,
        helping: latest.helping,
      }
    }),
    (recents) => Arr.sort(recents, BY_USE),
    Arr.take(count),
    Arr.map(({ helping }) => helping)
  )

// Its file, relative to data/
export const diaryPath = (day: string) => `food/${Str.slice(day, 0, 4)}/${day}.json`

// The day's file with the foods added, each with an id of its own (the first free instants from
// `at`), at the clock and in the meal said; the answer: the foods as written
export const withFoods = (
  current: DayFile | null,
  added: {
    readonly when: { readonly day: string; readonly clock: string; readonly meal: MealKind }
    readonly at: number
    readonly foods: ReadonlyArray<Helping>
  }
): Changed<DayFile, ReadonlyArray<FoodItem>> => {
  const items = current?.items ?? []
  const ids = freeInstants(new Set(Arr.map(items, (item) => item.id)), added.at, added.foods.length)
  const foods = Arr.map(Arr.zip(added.foods, ids), ([helping, id]) => ({
    id,
    time: `${added.when.day} ${added.when.clock}:00`,
    meal: added.when.meal,
    ...eaten(helping),
  }))
  return { next: { day: added.when.day, items: [...items, ...foods] }, answer: foods }
}

// The day's file without the food of that id; the answer: the food removed
export const withoutFood = (
  current: DayFile | null,
  id: Instant
): Result.Result<Changed<DayFile, FoodItem>, string> => {
  const food = Arr.findFirst(current?.items ?? [], (item) => item.id === id)
  if (current === null || Option.isNone(food)) {
    return Result.fail('Cet aliment n’est plus dans le journal de ce jour.')
  }
  return Result.succeed({
    next: { day: current.day, items: Arr.filter(current.items, (item) => item.id !== id) },
    answer: food.value,
  })
}
