// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, String as Str } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { FoodEntry } from '../../nutrition/eaten.ts'
import { supplementsOn } from '../../nutrition/supplements.ts'
import type { Supplement } from '../../nutrition/supplements.ts'
import {
  appOver,
  BANANA,
  diaryOf,
  entry,
  OATS,
  opened,
  SKYR,
  TODAY,
  YESTERDAY,
  YOGHURT,
} from '../food/testing.ts'
import { AppRoute } from '../routes.ts'
import { drawn } from '../testing.ts'

import { FoodPage } from './food-page.ts'

// The /repas page on a test host, over a made-up diary the fake server writes into

// A food of Yazio's diary it no longer knows: no kcal
const UNKNOWN: FoodEntry = {
  day: TODAY,
  id: '0b6f3c1e-8f7a-4d2b-9c1e-5a4b3c2d1e0f',
  time: `${TODAY} 07:40:00`,
  meal: 'breakfast',
  name: 'Aliment inconnu de Yazio',
  amount: 100,
  unit: 'g',
  kcal: null,
  carb_g: null,
  protein_g: null,
  fat_g: null,
}

const SUPPLEMENTS: ReadonlyArray<Supplement> = [
  {
    name: 'Magnésium',
    brand: 'Marque A',
    unit_name: 'gélule',
    intakes: [{ moment: 'dinner', units: 2 }],
    serving_units: 2,
    contents: [{ nutrient: 'magnesium', amount: 300, unit: 'mg' }],
    every_days: 1,
    start: '2026-11-01',
  },
  {
    name: 'Vitamine D',
    brand: 'Marque B',
    unit_name: 'goutte',
    intakes: [{ moment: 'breakfast', units: 1 }],
    serving_units: 1,
    contents: [{ nutrient: 'vitamin_d', amount: 175, unit: 'µg' }],
    every_days: 7,
    start: '2026-12-08',
  },
  {
    name: 'Ashwagandha',
    brand: 'Marque C',
    unit_name: 'gélule',
    intakes: [{ moment: 'bedtime', units: 1 }],
    serving_units: 1,
    contents: [{ nutrient: 'ashwagandha', amount: 600, unit: 'mg' }],
    every_days: 1,
    start: '2026-11-01',
  },
]

const page = (day?: string) =>
  HtmlPlay.make(FoodPage, { route: AppRoute.Food({ search: day === undefined ? {} : { day } }) })

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const list = (name: string) => HtmlLocator.role('list', { name })
const link = (name: string | RegExp) => HtmlLocator.role('link', { name })
const said = HtmlLocator.label('Ce que tu as mangé')

// A food typed by hand into the list (« Saisir à la main » is closed on the test host)
const byHand = (play: Effect.Success<ReturnType<typeof page>>, name: string, kcal: string) =>
  Effect.gen(function* () {
    const field = (label: string) =>
      Locator.inside(Locator.className('food-hand'), HtmlLocator.label(label))
    yield* play.type(field('Nom'), name)
    yield* play.type(field('kcal en tout'), kcal)
    yield* play.submit(field('Nom'))
  })

describe('FoodPage', () => {
  test.effect('shows what is left of the day, at most while a food has no kcal', () => {
    const skyr = {
      ...UNKNOWN,
      id: `${TODAY}T11:00:00.000Z`,
      meal: 'lunch' as const,
      name: 'Skyr',
      amount: 150,
      kcal: 94.5,
      carb_g: 6,
      protein_g: 16.5,
      fat_g: null,
    }
    const { layer } = diaryOf([UNKNOWN, skyr])
    return Effect.gen(function* () {
      const play = yield* page()
      assert.strictEqual(play.root.head().title, 'Repas')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(/^Il te reste environ 1\s?805\s?kcal, dont 113\s?g de protéines\.$/u)
      yield* play.expect(Locator.className('food-ring')).toHaveText(/^1\s?805\s?kcal restantes$/u)
      yield* play
        .expect(Locator.className('food-macros'))
        .toHaveText(/^Protéines≥\s17 sur 130\sgGlucides≥\s6\sgLipides≥\s0\sg$/u)
      // Yazio's food is its own to change
      yield* play.expect(button('Supprimer : Skyr')).toExist()
      yield* play.expect(button('Supprimer : Aliment inconnu de Yazio')).toBeAbsent()
      // On one line each
      const week = play.root.all(
        Locator.inside(Locator.className('food-week-days'), Locator.tag('li'))
      )
      assert.strictEqual(Arr.map(week, Locator.textOf)[0], 'jeu. 10 déc.≥\u00A095 kcal')
      // The macros, day by day, folded under it
      const [, latest] = play.root.all(
        Locator.inside(Locator.className('table-view'), Locator.tag('tr'))
      )
      assert.deepStrictEqual(
        latest === undefined ? [] : Arr.map(Locator.all(latest, Locator.tag('td')), Locator.textOf),
        ['jeu. 10 déc.', '≥\u00A017\u00A0g', '≥\u00A06\u00A0g', '≥\u00A00\u00A0g']
      )
    }).pipe(over(layer))
  })

  test.effect(
    'lists each food as it is counted: to the gram, to a tenth of a portion, whole',
    () => {
      const foods = [
        { name: 'Yaourt', unit: 'g', amount: 124.6 },
        { name: 'Soupe', unit: 'ml', amount: 250 },
        { name: 'Pain', unit: 'portion', amount: 1.25 },
        { name: 'Pomme', unit: 'portion', amount: 2 },
        { name: 'Café', unit: null, amount: null },
        // One of Yazio's without a unit
        { name: 'Tisane', unit: null, amount: 2 },
      ]
      const { layer } = diaryOf(
        Arr.map(foods, (food, index) => entry({ ...food, id: `${TODAY}T07:1${index}:00.000Z` }))
      )
      return Effect.gen(function* () {
        const play = yield* page()
        assert.deepStrictEqual(
          drawn(play, Locator.inside(list('Petit-déjeuner'), Locator.className('line-main'))),
          ['Yaourt125 g', 'Soupe250 ml', 'Pain1,3 portion', 'Pomme2 portions', 'Café', 'Tisane2']
        )
      }).pipe(over(layer))
    }
  )

  test.effect('deletes one food at a time: each bin waits until it is gone', () => {
    const milk = entry({ name: 'Lait', id: `${TODAY}T07:20:00.000Z` })
    const { layer, deleted, server } = diaryOf([OATS, milk])
    server.write = '3 seconds'
    const bins = [button('Supprimer : Flocons d’avoine'), button('Supprimer : Lait')]
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.click(button('Supprimer : Lait'))
      for (const bin of bins) {
        yield* play.expect(bin).toBeDisabled()
      }
      yield* TestClock.adjust('3 seconds')
      assert.deepStrictEqual(deleted, [milk.id])
      yield* play.expect(list('Petit-déjeuner')).toHaveText(/^Flocons d’avoine50\s?g190\s?kcal$/u)
      yield* play.expect(button('Supprimer : Flocons d’avoine')).toBeDisabled(false)
    }).pipe(over(layer))
  })

  test.effect('adds a recent at its tap on today’s page, then undoes it', () => {
    const { layer, logged, deleted } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.click(button(/^Skyr/u))
      assert.deepStrictEqual(logged, [{ foods: [SKYR] }])
      yield* play.expect(HtmlLocator.role('status')).toHaveText(/^Ajouté au déjeuner : Skyr/u)
      yield* play.expect(list('Déjeuner')).toHaveText(/^Skyr150\s?g/u)

      yield* play.click(button('Annuler'))
      assert.deepStrictEqual(deleted, [`${TODAY}T11:00:00.000Z`])
      yield* play.expect(button('Annuler')).toBeAbsent()
      yield* play.expect(list('Déjeuner')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('puts a recent into the list being made', () => {
    const { layer, logged } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.type(HtmlLocator.label('Nom'), 'Banane')
      yield* play.type(HtmlLocator.label('kcal en tout'), '105')
      // Behind « Saisir à la main », closed on the test host
      yield* play.submit(HtmlLocator.label('Nom'))
      yield* play.click(button(/^Skyr/u))
      assert.deepStrictEqual(logged, [])
      yield* play.expect(list('À ajouter')).toHaveText(/^Banane.*Skyr/u)
      yield* play
        .expect(Locator.text('kcal, au moins', { exact: false }))
        .toHaveText('200 kcal, au moins 17 g de protéines')

      yield* play.click(button('Ajouter au déjeuner'))
      assert.deepStrictEqual(logged, [
        {
          day: TODAY,
          meal: 'lunch',
          foods: [
            {
              name: 'Banane',
              nutrients: { kcal: 105, carb_g: null, protein_g: null, fat_g: null },
              quantity: null,
            },
            SKYR,
          ],
        },
      ])
      yield* play.expect(list('À ajouter')).toBeAbsent()
      yield* play.expect(list('Déjeuner')).toHaveText(/^Banane.*Skyr/u)
    }).pipe(over(layer))
  })

  test.effect('reads a sentence into the list, and keeps it while it gives nothing', () => {
    const { layer } = diaryOf(
      [],
      {},
      {
        ReadFood: ({ text }) => {
          if (text === 'un verre d’eau') {
            return Effect.succeed([])
          }
          return text === 'une panne'
            ? Effect.fail(new Refused({ status: 500, message: 'Claude ne répond pas.' }))
            : Effect.succeed([{ helping: SKYR, guessed: true }])
        },
      }
    )
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.type(said, 'un verre d’eau')
      yield* play.submit(said)
      // Told beside the question, not under the recents
      yield* play
        .expect(Locator.inside(Locator.className('ask'), HtmlLocator.role('alert')))
        .toHaveText('Rien à manger trouvé là-dessus.')
      yield* play.expect(said).toHaveValue('un verre d’eau')

      yield* play.type(said, 'une panne')
      yield* play.submit(said)
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Claude ne répond pas.')
      yield* play.expect(said).toHaveValue('une panne')

      yield* play.type(said, 'un skyr')
      yield* play.submit(said)
      yield* play.expect(said).toHaveValue('')
      yield* play
        .expect(list('À ajouter'))
        .toHaveText(/^Skyr\s*estimé à l’œil, corrige le poids.*95 kcal/u)
      // The grams recompute from the values read
      yield* play.type(HtmlLocator.label('Quantité de Skyr'), '200')
      yield* play.expect(list('À ajouter')).toHaveText(/126 kcal/u)
    }).pipe(over(layer))
  })

  test.effect('logs by hand and from the recents without the sign-in', () => {
    const { layer, logged } = diaryOf([], { assistant: false })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(said).toBeAbsent()
      yield* play.expect(Locator.text('Prendre une photo')).toBeAbsent()
      yield* play.expect(Locator.text('Pour lire ici, Health a besoin', { exact: false })).toExist()

      yield* play.type(HtmlLocator.label('Nom'), 'Pomme')
      yield* play.type(HtmlLocator.label('kcal en tout'), '78')
      yield* play.type(HtmlLocator.label('Quantité en g (facultatif)'), '150')
      // Behind « Saisir à la main », closed on the test host
      yield* play.submit(HtmlLocator.label('Nom'))
      yield* play.click(button('Ajouter au déjeuner'))
      yield* play.click(button(/^Skyr/u))
      assert.deepStrictEqual(
        Arr.map(logged, (input) => Arr.map(input.foods, (food) => food.name)),
        [['Pomme'], ['Skyr']]
      )
      yield* play.expect(list('Déjeuner')).toHaveText(/^Pomme150\s?g78 kcal.*Skyr/u)
    }).pipe(over(layer))
  })

  test.effect('asks another day for its meal, and moves from day to day', () => {
    const { layer, logged } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page('2026-12-08')
      // Yesterday is said of today only
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Veille' }))
        .toHaveAttribute('href', '/repas?day=2026-12-07')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Lendemain' }))
        .toHaveAttribute('href', '/repas?day=2026-12-09')
      // Nothing noted that day: nothing to weigh against the target
      yield* play.expect(Locator.className('food-hero')).toBeAbsent()
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(
          'Rien de noté ce jour-là. Un jour sans rien de noté n’est pas un jour sans manger.'
        )
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Aujourd’hui' }))
        .toHaveAttribute('href', '/repas')
      yield* play.expect(HtmlLocator.role('heading', { name: /^Les 7 jours jusqu’au/u })).toExist()

      // Not today: a recent joins the list
      yield* play.click(button(/^Skyr/u))
      yield* play.click(button('Ajouter'))
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Choisis le repas.')
      const dinner = HtmlLocator.role('radio', { name: 'Dîner' })
      yield* play.expect(dinner).toHaveAttribute('aria-disabled', false)
      yield* play.click(dinner)
      yield* play.click(button('Ajouter au dîner'))
      assert.deepStrictEqual(logged, [{ day: '2026-12-08', meal: 'dinner', foods: [SKYR] }])
      yield* play.expect(Locator.className('food-ring')).toHaveText(/^95kcal sur 1\s?900$/u)
      // Another day is its diary alone: neither today's target nor its supplements and ideas
      yield* play.expect(Locator.className('food-hero-note')).toBeAbsent()
      yield* play.expect(Locator.className('supp-today')).toBeAbsent()
      yield* play.expect(Locator.className('food-ideas')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect(
    'files a list under the meal it shows: the clock’s as last said, else the one chosen for it',
    () => {
      const { layer, logged, server } = diaryOf([])
      server.meal = 'breakfast'
      return Effect.gen(function* () {
        const play = yield* page()
        // 13:00: a write reads the day again, and the server's clock says lunch
        server.meal = 'lunch'
        yield* play.click(button(/^Skyr/u))
        yield* byHand(play, 'Banane', '105')
        yield* play.click(button('Ajouter au déjeuner'))
        assert.strictEqual(logged[1]?.meal, 'lunch')

        // A choice goes with its list: the next one starts by the clock
        yield* byHand(play, 'Riz', '260')
        yield* play.click(HtmlLocator.role('radio', { name: 'Dîner' }))
        yield* play.click(button('Ajouter au dîner'))
        yield* byHand(play, 'Pain', '200')
        yield* play.click(button('Ajouter au déjeuner'))
        assert.deepStrictEqual(
          Arr.map(logged, (input) => input.meal ?? 'the clock'),
          ['the clock', 'lunch', 'dinner', 'lunch']
        )
      }).pipe(over(layer))
    }
  )

  test.effect('files a list made before midnight on the day it was made under', () => {
    const { layer, logged, server } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* byHand(play, 'Gratin', '520')
      server.today = '2026-12-11'
      yield* play.click(button('Ajouter au déjeuner'))
      assert.deepStrictEqual(
        Arr.map(logged, (input) => [input.day, input.meal]),
        [[TODAY, 'lunch']]
      )
    }).pipe(over(layer))
  })

  test.effect('keeps what joins the list while the list before it is being saved', () => {
    const { layer, logged, server } = diaryOf([])
    server.write = '3 seconds'
    return Effect.gen(function* () {
      const play = yield* page()
      yield* byHand(play, 'Banane', '105')
      yield* play.click(button('Ajouter au déjeuner'))
      yield* byHand(play, 'Riz', '260')
      yield* TestClock.adjust('3 seconds')
      assert.deepStrictEqual(
        Arr.map(logged, (input) => Arr.map(input.foods, (food) => food.name)),
        [['Banane']]
      )
      yield* play.expect(list('À ajouter')).toHaveText(/^Riz/u)
      yield* play.expect(list('Déjeuner')).toHaveText(/^Banane/u)
    }).pipe(over(layer))
  })

  test.effect('holds the sentence while Claude reads it', () => {
    const { layer } = diaryOf(
      [],
      {},
      { ReadFood: () => Effect.as(Effect.sleep('5 seconds'), [{ helping: SKYR, guessed: false }]) }
    )
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.type(said, 'un skyr')
      yield* play.submit(said)
      yield* play.expect(button('Lecture…')).toExist()
      yield* play.expect(said).toBeDisabled()
      yield* TestClock.adjust('5 seconds')
      yield* play.expect(said).toBeDisabled(false)
      yield* play.expect(list('À ajouter')).toHaveText(/^Skyr/u)
    }).pipe(over(layer))
  })

  test.effect('refuses more foods than a meal takes in a sentence, and keeps the list', () => {
    const { layer, logged } = diaryOf(
      [],
      {},
      {
        ReadFood: () =>
          Effect.succeed(
            Arr.map(Arr.range(1, 51), (index) => ({
              helping: { ...SKYR, name: `Aliment ${index}` },
              guessed: false,
            }))
          ),
      }
    )
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.type(said, 'cinquante et un aliments')
      yield* play.submit(said)
      yield* play.click(button('Ajouter au déjeuner'))
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('50 aliments au plus.')
      assert.deepStrictEqual(logged, [])
      yield* play.expect(list('À ajouter')).toHaveText(/^Aliment 1.*Aliment 51/u)
    }).pipe(over(layer))
  })

  test.effect('keeps the list being made when the read again fails, and says so', () => {
    const skyr = {
      ...UNKNOWN,
      id: `${TODAY}T11:00:00.000Z`,
      meal: 'lunch' as const,
      name: 'Skyr',
      amount: 150,
      kcal: 94.5,
    }
    const { layer, server } = diaryOf([skyr])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* byHand(play, 'Banane', '105')
      yield* play.expect(list('À ajouter')).toHaveText(/^Banane/u)
      // A food deleted reads the day again, and that read fails
      server.down = true
      yield* play.click(button('Supprimer : Skyr'))
      yield* play.expect(Locator.text('Pas à jour, la dernière lecture a échoué.')).toExist()
      yield* play.expect(list('À ajouter')).toHaveText(/^Banane/u)
      yield* play.expect(HtmlLocator.role('heading', { name: 'Repas' })).toExist()
    }).pipe(over(layer))
  })

  test.effect('adds to the meal whose « Ajouter » was tapped, then lets the clock choose', () => {
    const { layer, logged } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.click(button('Ajouter un aliment au dîner'))
      yield* play.expect(Locator.className('food-for')).toHaveText('Pour le dîner')
      yield* play.click(button(/^Skyr/u))
      yield* play.expect(list('Dîner')).toHaveText(/^Skyr/u)
      // The choice went with the food: the next tap goes by the clock
      yield* play.expect(Locator.className('food-for')).toBeAbsent()
      yield* play.click(button(/^Skyr/u))
      // A list made after « Ajouter » goes to its meal too, until the cross lets it go
      yield* play.click(button('Ajouter un aliment à la collation'))
      yield* byHand(play, 'Pomme', '78')
      yield* play.expect(button('Ajouter à la collation')).toExist()
      assert.deepStrictEqual(logged, [
        { day: TODAY, meal: 'dinner', foods: [SKYR] },
        { foods: [SKYR] },
      ])
    }).pipe(over(layer))
  })

  test.effect(
    'brings the list under way to the meal whose « Ajouter » was tapped, and says it',
    () => {
      const { layer } = diaryOf([])
      // Each time the page moved to the adding or took the focus, by its log: every mount but a
      // panel's reveal
      const shown = (play: Effect.Success<ReturnType<typeof page>>) =>
        Arr.filter(
          Str.split(TestHost.formatTimeline(play.root.log()), '\n'),
          (line) => Str.includes(' MountStarted ')(line) && !Str.includes('RevealPanel')(line)
        ).length
      return Effect.gen(function* () {
        const play = yield* page()
        yield* byHand(play, 'Pomme', '78')
        yield* play.click(button('Ajouter un aliment au dîner'))
        yield* play
          .expect(HtmlLocator.role('heading', { name: 'À ajouter au dîner', level: 3 }))
          .toExist()
        yield* play.expect(button('Ajouter au dîner')).toExist()
        assert.strictEqual(shown(play), 1)
        // The last line removed: the meal stays chosen, and nothing moves nor takes the focus
        yield* play.click(button('Retirer : Pomme'))
        yield* play.expect(Locator.className('food-for')).toHaveText('Pour le dîner')
        assert.strictEqual(shown(play), 1)
        yield* play.click(button('Ajouter un aliment au déjeuner'))
        assert.strictEqual(shown(play), 2)
      }).pipe(over(layer))
    }
  )

  test.effect('neither moves nor takes the focus again when Back brings the page back', () => {
    const { layer } = appOver('/repas', diaryOf([]))
    // How many times a meal's « Ajouter » brought the adding into view, by the app's log
    const asked = (play: {
      readonly root: Pick<Effect.Success<ReturnType<typeof page>>['root'], 'log'>
    }) =>
      Arr.filter(Str.split(TestHost.formatTimeline(play.root.log()), '\n'), (line) =>
        Str.includes(' MountStarted ShowAsked')(line)
      ).length
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.click(button('Ajouter un aliment au dîner'))
      yield* play.click(button(/^Skyr/u))
      yield* play.expect(HtmlLocator.role('status')).toHaveText(/^Ajouté au dîner : Skyr/u)
      assert.strictEqual(asked(play), 1)
      yield* router.navigate('/settings')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Réglages', level: 1 })).toExist()
      yield* router.back
      yield* play.expect(button('Ajouter un aliment au dîner')).toExist()
      assert.strictEqual(asked(play), 1)
    }).pipe(over(layer))
  })

  test.effect(
    'lists today’s supplements to tick, their rhythm and a nutrient over its limit',
    () => {
      const { layer } = diaryOf([], { supplements: supplementsOn(SUPPLEMENTS, TODAY) })
      return Effect.gen(function* () {
        const play = yield* page()
        const today = Locator.className('supp-today')
        const ticks = Locator.inside(today, Locator.className('tick'))
        yield* play.expect(ticks).toHaveCount(2)
        yield* play.expect(HtmlLocator.role('status')).toHaveText('0 sur 2')
        // Not a dose day: its rhythm, not a moment
        yield* play
          .expect(
            Locator.inside(
              today,
              Locator.text(
                'Vitamine D, pas aujourd’hui, tous les 7\u00A0jours, prochaine le 15\u00A0décembre.'
              )
            )
          )
          .toExist()
        yield* play
          .expect(Locator.inside(today, Locator.className('tip')))
          .toHaveText(/^Magnésium, 300\smg par jour\. .*le risque est surtout un effet laxatif\.$/u)
        // A tick says the count at once, and a second tap takes it back
        const magnesium = button('Pris : Magnésium, Marque A, 2 gélules')
        yield* play.click(magnesium)
        yield* play.expect(magnesium).toHaveAttribute('aria-pressed', 'true')
        yield* play.expect(HtmlLocator.role('status')).toHaveText('1 sur 2')
        yield* play.click(button(/^Pris : Ashwagandha/u))
        yield* play.expect(HtmlLocator.role('status')).toHaveText('Tout est pris')
        yield* play.click(magnesium)
        yield* play.expect(HtmlLocator.role('status')).toHaveText('1 sur 2')
        // The table of nutrients is folded
        const nutrients = Locator.inside(Locator.className('supp-nutrients'), Locator.tag('tbody'))
        yield* play
          .expect(nutrients)
          .toHaveText(/Magnésium300\smg.{0,4}Au-dessus.{0,4}250\smg, compléments seuls/u)
        yield* play
          .expect(nutrients)
          .toHaveText(/Vitamine D25\sµg.{0,4}Sous la limite.{0,4}100\sµg, aliments compris/u)
        yield* play.expect(nutrients).toHaveText(/Ashwagandha600\smgpas de limite/u)
      }).pipe(over(layer))
    }
  )

  test.effect('ticks one of two supplements of one name at one moment, the other not', () => {
    const iron = (brand: string): Supplement => ({
      name: 'Fer',
      brand,
      unit_name: 'gélule',
      intakes: [{ moment: 'breakfast', units: 1 }],
      serving_units: 1,
      contents: [{ nutrient: 'iron', amount: 14, unit: 'mg' }],
      every_days: 1,
      start: '2026-11-01',
    })
    const { layer } = diaryOf([], {
      supplements: supplementsOn([iron('Marque A'), iron('Marque B')], TODAY),
    })
    return Effect.gen(function* () {
      const play = yield* page()
      // One tick, one taken: a key shared by both would tick both
      yield* play.click(button(/^Pris : Fer, Marque B/u))
      yield* play.expect(HtmlLocator.role('status')).toHaveText('1 sur 2')
      yield* play.expect(button(/^Pris : Fer, Marque A/u)).toHaveAttribute('aria-pressed', 'false')
    }).pipe(over(layer))
  })

  test.effect('says when no supplement is recorded', () => {
    const { layer } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play
        .expect(Locator.inside(Locator.className('supp-today'), Locator.className('supp-none')))
        .toHaveText('Aucun complément enregistré. Demande à Claude d’en ajouter un.')
      yield* play.expect(Locator.className('supp-nutrients')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('opens a day of meal ideas while nothing is noted, folds it once a food is', () => {
    const { layer } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      // Open as a property: the page sets it, the reader toggles it
      const opened = () =>
        Arr.map(
          play.root.all(Locator.inside(Locator.className('food-ideas'), Locator.tag('details'))),
          (node) => node.props?.['open']
        )
      assert.deepStrictEqual(opened(), [true])
      const meals = Locator.inside(Locator.className('food-ideas-list'), Locator.tag('li'))
      yield* play.expect(meals).toHaveCount(4)
      yield* play
        .expect(Locator.inside(Locator.className('food-ideas'), Locator.text('Collation 17–18 h')))
        .toExist()
      // The day's total kept whole, each figure with its unit
      yield* play
        .expect(Locator.inside(Locator.className('food-ideas'), Locator.className('note')))
        .toHaveText(/^En tout 1\s902\skcal et 140\sg de protéines\.$/u)
      // The browser says so of the page's own setting too: no choice of the reader's
      const details = Locator.inside(Locator.className('food-ideas'), Locator.tag('details'))
      yield* play.fire(details, 'toggle', { open: true })
      yield* play.click(button(/^Skyr/u))
      yield* play.expect(list('Déjeuner')).toExist()
      assert.deepStrictEqual(opened(), [false])
      // Opened again by the reader, it stays open through what the page draws again
      yield* play.fire(details, 'toggle', { open: true })
      yield* play.click(button(/^Skyr/u))
      yield* play.expect(list('Déjeuner')).toHaveText(/^Skyr.*Skyr/u)
      assert.deepStrictEqual(opened(), [true])
    }).pipe(over(layer))
  })

  test.effect('says when no combination of meals fits the target', () => {
    const { layer } = diaryOf([], { ideas: { kind: 'none' } })
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play
        .expect(Locator.inside(Locator.className('food-ideas'), Locator.className('note')))
        .toHaveText('Aucune combinaison du catalogue ne tient ta cible du jour.')
      yield* play.expect(Locator.className('food-ideas-list')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('shows no day to come', () => {
    const { layer } = diaryOf([])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.expect(HtmlLocator.role('link', { name: 'Lendemain' })).toBeAbsent()
      yield* play.expect(HtmlLocator.role('link', { name: 'Hier' })).toExist()
      yield* play.expect(HtmlLocator.role('link', { name: 'Aujourd’hui' })).toBeAbsent()
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Rien de noté aujourd’hui. Note ton premier repas, le compte se fait seul.')
      // The target is said once, under the ring, with the day's type and where it comes from
      yield* play
        .expect(Locator.className('food-hero-note'))
        .toHaveText(
          /^Jour facile, 1\s?900\s?kcal et 130\s?g de protéines\. C’est 1\s?590 de base, plus 310 estimés pour ta séance\.$/u
        )
      // Every meal is there to be added to
      yield* play.expect(button(/^Ajouter un aliment/u)).toHaveCount(4)
    }).pipe(over(layer))
  })
})

describe('what leads to a page of its own', () => {
  const pencils = link(/^Corriger : /u)
  const ways = Locator.className('plate-ways')

  test.effect('is a pencil on the app’s own foods alone, none while a list is being made', () => {
    const { layer } = diaryOf([UNKNOWN, OATS])
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play
        .expect(pencils)
        .toHaveAttribute('href', `/repas/${TODAY}/aliment/${encodeURIComponent(OATS.id)}`)
      yield* play.expect(pencils).toHaveCount(1)
      yield* play.expect(ways).toExist()
      // Any of them would lose the list
      yield* byHand(play, 'Pomme', '78')
      yield* play.expect(pencils).toBeAbsent()
      yield* play.expect(ways).toBeAbsent()
      yield* play.click(button('Retirer : Pomme'))
      yield* play.expect(pencils).toHaveCount(1)
      yield* play.expect(ways).toExist()
    }).pipe(over(layer))
  })

  test.effect('waits for what Claude is reading', () => {
    const { layer } = diaryOf(
      [OATS],
      {},
      { ReadFood: () => Effect.as(Effect.sleep('5 seconds'), []) }
    )
    return Effect.gen(function* () {
      const play = yield* page()
      yield* play.type(said, 'un verre d’eau')
      yield* play.submit(said)
      yield* play.expect(pencils).toBeAbsent()
      yield* play.expect(ways).toBeAbsent()
      yield* TestClock.adjust('5 seconds')
      yield* play.expect(pencils).toExist()
      yield* play.expect(ways).toExist()
    }).pipe(over(layer))
  })

  test.effect('is the last day the meal was noted, the clock’s meal or the one chosen', () => {
    const rice = entry({ day: '2026-12-07', meal: 'dinner', name: 'Riz' })
    const { layer, server } = diaryOf([rice, YOGHURT, BANANA, OATS])
    server.meal = 'breakfast'
    return Effect.gen(function* () {
      const play = yield* page()
      const again = Locator.inside(ways, link('Reprendre un repas'))
      yield* play.expect(again).toHaveAttribute('href', `/repas/${YESTERDAY}/refaire/breakfast`)
      yield* play.click(button('Ajouter un aliment au dîner'))
      yield* play.expect(again).toHaveAttribute('href', '/repas/2026-12-07/refaire/dinner')
      // Never noted before today
      yield* play.click(button('Ajouter un aliment à la collation'))
      yield* play.expect(Locator.className('food-for')).toHaveText('Pour la collation')
      yield* play.expect(again).toBeAbsent()
      yield* play
        .expect(Locator.inside(ways, link('Voir le poids et les mesures')))
        .toHaveAttribute('href', '/nutrition')
      yield* play.click(button('Ajouter un aliment au dîner'))
      assert.deepStrictEqual(drawn(play, ways), [
        'Ajouter un repas',
        '‹scan-barcode› Code-barres',
        '‹repeat-2› Reprendre un repas',
        '‹scale› Voir le poids et les mesures',
      ])
    }).pipe(over(layer))
  })

  test.effect('is a bar code’s, for the day shown, its meal only once one is chosen', () => {
    const { layer } = diaryOf([OATS])
    const code = Locator.inside(ways, link('Code-barres'))
    return Effect.gen(function* () {
      const today = yield* page()
      // To the meal of the clock, when it is added
      yield* today.expect(code).toHaveAttribute('href', '/repas/code')
      yield* today.click(button('Ajouter un aliment au dîner'))
      yield* today.expect(code).toHaveAttribute('href', '/repas/code?meal=dinner')
      const past = yield* page(YESTERDAY)
      yield* past.expect(code).toHaveAttribute('href', `/repas/code?day=${YESTERDAY}`)
      yield* past.click(button('Ajouter un aliment au petit-déjeuner'))
      yield* past
        .expect(code)
        .toHaveAttribute('href', `/repas/code?day=${YESTERDAY}&meal=breakfast`)
    }).pipe(over(layer))
  })

  test.effect('is a meal to do again on a past day, each that has foods; today’s never', () => {
    const { layer } = diaryOf([YOGHURT, BANANA, OATS])
    const again = link(/^Refaire ce repas/u)
    return Effect.gen(function* () {
      const past = yield* page(YESTERDAY)
      yield* past.expect(again).toHaveCount(1)
      assert.deepStrictEqual(Arr.take(drawn(past, Locator.className('food-meal-block')), 12), [
        'Petit-déjeuner',
        '167 kcal',
        'Yaourt nature125 g',
        '78 kcal',
        '‹pencil›',
        '‹trash-2›',
        'Banane100 g',
        '89 kcal',
        '‹pencil›',
        '‹trash-2›',
        '‹plus› Ajouter',
        '‹repeat-2› Refaire ce repas',
      ])
      yield* past
        .expect(link('Refaire ce repas : Petit-déjeuner'))
        .toHaveAttribute('href', `/repas/${YESTERDAY}/refaire/breakfast`)
      // It would lose the list being made
      yield* byHand(past, 'Pomme', '78')
      yield* past.expect(again).toBeAbsent()
      yield* past.click(button('Retirer : Pomme'))
      yield* past.expect(again).toHaveCount(1)
      // Into today’s only, from its own page, whatever the meal chosen
      yield* past.click(button('Ajouter un aliment au petit-déjeuner'))
      yield* past.expect(ways).toExist()
      yield* past.expect(link('Reprendre un repas')).toBeAbsent()
      const today = yield* page()
      yield* today.expect(again).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('what was just done', () => {
  const notice = Locator.className('plate-done')

  test.effect.each([
    { url: '/repas?said=edited', says: 'Aliment corrigé.' },
    { url: '/repas?said=added', says: 'Aliment ajouté.' },
    {
      url: '/repas?said=repeated&meal=breakfast',
      says: 'Petit-déjeuner recopié pour aujourd’hui.',
    },
    { url: '/repas?said=repeated&meal=snack', says: 'Collation recopiée pour aujourd’hui.' },
  ])('is said under the head, asking for the focus: $says', ({ url, says }) => {
    const { layer } = appOver(url, diaryOf([]))
    return Effect.gen(function* () {
      const play = yield* opened
      assert.deepStrictEqual(drawn(play, notice), [`‹circle-check› ${says}`])
      yield* play.expect(notice).toHaveAttributes({ role: 'status', tabindex: '-1', autofocus: '' })
    }).pipe(over(layer))
  })

  test.effect.each([
    { of: 'a copy that names no meal', url: '/repas?said=repeated' },
    { of: 'a meal of which nothing is said', url: '/repas?meal=breakfast' },
  ])('is nothing at the address of $of', ({ url }) => {
    const { layer } = appOver(url, diaryOf([]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(HtmlLocator.role('heading', { name: 'Repas', level: 1 })).toExist()
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('is still said once the ideas are opened, which Back gives as they were left', () => {
    const { layer } = appOver('/repas?said=edited', diaryOf([OATS]))
    const ideas = Locator.inside(Locator.className('food-ideas'), Locator.tag('details'))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      const isOpen = () => play.root.all(ideas)[0]?.props?.['open']
      assert.strictEqual(isOpen(), false)
      yield* play.fire(ideas, 'toggle', { open: true })
      yield* play.expect(notice).toExist()
      yield* router.navigate(`/repas?day=${YESTERDAY}`)
      yield* play.expect(ideas).toBeAbsent()
      yield* router.back
      yield* play.expect(notice).toBeAbsent()
      assert.strictEqual(isOpen(), true)
    }).pipe(over(layer))
  })

  test.effect('is said of its own day alone, and once: Back does not bring it again', () => {
    const { layer } = appOver(`/repas?day=${YESTERDAY}&said=edited`, diaryOf([]))
    const day = Locator.className('food-day-name')
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.expect(notice).toExist()
      yield* router.navigate('/repas?day=2026-12-08')
      yield* play.expect(day).toHaveText('mardi 8 décembre')
      yield* play.expect(notice).toBeAbsent()
      yield* router.back
      yield* play.expect(day).toHaveText('mercredi 9 décembre')
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })
})
