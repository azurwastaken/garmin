import {
  Array as Arr,
  Equal,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  Struct,
  pipe,
} from 'effect'

import { freeInstants } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'
import type { Changed } from '../json-files.ts'
import type { MealKind } from '../meals/meal.ts'
import { StatusDay } from '../morning/status.ts'
import { fieldNumber, typedNumber } from '../numbers.ts'
import type { FoodRow } from '../tables.ts'
import { fold, isSameText } from '../words.ts'
import { FoodItemJson } from '../yazio/diary.ts'
import type { FoodItem } from '../yazio/diary.ts'

// The app's own food diary, without I/O, for the server and the browser alike: what a helping holds,
// as Claude read it or as typed, when it was eaten, the foods eaten often, and one file per day in
// data/food/YYYY/ (the source of truth, beside Yazio's days, of the food table), its foods added, put
// right, copied from a past meal and removed. Claude reads a food's values per 100 g and its weight;
// the arithmetic is here.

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

export const MAX_NAME = 200
const Name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_NAME))

export const ReadFoodJson = Schema.Struct({
  name: Name,
  grams: Schema.Finite.check(Schema.isBetween({ minimum: 0.1, maximum: 5000 })),
  // given: the user said it; printed: read on the pack; guessed: by eye
  quantity: Schema.Literals(['given', 'printed', 'guessed']),
  per_100g: Per100gJson,
})
export type ReadFood = typeof ReadFoodJson.Type

const UNITS = ['g', 'ml', 'portion'] as const
export type Unit = (typeof UNITS)[number]

const inRange = (minimum: number, maximum: number) => (value: number) =>
  Num.between(value, { minimum, maximum })

// The fields of a portion, from the top of its form down
export const PORTION_FIELDS = ['amount', 'kcal', 'protein', 'carb', 'fat'] as const
export type PortionField = (typeof PORTION_FIELDS)[number]

// What is wrong, in French, and the field it is about
export interface Wrong {
  readonly field: PortionField
  readonly words: string
}

// What was eaten of a food: the nutrients are those of `per` units, `amount` what was eaten; no
// quantity: the figures are the whole food's. What is not known stays null, never 0
const AnyPortion = Schema.Struct({
  nutrients: Schema.Struct({
    kcal: Schema.Finite,
    carb_g: Schema.NullOr(Schema.Finite),
    protein_g: Schema.NullOr(Schema.Finite),
    fat_g: Schema.NullOr(Schema.Finite),
  }),
  quantity: Schema.NullOr(
    Schema.Struct({ amount: Schema.Finite, per: Schema.Finite, unit: Schema.Literals(UNITS) })
  ),
})
export type Portion = typeof AnyPortion.Type

// A portion's figures, refused on the first field that is wrong; null when they can be
export const portionRefusal = ({ nutrients, quantity }: Portion): Wrong | null => {
  if (quantity !== null && !Arr.every([quantity.amount, quantity.per], inRange(0.1, 5000))) {
    return { field: 'amount', words: 'la quantité va de 0,1 à 5 000.' }
  }
  const macros = [
    ['protein', nutrients.protein_g],
    ['carb', nutrients.carb_g],
    ['fat', nutrients.fat_g],
  ] as const
  const impossible = inRange(0, 10_000)(nutrients.kcal)
    ? Option.map(
        Arr.findFirst(macros, ([, g]) => g !== null && !inRange(0, 1000)(g)),
        ([field]) => field
      )
    : Option.some('kcal' as const)
  if (Option.isSome(impossible)) {
    return { field: impossible.value, words: 'ces valeurs ne sont pas possibles.' }
  }
  if (quantity === null || quantity.unit === 'portion') {
    return null
  }
  // Figures kept to 0.1 may each be off by 0.05: 2.4 g of oil hold 21.6 kcal
  if (nutrients.kcal > 9 * quantity.per + 0.05) {
    return { field: 'kcal', words: `pas plus de 900 kcal pour 100 ${quantity.unit}.` }
  }
  return Num.sumAll(Arr.map(macros, ([, g]) => g ?? 0)) > 1.02 * quantity.per + 0.15
    ? { field: 'protein', words: `pas plus de 102 g de macros pour 100 ${quantity.unit}.` }
    : null
}
const possible = Schema.makeFilter((portion: Portion) => portionRefusal(portion)?.words ?? true)

// The foods one write logs: the call's limit, and the list's, which says it before sending
export const MAX_FOODS = 50

// A portion, and a helping as the diary takes it: a portion and its food's name
export const PortionJson = AnyPortion.check(possible)
export const HelpingJson = Schema.Struct({ name: Name, ...AnyPortion.fields }).check(possible)
export type Helping = typeof HelpingJson.Type

// What an entry of the diary holds: its amount and the totals of that amount
const HELD = ['amount', 'nutrients', 'unit'] as const
export const HeldJson = FoodItemJson.mapFields(Struct.pick(HELD))
export type Held = typeof HeldJson.Type
export const heldOf = (food: Held): Held => Struct.pick(food, HELD)

// A day of the app's diary (its foods' ids are instants)
export const DayFileJson = Schema.Struct({ day: StatusDay, items: Schema.Array(FoodItemJson) })
export type DayFile = typeof DayFileJson.Type

// A food of a day, before it has its id, its hour and its meal
export type Food = Held & Pick<FoodItem, 'name'>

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

export const typedOf = (helping: Helping): TypedHelping => ({
  name: helping.name,
  amount: fieldNumber(helping.quantity?.amount ?? null),
  kcal: fieldNumber(helping.nutrients.kcal),
  carb: fieldNumber(helping.nutrients.carb_g),
  protein: fieldNumber(helping.nutrients.protein_g),
  fat: fieldNumber(helping.nutrients.fat_g),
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
    name: Str.slice(name, 0, MAX_NAME),
    nutrients: { kcal, carb_g: carb, protein_g: protein, fat_g: fat },
    quantity: quantityOf(amount, fields.of),
  }
  const refusal = portionRefusal(helping)
  return refusal === null ? Result.succeed(helping) : refused(refusal.words)
}

// The amount typed against the figures' own: the whole food's figures are those of its amount
const quantityOf = (amount: number | null, of: TypedHelping['of']): Helping['quantity'] => {
  if (amount === null) {
    return null
  }
  return of === null ? { amount, per: amount, unit: 'g' } : { amount, per: of.per, unit: of.unit }
}

// A figure given for `per` units, in the amount eaten, to 0.1 as Yazio's; the whole food's as it is
export const inPortion = (value: number, quantity: Portion['quantity']) =>
  Num.round(quantity === null ? value : (value * quantity.amount) / quantity.per, 1)

// What a portion holds: always from the figures read, never from a rounded result
export const portionEaten = ({ nutrients, quantity }: Portion) => {
  const macro = (value: number | null) => (value === null ? null : inPortion(value, quantity))
  return {
    amount: quantity?.amount ?? null,
    unit: quantity?.unit ?? null,
    nutrients: {
      kcal: inPortion(nutrients.kcal, quantity),
      carb_g: macro(nutrients.carb_g),
      protein_g: macro(nutrients.protein_g),
      fat_g: macro(nutrients.fat_g),
    },
  }
}

export const eaten = (helping: Helping) => ({ name: helping.name, ...portionEaten(helping) })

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

// A meal's usual clock
export const USUAL_CLOCKS: Record<MealKind, string> = {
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

export const unitOf = (unit: string | null) =>
  Option.getOrUndefined(Arr.findFirst(UNITS, (known) => known === unit))

// A row of the food table as the food it is; without its kcal, its file gave no figure at all
export const foodOf = (row: FoodRow): Food => ({
  name: row.name,
  amount: row.amount,
  unit: row.unit,
  nutrients:
    row.kcal === null
      ? null
      : { kcal: row.kcal, carb_g: row.carb_g, protein_g: row.protein_g, fat_g: row.fat_g },
})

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

// Foods going into a meal of a day, at a clock; at (epoch ms): when they are written
export interface Filing<A> {
  readonly when: { readonly day: string; readonly clock: string; readonly meal: MealKind }
  readonly at: number
  readonly foods: ReadonlyArray<A>
}

const placeOf = ({ day, clock, meal }: Filing<Food>['when']) => ({
  time: `${day} ${clock}:00`,
  meal,
})

// The day's file with the foods added, each with an id of its own (the first free instants from
// `at`), at the clock and in the meal said; the answer: the foods as written
const filed = (
  current: DayFile | null,
  { when, at, foods }: Filing<Food>
): Changed<DayFile, ReadonlyArray<FoodItem>> => {
  const items = current?.items ?? []
  const ids = freeInstants(new Set(Arr.map(items, (item) => item.id)), at, foods.length)
  const added = Arr.map(Arr.zip(foods, ids), ([food, id]) => ({
    id,
    ...placeOf(when),
    ...food,
  }))
  return { next: { day: when.day, items: [...items, ...added] }, answer: added }
}

// What one call logs, `meal` the one it asks for. id: its one food's, drawn by the form that sends it
interface Logging extends Filing<Helping> {
  readonly foods: Arr.NonEmptyReadonlyArray<Helping>
  readonly id?: Instant | undefined
  readonly meal?: MealKind | undefined
}

// A food its form sends again is the same one, put right where it is, at its hour and in its meal
// unless it is asked into another. That form's clock is not the server's: an id another food has
// already is left to it
export const withFoods = (
  current: DayFile | null,
  { id, meal, when, at, foods: helpings }: Logging
): Changed<DayFile, ReadonlyArray<FoodItem>> => {
  const items = current?.items ?? []
  const foods = Arr.map(helpings, eaten)
  const [food] = foods
  return Option.match(
    Arr.findFirst(items, (item) => item.id === id && item.name === food.name),
    {
      onNone: () => filed(current, { when, at: id === undefined ? at : Date.parse(id), foods }),
      onSome: (sent) => {
        const isMoved = meal !== undefined && meal !== sent.meal
        const saved = { ...putRight(sent, food), ...(isMoved && placeOf(when)) }
        return {
          next: {
            day: when.day,
            items: Arr.map(items, (item) => (item.id === id ? saved : item)),
          },
          answer: [saved],
        }
      },
    }
  )
}

const isSamePortion = (one: Food, other: Food) =>
  isSameText(one.name, other.name) && one.amount === other.amount && one.unit === other.unit

// A past meal copied into the day's: refused without a food, or when that meal already has as many
// of each (a second press, a second window, an answer lost)
export const withMeal = (
  current: DayFile | null,
  filing: Filing<Food>
): Result.Result<Changed<DayFile, ReadonlyArray<FoodItem>>, string> => {
  const { foods, when } = filing
  if (foods.length === 0) {
    return Result.fail('Ce repas n’a plus d’aliment à copier.')
  }
  const there = Arr.filter(current?.items ?? [], (item) => item.meal === when.meal)
  const isThere = Arr.every(foods, (food) => {
    const count = (list: ReadonlyArray<Food>) =>
      Arr.filter(list, (one) => isSamePortion(one, food)).length
    return count(there) >= count(foods)
  })
  return isThere
    ? Result.fail('Ces aliments sont déjà notés aujourd’hui pour ce repas.')
    : Result.succeed(filed(current, filing))
}

export const FOOD_GONE = 'Cet aliment n’est plus dans le journal de ce jour.'

// A food of the day, by its id
const foodIn = (current: DayFile | null, id: Instant) =>
  Result.fromOption(
    Option.flatMap(Option.fromNullOr(current), (file) =>
      Option.map(
        Arr.findFirst(file.items, (item) => item.id === id),
        (food) => ({ file, food })
      )
    ),
    () => FOOD_GONE
  )

// What became of a correction. replaced: the food with what the page had of it, so that a second
// press answers as the first; changed: put right in another window since, the food as it is now
export type Corrected =
  | { readonly kind: 'corrected'; readonly saved: FoodItem; readonly replaced: FoodItem }
  | { readonly kind: 'changed'; readonly food: FoodItem }

// A food holding `to`, its amount kept when none was asked
export const putRight = <A extends Held>(food: A, to: Held): A => ({
  ...food,
  ...(to.amount === null ? { nutrients: to.nutrients } : to),
})

// The day's file with that food holding `to` where it held `was`, its name, its hour, its meal and
// its place kept; the same file when the food has changed
export const withCorrection = (
  current: DayFile | null,
  { id, was, to }: { readonly id: Instant; readonly was: Held; readonly to: Held }
): Result.Result<Changed<DayFile, Corrected>, string> =>
  Result.map(foodIn(current, id), ({ file, food }) => {
    const saved = putRight(food, to)
    if (!Equal.equals(food, saved) && !Equal.equals(heldOf(food), was)) {
      return { next: file, answer: { kind: 'changed', food } }
    }
    return {
      next: { ...file, items: Arr.map(file.items, (item) => (item.id === id ? saved : item)) },
      answer: { kind: 'corrected', saved, replaced: { ...food, ...was } },
    }
  })

// The day's file without the food of that id; the answer: the food removed
export const withoutFood = (
  current: DayFile | null,
  id: Instant
): Result.Result<Changed<DayFile, FoodItem>, string> =>
  Result.map(foodIn(current, id), ({ file, food }) => ({
    next: { ...file, items: Arr.filter(file.items, (item) => item.id !== id) },
    answer: food,
  }))
