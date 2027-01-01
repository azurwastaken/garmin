import { expect, layer } from '@effect/vitest'
import { Array as Arr, Effect, Exit, FileSystem, Layer, Path, Result } from 'effect'
import { TestClock } from 'effect/testing'

import { dataDir, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { instantOf } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { Ingest, Storage } from '../ingest.ts'
import { foodPath } from '../yazio/diary.ts'
import type { FoodItem } from '../yazio/diary.ts'

import { Diary } from './diary.ts'
import { diaryPath } from './food.ts'
import type { Held, Helping } from './food.ts'

// The diary's store over a temporary data/ and its table, a month for each test

// 08:10 in Paris, in winter
const AT = 'T07:10:00.000Z'
const on = (day: string) => TestClock.setTime(Date.parse(`${day}${AT}`))
const noted = (day: string, index = 0) => instantOf(Date.parse(`${day}${AT}`) + index)

const OATS: Helping = {
  name: 'Flocons d’avoine',
  nutrients: { kcal: 380, carb_g: 65, protein_g: 12, fat_g: 8 },
  quantity: { amount: 50, per: 100, unit: 'g' },
}
const portionOf = (amount: number) => ({
  nutrients: OATS.nutrients,
  quantity: { amount, per: 100, unit: 'g' as const },
})
// 50 g of them, as the diary keeps them
const FIFTY: Held = {
  amount: 50,
  unit: 'g',
  nutrients: { kcal: 190, carb_g: 32.5, protein_g: 6, fat_g: 4 },
}

const food = (day: string, item: Partial<FoodItem> & Pick<FoodItem, 'id' | 'name'>): FoodItem => ({
  time: `${day} 08:30:00`,
  meal: 'breakfast',
  amount: 125,
  unit: 'g',
  nutrients: { kcal: 77.5, carb_g: 5.9, protein_g: 4.9, fat_g: null },
  ...item,
})

const tabled = (day: string) =>
  rows(sql`SELECT id, time, meal, name, amount, unit, kcal, protein_g FROM food
    WHERE day = ${day} ORDER BY time, id`)

const fileText = (day: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* fs.readFileString(path.join(yield* dataDir, diaryPath(day)))
  })

layer(testLayer(Diary.layer.pipe(Layer.provideMerge(Storage))))('Diary', (test) => {
  test.effect('puts a food right in its place, its table and « Souvent » after it', () =>
    Effect.gen(function* () {
      const day = '2026-01-12'
      yield* on(day)
      const diary = yield* Diary
      yield* diary.log({ meal: 'breakfast', foods: [OATS, { ...OATS, name: 'Banane' }] })
      const answer = yield* diary.edit(
        { day, id: noted(day) },
        { was: FIFTY, portion: portionOf(80) }
      )
      expect(answer).toMatchObject({
        kind: 'corrected',
        saved: { name: 'Flocons d’avoine', amount: 80, nutrients: { kcal: 304 } },
        replaced: { amount: 50, nutrients: { kcal: 190 } },
      })
      const line = { time: `${day} 08:10:00`, meal: 'breakfast', unit: 'g' }
      expect(yield* tabled(day)).toStrictEqual([
        {
          ...line,
          id: noted(day),
          name: 'Flocons d’avoine',
          amount: 80,
          kcal: 304,
          protein_g: 9.6,
        },
        { ...line, id: noted(day, 1), name: 'Banane', amount: 50, kcal: 190, protein_g: 6 },
      ])
      const often = Arr.findFirst(yield* diary.recents, ({ name }) => name === OATS.name)
      expect(Result.getOrThrow(Result.fromOption(often, () => 'not there')).quantity).toMatchObject(
        { amount: 80 }
      )
    })
  )

  test.effect('of two corrections at once makes one, and gives it back to the other', () =>
    Effect.gen(function* () {
      const day = '2026-02-12'
      yield* on(day)
      const diary = yield* Diary
      yield* diary.log({ meal: 'breakfast', foods: [OATS] })
      const edit = (amount: number) =>
        diary.edit({ day, id: noted(day) }, { was: FIFTY, portion: portionOf(amount) })
      const answers = yield* Effect.all([edit(80), edit(60)], { concurrency: 'unbounded' })
      expect(answers).toMatchObject([
        { kind: 'corrected', saved: { amount: 80 } },
        { kind: 'changed', food: { amount: 80, nutrients: { kcal: 304 } } },
      ])
      expect(yield* tabled(day)).toMatchObject([{ amount: 80, kcal: 304 }])
    })
  )

  test.effect('copies a past meal into today’s, Yazio’s foods too, in their order', () =>
    Effect.gen(function* () {
      const [today, day] = ['2026-03-12', '2026-03-11']
      yield* on(today)
      yield* put(diaryPath(day), {
        day,
        items: [
          food(day, { id: noted(day), name: 'Banane', time: `${day} 08:40:00` }),
          food(day, { id: noted(day, 1), name: 'Riz', meal: 'dinner' }),
        ],
      })
      yield* put(foodPath(day), {
        day,
        totals: { kcal: 0, carb_g: 0, protein_g: 0, fat_g: 0 },
        items: [
          food(day, {
            id: 'a1b2c3d4-0000-4000-8000-0000000000ab',
            name: 'Yaourt nature',
            nutrients: null,
          }),
        ],
        fetched_at: `${day}T20:00:00.000Z`,
      })
      yield* Ingest.use((ingest) => ingest.run())
      const diary = yield* Diary
      const copied = yield* diary.repeat({ day, meal: 'breakfast' })
      expect(copied.day).toBe(today)
      expect(copied.foods).toMatchObject([
        { id: noted(today), name: 'Yaourt nature', amount: 125, nutrients: null },
        { id: noted(today, 1), name: 'Banane', nutrients: { kcal: 77.5, fat_g: null } },
      ])
      const line = { time: `${today} 08:10:00`, meal: 'breakfast', amount: 125, unit: 'g' }
      expect(yield* tabled(today)).toStrictEqual([
        { ...line, id: noted(today), name: 'Yaourt nature', kcal: null, protein_g: null },
        { ...line, id: noted(today, 1), name: 'Banane', kcal: 77.5, protein_g: 4.9 },
      ])
      // The day it came from is as it was
      expect(yield* tabled(day)).toHaveLength(3)
    })
  )

  test.effect('of two copies at once makes one; today’s own meal has nothing to copy', () =>
    Effect.gen(function* () {
      const [today, day] = ['2026-04-12', '2026-04-09']
      yield* on(today)
      yield* put(diaryPath(day), { day, items: [food(day, { id: noted(day), name: 'Pain' })] })
      yield* Ingest.use((ingest) => ingest.run())
      const diary = yield* Diary
      const refused = (day: string) =>
        Effect.map(Effect.flip(diary.repeat({ day, meal: 'breakfast' })), ({ _tag, message }) => [
          _tag,
          message,
        ])
      expect(yield* refused('2026-04-10')).toStrictEqual([
        'ChangeRefused',
        'Ce repas n’a plus d’aliment à copier.',
      ])
      const copies = yield* Effect.all(
        Arr.replicate(Effect.exit(diary.repeat({ day, meal: 'breakfast' })), 2),
        { concurrency: 'unbounded' }
      )
      expect(Arr.map(copies, Exit.isSuccess)).toStrictEqual([true, false])
      expect(yield* refused(day)).toStrictEqual([
        'ChangeRefused',
        'Ces aliments sont déjà notés aujourd’hui pour ce repas.',
      ])
      expect(yield* tabled(today)).toHaveLength(1)
      expect(yield* refused(today)).toStrictEqual([
        'ChangeRefused',
        'Ce repas n’a plus d’aliment à copier.',
      ])
      expect(yield* tabled(today)).toHaveLength(1)
    })
  )

  const sendOf = (diary: typeof Diary.Service, id: Instant) => (amount: number) =>
    diary.log({ id, foods: [{ name: OATS.name, ...portionOf(amount) }] })

  test.effect('of a food its form sends twice makes one, put right; of two forms’, two', () =>
    Effect.gen(function* () {
      const day = '2026-11-12'
      yield* on(day)
      const diary = yield* Diary
      // Its form opened a minute and a half before
      const id = noted(day, -90_000)
      const send = sendOf(diary, id)
      const line = { id, time: `${day} 08:10:00`, meal: 'breakfast', name: OATS.name }
      expect(yield* send(50)).toMatchObject({ day, foods: [{ ...line, amount: 50 }] })
      yield* TestClock.adjust('5 hours')
      expect(yield* send(80)).toMatchObject({ day, foods: [{ ...line, amount: 80 }] })
      expect(yield* tabled(day)).toMatchObject([{ ...line, amount: 80, kcal: 304 }])
      yield* sendOf(diary, noted(day))(80)
      expect(yield* tabled(day)).toHaveLength(2)
    })
  )

  test.effect('of a food sent twice at once by its form makes one', () =>
    Effect.gen(function* () {
      const day = '2026-12-12'
      yield* on(day)
      const send = sendOf(yield* Diary, noted(day))
      yield* Effect.all([send(50), send(80)], { concurrency: 'unbounded' })
      expect(yield* tabled(day)).toHaveLength(1)
    })
  )

  test.effect('finds a food its form sends again days later in the day it is in', () =>
    Effect.gen(function* () {
      const [opened, day, later] = ['2026-11-22', '2026-11-23', '2026-11-25']
      const diary = yield* Diary
      // Opened before midnight, sent after it
      const id = noted(opened)
      const send = sendOf(diary, id)
      yield* on(day)
      yield* send(50)
      yield* on(later)
      expect(yield* send(80)).toMatchObject({ day, foods: [{ id, time: `${day} 08:10:00` }] })
      expect(yield* tabled(day)).toMatchObject([{ id, meal: 'breakfast', amount: 80 }])
      expect(yield* tabled(later)).toStrictEqual([])
      // Into another meal, at its usual hour: that day is past
      const foods = [{ name: OATS.name, ...portionOf(80) }] as const
      const moved = { day, foods: [{ id, meal: 'dinner', time: `${day} 20:00:00` }] }
      expect(yield* diary.log({ id, meal: 'dinner', foods })).toMatchObject(moved)
    })
  )

  // Their clocks are not the same: the phone's drew one, the server's the other
  test.effect('never takes another product under that id for the one its form sends', () =>
    Effect.gen(function* () {
      const [day, later] = ['2026-10-22', '2026-10-23']
      const diary = yield* Diary
      const id = noted(day)
      yield* on(day)
      yield* diary.log({ id, foods: [{ ...OATS, name: 'Skyr' }] })
      yield* on(later)
      expect(yield* sendOf(diary, id)(50)).toMatchObject({ day: later, foods: [{ id }] })
      expect(yield* tabled(day)).toMatchObject([{ id, name: 'Skyr' }])
    })
  )

  test.effect(
    'of a food removed since, tells the form that sends it again, and writes nothing',
    () =>
      Effect.gen(function* () {
        const day = '2026-12-22'
        yield* on(day)
        const diary = yield* Diary
        const id = noted(day)
        yield* sendOf(diary, id)(50)
        // A removal refused removes nothing
        yield* Effect.flip(diary.remove({ day: '2026-12-21', id }))
        expect(yield* sendOf(diary, id)(80)).toMatchObject({ foods: [{ id, amount: 80 }] })
        yield* diary.remove({ day, id })
        const refused = yield* Effect.flip(sendOf(diary, id)(50))
        expect([refused._tag, refused.message]).toStrictEqual([
          'FoodRemoved',
          'Cet aliment n’est plus dans le journal de ce jour.',
        ])
        expect(yield* tabled(day)).toStrictEqual([])
        // Under another id, it is another food
        yield* sendOf(diary, noted(day, 1))(50)
        expect(yield* tabled(day)).toMatchObject([{ id: noted(day, 1), amount: 50 }])
      })
  )

  test.effect('knows the last day before today each meal was noted', () =>
    Effect.gen(function* () {
      yield* rows(sql`DELETE FROM food`)
      const diary = yield* Diary
      for (const [day, meal] of [
        ['2026-05-02', 'breakfast'],
        ['2026-05-10', 'breakfast'],
        ['2026-05-04', 'dinner'],
        ['2026-05-12', 'snack'],
        ['2026-05-12', 'breakfast'],
      ] as const) {
        yield* on(day)
        yield* diary.log({ meal, foods: [OATS] })
      }
      expect(yield* diary.lastDays).toStrictEqual({
        breakfast: '2026-05-10',
        lunch: null,
        snack: null,
        dinner: '2026-05-04',
      })
    })
  )

  test.effect('writes nothing over a day that does not read', () =>
    Effect.gen(function* () {
      const [today, day] = ['2026-06-12', '2026-06-11']
      yield* on(today)
      const diary = yield* Diary
      yield* put(diaryPath(day), { day, items: [food(day, { id: noted(day), name: 'Pain' })] })
      yield* Ingest.use((ingest) => ingest.run())
      yield* put(diaryPath(today), '{ "day": "2026-06-12", "items": [')
      const refusals = yield* Effect.all([
        Effect.flip(
          diary.edit({ day: today, id: noted(today) }, { was: FIFTY, portion: portionOf(80) })
        ),
        Effect.flip(diary.repeat({ day, meal: 'breakfast' })),
      ])
      expect(Arr.map(refusals, ({ _tag }) => _tag)).toStrictEqual(['Unreadable', 'Unreadable'])
      expect(yield* fileText(today)).toBe('{ "day": "2026-06-12", "items": [')
    })
  )
})
