import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { addDays } from '../days.ts'

import { proteinDays } from './eaten.ts'
import type { FoodEntry } from './eaten.ts'

// Made-up days over the 28 before Monday 28 December 2026: a lunch of 1,200 kcal and 96 g of protein, on a
// base of 2,400

const WINDOW = { from: '2026-11-30', to: '2026-12-27' }

const lunch = (day: string, given: Partial<FoodEntry> = {}): FoodEntry => ({
  day,
  id: `${day}T11:00:00.000Z`,
  time: `${day} 12:00:00`,
  meal: 'lunch',
  name: 'Riz',
  amount: 400,
  unit: 'g',
  kcal: 1200,
  carb_g: 100,
  protein_g: 96,
  fat_g: 10,
  ...given,
})
// A lunch a day, from the window's first on
const lunches = (count: number, given: Partial<FoodEntry> = {}) =>
  Arr.makeBy(count, (index) => lunch(addDays(WINDOW.from, index), given))
const read = (food: ReadonlyArray<FoodEntry>, base: (day: string) => number = () => 2400) =>
  proteinDays(food, WINDOW, base)

describe('the proteins eaten', () => {
  test('are the mean of the days that count, from seven on', () => {
    expect(read([])).toStrictEqual({ ...WINDOW, noted: 0, mean_g: null })
    expect(read(lunches(6))).toStrictEqual({ ...WINDOW, noted: 6, mean_g: null })
    expect(read(lunches(7))).toStrictEqual({ ...WINDOW, noted: 7, mean_g: 96 })
    // To the gram, a day of two meals their sum: seven of 96 g, one of 106
    const eight = [...lunches(8), lunch(addDays(WINDOW.from, 7), { meal: 'dinner', protein_g: 10 })]
    expect(read(eight)).toMatchObject({ noted: 8, mean_g: 97 })
  })

  test.for([
    [1199, 0],
    [1200, 7],
  ] as const)('a day of %i kcal on a base of 2,400: %i of seven count', ([kcal, noted]) => {
    expect(read(lunches(7, { kcal }))).toMatchObject({ noted })
  })

  test('each day is held to its own base', () => {
    const food = lunches(28, { kcal: 1000 })
    const turned = (day: string) => (day < '2026-12-20' ? 1900 : 2390)
    // The twenty before the 20th
    expect(read(food, turned)).toMatchObject({ noted: 20 })
  })

  test('a food whose protein is not known takes its day away, another figure does not', () => {
    const seven = lunches(7)
    const snack = (given: Partial<FoodEntry>) =>
      lunch(WINDOW.from, { meal: 'snack', kcal: 100, protein_g: 7, ...given })
    expect(read([...seven, snack({ protein_g: null })])).toMatchObject({ noted: 6, mean_g: null })
    // 103 g that day, 96 the six others
    expect(read([...seven, snack({ kcal: null, carb_g: null, fat_g: null })])).toMatchObject({
      noted: 7,
      mean_g: 97,
    })
  })

  test('are of those days alone: neither the day before them nor today', () => {
    const around = [lunch('2026-11-29'), ...lunches(6), lunch('2026-12-28')]
    expect(read(around)).toMatchObject({ noted: 6 })
    expect(read([lunch('2026-12-27'), ...lunches(6)])).toMatchObject({ noted: 7 })
  })
})
