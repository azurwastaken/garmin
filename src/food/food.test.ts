import { describe, expect, test } from '@effect/vitest'
import { Array as Arr, Result, Schema } from 'effect'

import { instantOf } from '../caffeine/intake.ts'
import type { FoodRow } from '../tables.ts'

import {
  eaten,
  helpingOf,
  helpingTyped,
  HelpingJson,
  kcalAgree,
  mealAt,
  momentOf,
  Per100gJson,
  ReadFoodJson,
  recentHelpings,
  typedOf,
  withFoods,
  withoutFood,
} from './food.ts'
import type { Helping, TypedHelping } from './food.ts'
import { foodQuestion, readHelpings } from './reading.ts'

const per100g = { kcal: 63, carb: 4, protein: 10, fat: 0.2 }
const skyr = helpingOf({ name: 'Skyr', grams: 150, per_100g: per100g })

describe('the bounds of what is read', () => {
  const isPer100g = Schema.is(Per100gJson)
  const isRead = Schema.is(ReadFoodJson)
  test.for([
    [{ ...per100g, kcal: 900 }, true],
    [{ ...per100g, kcal: 901 }, false],
    [{ kcal: 400, carb: 50, protein: 30, fat: 21.5 }, true],
    [{ kcal: 400, carb: 50, protein: 30, fat: 22.5 }, false],
    [{ ...per100g, carb: 101 }, false],
    [{ ...per100g, fat: -1 }, false],
  ])('per 100 g %o: %s', ([values, valid]) => {
    expect(isPer100g(values)).toBe(valid)
  })
  test.for([
    [0, false],
    [0.1, true],
    [5000, true],
    [5001, false],
  ])('%s g: %s', ([grams, valid]) => {
    expect(isRead({ name: 'Skyr', grams, quantity: 'given', per_100g: per100g })).toBe(valid)
  })
})

describe('eaten', () => {
  test('counts the values per 100 g times the grams, to 0.1', () => {
    expect(eaten(skyr)).toStrictEqual({
      name: 'Skyr',
      amount: 150,
      unit: 'g',
      nutrients: { kcal: 94.5, carb_g: 6, protein_g: 15, fat_g: 0.3 },
    })
  })

  test('recomputes grams edited twice from the values read, not from a rounded result', () => {
    const weighed = (helping: Helping, amount: string) =>
      Result.getOrThrow(helpingTyped({ ...typedOf(helping), amount }))
    const twice = weighed(weighed(skyr, '33,3'), '150')
    expect(eaten(twice).nutrients?.kcal).toBe(94.5)
    expect(eaten(weighed(skyr, '33,3')).nutrients?.kcal).toBe(21)
  })

  test('keeps a food typed as a whole as it is, and an unknown macro unknown', () => {
    expect(
      eaten({
        name: 'Croissant',
        nutrients: { kcal: 230, carb_g: null, protein_g: null, fat_g: null },
        quantity: null,
      })
    ).toStrictEqual({
      name: 'Croissant',
      amount: null,
      unit: null,
      nutrients: { kcal: 230, carb_g: null, protein_g: null, fat_g: null },
    })
  })
})

describe('helpingTyped', () => {
  const typed: TypedHelping = typedOf(skyr)
  const hand: TypedHelping = {
    name: 'Croissant',
    amount: '',
    kcal: '230',
    carb: '',
    protein: '',
    fat: '',
    of: null,
  }
  test.for<[string, TypedHelping, Result.Result<Partial<Helping>, string>]>([
    ['the fields as Claude read them', typed, Result.succeed(skyr)],
    [
      'name and kcal alone, the rest unknown',
      hand,
      Result.succeed({
        nutrients: { kcal: 230, carb_g: null, protein_g: null, fat_g: null },
        quantity: null,
      }),
    ],
    [
      'a whole food with its grams: its figures are theirs',
      { ...hand, amount: '60', protein: '4,6' },
      Result.succeed({
        nutrients: { kcal: 230, carb_g: null, protein_g: 4.6, fat_g: null },
        quantity: { amount: 60, per: 60, unit: 'g' },
      }),
    ],
    ['no name', { ...typed, name: '  ' }, Result.fail('Écris le nom de l’aliment.')],
    ['no kcal', { ...typed, kcal: '' }, Result.fail('Skyr : écris les kcal.')],
    ['no grams', { ...typed, amount: '' }, Result.fail('Skyr : écris les grammes.')],
    [
      'a macro in words',
      { ...typed, fat: 'un peu' },
      Result.fail('Skyr : les macros s’écrivent en chiffres.'),
    ],
    ['0 g', { ...typed, amount: '0' }, Result.fail('Skyr : la quantité va de 0,1 à 5 000.')],
    ['5 001 g', { ...typed, amount: '5001' }, Result.fail('Skyr : la quantité va de 0,1 à 5 000.')],
    [
      '901 kcal in 100 g',
      { ...typed, kcal: '901' },
      Result.fail('Skyr : pas plus de 900 kcal pour 100 g.'),
    ],
    [
      '102.5 g of macros in 100 g',
      { ...typed, carb: '50', protein: '30', fat: '22,5' },
      Result.fail('Skyr : pas plus de 102 g de macros pour 100 g.'),
    ],
  ])('%s', ([, fields, expected]) => {
    const read = helpingTyped(fields)
    if (Result.isSuccess(expected)) {
      expect(Result.getOrThrow(read)).toMatchObject(expected.success)
    } else {
      expect(read).toStrictEqual(expected)
    }
  })

  test('refuses as the schema refuses', () => {
    const isHelping = Schema.is(HelpingJson)
    expect(isHelping(skyr)).toBe(true)
    expect(isHelping({ ...skyr, nutrients: { ...skyr.nutrients, kcal: 901 } })).toBe(false)
  })
})

describe('kcalAgree', () => {
  test.for<[Helping['nutrients'], boolean]>([
    [{ kcal: 94.5, carb_g: 6, protein_g: 15, fat_g: 0.3 }, true],
    // A beer: its alcohol is 7 kcal a gram
    [{ kcal: 215, carb_g: 18, protein_g: 2, fat_g: 0 }, false],
    // 30 kcal apart on a small food is still close
    [{ kcal: 55, carb_g: 5, protein_g: 2, fat_g: 0 }, true],
    [{ kcal: 230, carb_g: null, protein_g: 4, fat_g: 12 }, true],
  ])('%o: %s', ([nutrients, agree]) => {
    expect(kcalAgree(nutrients)).toBe(agree)
  })
})

describe('when it was eaten', () => {
  test.for([
    ['07:30', 'breakfast'],
    ['10:59', 'breakfast'],
    ['11:00', 'lunch'],
    ['14:59', 'lunch'],
    ['15:00', 'snack'],
    ['18:29', 'snack'],
    ['18:30', 'dinner'],
    ['23:59', 'dinner'],
  ] as const)('%s is %s', ([clock, meal]) => {
    expect(mealAt(clock)).toBe(meal)
  })

  // 12:40 in Paris
  const at = Date.parse('2026-12-24T11:40:00.000Z')
  test.for<[Parameters<typeof momentOf>[0], ReturnType<typeof momentOf>]>([
    [{}, Result.succeed({ day: '2026-12-24', clock: '12:40', meal: 'lunch' })],
    [{ meal: 'snack' }, Result.succeed({ day: '2026-12-24', clock: '12:40', meal: 'snack' })],
    [{ day: '2026-12-25' }, Result.fail('Un jour à venir ne se note pas encore.')],
    [{ day: '2026-12-23' }, Result.fail('Pour un autre jour qu’aujourd’hui, dis le repas.')],
    [
      { day: '2026-12-23', meal: 'dinner' },
      Result.succeed({ day: '2026-12-23', clock: '20:00', meal: 'dinner' }),
    ],
  ])('%o', ([asked, expected]) => {
    expect(momentOf(asked, at)).toStrictEqual(expected)
  })
})

describe('recentHelpings', () => {
  const row = (fields: Partial<FoodRow> & Pick<FoodRow, 'name' | 'day'>): FoodRow => ({
    id: `${fields.day}-${fields.name}`,
    time: `${fields.day} 12:00:00`,
    meal: 'lunch',
    amount: 100,
    unit: 'g',
    kcal: 100,
    carb_g: 10,
    protein_g: 5,
    fat_g: 2,
    ...fields,
  })
  const rows = [
    row({ name: 'Banane', day: '2026-12-20', amount: 120, kcal: 107 }),
    row({ name: 'Skyr nature', day: '2026-12-21', amount: 200 }),
    row({ name: 'skyr Nature', day: '2026-12-22', amount: 150, protein_g: null }),
    row({ name: 'Skyr nature', day: '2026-12-19', amount: 300 }),
    // Yazio's without its kcal, figures no helping can have, a quick entry of its own
    row({ name: 'Inconnu', day: '2026-12-23', kcal: null }),
    row({ name: 'Faux', day: '2026-12-23', kcal: 950 }),
    row({ name: 'Barre', day: '2026-12-23', amount: null, unit: null, kcal: 200 }),
  ]
  test('the most frequent first, one per folded name with its latest portion, bad figures left out', () => {
    expect(
      Arr.map(recentHelpings(rows, 8), ({ name, quantity }) => [name, quantity?.amount ?? null])
    ).toStrictEqual([
      ['skyr Nature', 150],
      ['Barre', null],
      ['Banane', 120],
    ])
    expect(recentHelpings(rows, 1)[0]?.nutrients.protein_g).toBeNull()
    expect(recentHelpings(rows, 2)).toHaveLength(2)
  })
})

describe('the day file', () => {
  const at = Date.parse('2026-12-24T11:40:00.000Z')
  const when = { day: '2026-12-24', clock: '12:40', meal: 'lunch' as const }
  test('adds the foods, each with an id of its own, and removes one by its id', () => {
    const first = withFoods(null, { when, at, foods: [skyr, skyr] })
    const second = withFoods(first.next, { when, at, foods: [skyr] })
    const ids = Arr.map(second.next.items, (item) => item.id)
    expect(ids).toStrictEqual([instantOf(at), instantOf(at + 1), instantOf(at + 2)])
    expect(second.answer[0]).toMatchObject({
      time: '2026-12-24 12:40:00',
      meal: 'lunch',
      nutrients: { kcal: 94.5 },
    })
    const removed = Result.getOrThrow(withoutFood(second.next, instantOf(at + 1)))
    expect(removed.answer.id).toBe(instantOf(at + 1))
    expect(removed.next.items).toHaveLength(2)
    expect(withoutFood(removed.next, instantOf(at + 1))).toStrictEqual(
      Result.fail('Cet aliment n’est plus dans le journal de ce jour.')
    )
    expect(Result.isFailure(withoutFood(null, instantOf(at)))).toBe(true)
  })
})

describe('reading', () => {
  test('asks with the sentence or the photo, and tells a guessed weight', () => {
    const photo = { media_type: 'image/jpeg' as const, bytes: new Uint8Array([1, 2]) }
    expect(foodQuestion({ text: '200 g de skyr', photo: null })).toMatchObject({
      text: '200 g de skyr',
      files: [],
    })
    expect(foodQuestion({ text: null, photo }).files).toStrictEqual([photo])
    expect(
      readHelpings({
        foods: [
          { name: 'Skyr', grams: 150, quantity: 'given', per_100g: per100g },
          { name: 'Riz', grams: 220, quantity: 'guessed', per_100g: per100g },
        ],
      })
    ).toStrictEqual([
      { helping: skyr, guessed: false },
      {
        helping: { ...skyr, name: 'Riz', quantity: { amount: 220, per: 100, unit: 'g' } },
        guessed: true,
      },
    ])
    expect(readHelpings({ foods: [] })).toStrictEqual([])
  })
})
