import { describe, expect, prop, test } from '@effect/vitest'
import { Arbitrary, Result, Schema } from 'effect'

import { portionEaten } from './food.ts'
import type { Held, Portion, Wrong } from './food.ts'
import {
  knownOf,
  missingWords,
  portionHeld,
  portionShown,
  portionTyped,
  unknownMacros,
} from './portion.ts'
import type { Known, TypedPortion } from './portion.ts'

// Oats as the diary keeps them: 50 g, and what 50 g hold
const OATS: Held = {
  amount: 50,
  unit: 'g',
  nutrients: { kcal: 190, carb_g: 32.5, protein_g: 6, fat_g: 4 },
}
// A dish without its amount, two of its macros never known
const DISH: Held = {
  amount: null,
  unit: null,
  nutrients: { kcal: 640, carb_g: null, protein_g: 30, fat_g: null },
}
const SOUP: Held = {
  amount: 1.5,
  unit: 'portion',
  nutrients: { kcal: 301, carb_g: 30, protein_g: 12, fat_g: null },
}
// Copied from Yazio, which no longer knew it
const BARE: Held = { amount: 30, unit: 'g', nutrients: null }
// A product of which two figures were not given, its amount still to say
const YOGHURT: Known = {
  nutrients: { kcal: 62, carb_g: 4.7, protein_g: null, fat_g: null },
  quantity: { amount: null, per: 100, unit: 'g' },
}

// A form opened on `known`, these fields typed over what it shows
const typed = (
  known: Known,
  changes: Partial<TypedPortion>,
  optional = unknownMacros(known)
): Result.Result<Portion, Wrong> =>
  portionTyped({ ...portionShown(known), ...changes }, known, optional)

// What would be saved of it
const saved = (food: Held, changes: Partial<TypedPortion>) =>
  Result.map(typed(knownOf(food), changes), portionEaten)

// What a portion shows of what is saved
const shownOf = ({ nutrients }: ReturnType<typeof portionEaten>) => ({
  kcal: nutrients.kcal,
  protein: nutrients.protein_g,
  carb: nutrients.carb_g,
  fat: nutrients.fat_g,
})

// Entries as the diary keeps them, an amount and its totals to 0.1, made from what 100 of them (or
// one portion) hold
const upTo = (maximum: number) =>
  Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum })))
const maybe = (maximum: number) =>
  Arbitrary.map(upTo(maximum * 11), (tenths) => (tenths > maximum * 10 ? null : tenths / 10))
const entries = Arbitrary.map(
  Arbitrary.all({
    unit: Arbitrary.schema(Schema.Literals(['g', 'ml', 'portion'])),
    tenths: upTo(8000),
    carb_g: maybe(40),
    protein_g: maybe(20),
    fat_g: maybe(40),
  }),
  ({ unit, tenths, carb_g, protein_g, fat_g }) =>
    portionEaten({
      nutrients: {
        kcal: 4 * (carb_g ?? 7) + 4 * (protein_g ?? 7) + 9 * (fat_g ?? 7),
        carb_g,
        protein_g,
        fat_g,
      },
      quantity:
        unit === 'portion'
          ? { amount: (1 + (tenths % 60)) / 10, per: 1, unit }
          : { amount: (1 + tenths) / 10, per: 100, unit },
    })
)
const MANY = { arbitrary: { runs: 5000 } }

describe('an entry for 100 g, and back', () => {
  test.for<[string, Held, TypedPortion]>([
    ['oats', OATS, { amount: '50', kcal: '380', protein: '12', carb: '65', fat: '8' }],
    ['a portion', SOUP, { amount: '1,5', kcal: '200,7', protein: '8', carb: '20', fat: '' }],
    ['a whole dish', DISH, { amount: '', kcal: '640', protein: '30', carb: '', fat: '' }],
    ['no figure', BARE, { amount: '30', kcal: '', protein: '', carb: '', fat: '' }],
  ])('%s', ([, food, expected]) => {
    expect(portionShown(knownOf(food))).toStrictEqual(expected)
  })

  // A unit that is none of ours, and nothing of it: the figures are the whole food's
  test.for<[number, string]>([
    [2, 'cup'],
    [0, 'g'],
  ])('%s %s of Yazio’s has no amount to change', ([amount, unit]) => {
    const known = knownOf({ ...OATS, amount, unit })
    expect(known.quantity).toBeNull()
    expect(portionShown(known)).toStrictEqual({
      amount: '',
      kcal: '190',
      protein: '6',
      carb: '32,5',
      fat: '4',
    })
  })

  test.for<[string, Held, Partial<TypedPortion>, Held]>([
    [
      '80 g of it',
      OATS,
      { amount: '80' },
      { amount: 80, unit: 'g', nutrients: { kcal: 304, carb_g: 52, protein_g: 9.6, fat_g: 6.4 } },
    ],
    [
      '60 g of it, with a comma and spaces',
      OATS,
      { amount: ' 60,0 ' },
      { amount: 60, unit: 'g', nutrients: { kcal: 228, carb_g: 39, protein_g: 7.2, fat_g: 4.8 } },
    ],
    [
      'the label read again, the other figures as they were',
      OATS,
      { kcal: '375', fat: '7' },
      {
        amount: 50,
        unit: 'g',
        nutrients: { kcal: 187.5, carb_g: 32.5, protein_g: 6, fat_g: 3.5 },
      },
    ],
    [
      'two portions, its unknown fat still unknown, a space typed there',
      SOUP,
      { amount: '2', fat: ' ' },
      {
        amount: 2,
        unit: 'portion',
        nutrients: { kcal: 401.3, carb_g: 40, protein_g: 16, fat_g: null },
      },
    ],
    [
      'an unknown macro, known at last, and 0 when 0 is said',
      DISH,
      { carb: '71,5', fat: '0' },
      {
        amount: null,
        unit: null,
        nutrients: { kcal: 640, carb_g: 71.5, protein_g: 30, fat_g: 0 },
      },
    ],
  ])('%s', ([, food, changes, expected]) => {
    expect(saved(food, changes)).toStrictEqual(Result.succeed(expected))
  })

  prop(
    'opened and saved untouched, it is the same, and its portion shows what is saved',
    { food: entries },
    ({ food }) => {
      const known = knownOf(food)
      expect(saved(food, {})).toStrictEqual(Result.succeed(food))
      expect(portionHeld(portionShown(known), known)).toStrictEqual(shownOf(food))
    },
    MANY
  )

  prop(
    'of another amount, it is that entry times the ratio, and its portion shows what is saved',
    { food: entries, tenths: upTo(6000) },
    ({ food, tenths }) => {
      const amount = (1 + tenths) / 10
      const known = knownOf(food)
      const other = Result.getOrThrow(saved(food, { amount: String(amount) }))
      expect(portionHeld({ ...portionShown(known), amount: String(amount) }, known)).toStrictEqual(
        shownOf(other)
      )
      for (const figure of ['kcal', 'carb_g', 'protein_g', 'fat_g'] as const) {
        const before = food.nutrients[figure]
        const after = other.nutrients[figure]
        expect(after === null).toBe(before === null)
        const exact = ((before ?? 0) * amount) / (food.amount ?? 1)
        expect(Math.abs((after ?? 0) - exact)).toBeLessThanOrEqual(0.0501)
      }
    },
    MANY
  )
})

describe('what is wrong, by its field', () => {
  const AMOUNT = 'Précise la quantité mangée.'
  const LABEL = 'Complète les valeurs à partir de l’étiquette.'
  test.for<[Partial<TypedPortion>, Wrong]>([
    [{ amount: '' }, { field: 'amount', words: AMOUNT }],
    [{ amount: '0' }, { field: 'amount', words: AMOUNT }],
    [{ amount: '-20' }, { field: 'amount', words: AMOUNT }],
    [{ amount: 'un bol' }, { field: 'amount', words: AMOUNT }],
    [{ amount: '0,05' }, { field: 'amount', words: 'La quantité va de 0,1 à 5 000.' }],
    [{ amount: '6000' }, { field: 'amount', words: 'La quantité va de 0,1 à 5 000.' }],
    [{ kcal: '' }, { field: 'kcal', words: LABEL }],
    [{ kcal: '-1' }, { field: 'kcal', words: LABEL }],
    [{ protein: 'douze' }, { field: 'protein', words: LABEL }],
    [{ carb: '-0,1' }, { field: 'carb', words: LABEL }],
    // Known, it cannot be emptied
    [{ fat: ' ' }, { field: 'fat', words: LABEL }],
    [{ kcal: '950' }, { field: 'kcal', words: 'Pas plus de 900 kcal pour 100 g.' }],
    [{ protein: '90' }, { field: 'protein', words: 'Pas plus de 102 g de macros pour 100 g.' }],
    // Two at once: the first from the top
    [
      { kcal: '', amount: '' },
      { field: 'amount', words: AMOUNT },
    ],
    [
      { fat: '', carb: '', protein: 'douze' },
      { field: 'protein', words: LABEL },
    ],
    [
      { fat: '', carb: '' },
      { field: 'carb', words: LABEL },
    ],
  ])('oats with %o', ([changes, wrong]) => {
    expect(typed(knownOf(OATS), changes)).toStrictEqual(Result.fail(wrong))
  })

  test.for<[Partial<TypedPortion>, Wrong['field']]>([
    [{ kcal: '20000' }, 'kcal'],
    [{ protein: '2000', carb: '2000' }, 'protein'],
    [{ carb: '2000', fat: '2000' }, 'carb'],
  ])('a whole dish with %o: past what a food can hold', ([changes, field]) => {
    expect(typed(knownOf(DISH), changes)).toStrictEqual(
      Result.fail({ field, words: 'Ces valeurs ne sont pas possibles.' })
    )
  })

  test('what its portion holds cannot be told from a field that is wrong', () => {
    const known = knownOf(OATS)
    const held = (changes: Partial<TypedPortion>) =>
      portionHeld({ ...portionShown(known), ...changes }, known)
    expect(held({ amount: '' })).toStrictEqual({ kcal: null, protein: null, carb: null, fat: null })
    expect(held({ protein: 'douze', fat: '' })).toStrictEqual({
      kcal: 190,
      protein: null,
      carb: 32.5,
      fat: null,
    })
  })
})

describe('what nobody gave', () => {
  const LABEL = 'Recopie les valeurs de l’étiquette.'
  const known = (nutrients: Partial<Known['nutrients']>): Known => ({
    ...YOGHURT,
    nutrients: { kcal: 62, carb_g: 4.7, protein_g: 3.9, fat_g: 3, ...nutrients },
  })
  test.for<[string, Known, string | null]>([
    ['everything there', known({}), null],
    ['one', known({ protein_g: null }), `Il manque les protéines. ${LABEL}`],
    ['two', YOGHURT, `Il manque les protéines et les lipides. ${LABEL}`],
    [
      'three, in the form’s order',
      known({ fat_g: null, carb_g: null, kcal: null }),
      `Il manque l’énergie, les glucides et les lipides. ${LABEL}`,
    ],
    [
      'the four',
      known({ kcal: null, protein_g: null, carb_g: null, fat_g: null }),
      `Il manque l’énergie, les protéines, les glucides et les lipides. ${LABEL}`,
    ],
  ])('of a product, %s', ([, product, words]) => {
    expect(missingWords(product, [])).toBe(words)
  })

  // An entry may keep a macro unknown, never its energy
  test.for<[string, Held, string | null]>([
    ['its macros', DISH, null],
    ['its figures', BARE, `Il manque l’énergie. ${LABEL}`],
  ])('of an entry, %s', ([, food, words]) => {
    const entry = knownOf(food)
    expect(missingWords(entry, unknownMacros(entry))).toBe(words)
  })

  test('a product needs them all, and an entry without its figures its energy, never 0', () => {
    const product = (changes: Partial<TypedPortion>) => typed(YOGHURT, changes, [])
    const wrong = (field: Wrong['field']) =>
      Result.fail({ field, words: 'Complète les valeurs à partir de l’étiquette.' })
    expect(product({ amount: '125' })).toStrictEqual(wrong('protein'))
    expect(product({ amount: '125', protein: '3,9' })).toStrictEqual(wrong('fat'))
    expect(
      Result.map(product({ amount: '125', protein: '3,9', fat: '3' }), portionEaten)
    ).toStrictEqual(
      Result.succeed({
        amount: 125,
        unit: 'g',
        nutrients: { kcal: 77.5, carb_g: 5.9, protein_g: 4.9, fat_g: 3.8 },
      })
    )
    expect(typed(knownOf(BARE), { protein: '12' })).toStrictEqual(wrong('kcal'))
    expect(saved(BARE, { kcal: '400', protein: '12' })).toStrictEqual(
      Result.succeed({
        amount: 30,
        unit: 'g',
        nutrients: { kcal: 120, carb_g: null, protein_g: 3.6, fat_g: null },
      })
    )
  })
})
