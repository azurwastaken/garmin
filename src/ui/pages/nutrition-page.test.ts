// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { addDays } from '../../days.ts'
import { unbroken } from '../../format.ts'
import { leverWindows } from '../../nutrition/levers.ts'
import { nutritionView } from '../../nutrition/nutrition.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { DEFAULT_PLAN } from '../../nutrition/plan.ts'
import type { Supplement } from '../../nutrition/supplements.ts'
import { dailyWeighIns } from '../../nutrition/trend.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { NutritionPage } from './nutrition-page.ts'

// The neighbours of a row read as one text
// cspell:words kcalet

// The nutrition page on a test host, over made-up weigh-ins, sessions, supplements and diary

const TODAY = '2026-12-10'

// A weigh-in every other day for four weeks, losing 0.4 kg a week
const WEIGH_INS = dailyWeighIns(
  Array.from({ length: 15 }, (_, index) => {
    const day = addDays(TODAY, -2 * (14 - index))
    return {
      time: `${day}T06:00:00.000Z`,
      day,
      weight_kg: 72 - (0.4 / 7) * 2 * index,
      body_fat_pct: 18,
      muscle_mass_kg: 55,
    }
  })
)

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

const viewOf = (change: Partial<Parameters<typeof nutritionView>[0]> = {}): NutritionView =>
  nutritionView({
    plan: DEFAULT_PLAN,
    today: TODAY,
    span: 90,
    weighIns: WEIGH_INS,
    done: [],
    planned: [],
    z4FloorBpm: null,
    supplements: SUPPLEMENTS,
    facts: {
      active_days: 20,
      strength_sessions: 4,
      running_km: 240,
      steps: Array.from({ length: 28 }, () => 6000),
      nights: [],
    },
    windows: leverWindows(TODAY),
    food: [],
    ...change,
  })

// The page at a span, over what the server answers for it
const pageOf = (answer: Effect.Effect<NutritionView, Refused>, days: 90 | 365 = 90) => {
  const spans: Array<number> = []
  return {
    spans,
    play: HtmlPlay.make(NutritionPage, { route: AppRoute.Nutrition({ search: { days } }) }).pipe(
      over(
        apiOf({
          Nutrition: ({ span }) => {
            spans.push(span)
            return answer
          },
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    ),
  }
}

// The elements `outer` matches that hold a match of `inner`
const holding = (outer: Locator.Locator, inner: Locator.Locator) =>
  Locator.make('an element holding another', (root) =>
    Arr.filter(Locator.all(root, outer), (node) => Locator.all(node, inner).length > 0)
  )

const section = (name: string) => holding(Locator.tag('section'), Locator.text(name))

describe('NutritionPage', () => {
  test.effect('shows a loading line until the server answers', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.never).play
      assert.strictEqual(play.root.head().title, 'Poids')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Poids', level: 1 })).toExist()
      yield* play.expect(Locator.text('Chargement…')).toExist()
      yield* play.expect(Locator.className('lead')).toBeAbsent()
    })
  )

  test.effect('says so when the server refuses', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(
        Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' }))
      ).play
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Le poids ne se charge pas.')
    })
  )

  test.effect('asks for the span of the URL, and links to the other one', () =>
    Effect.gen(function* () {
      const year = pageOf(Effect.succeed(viewOf({ span: 365 })), 365)
      const play = yield* year.play
      assert.deepStrictEqual(year.spans, [365])
      yield* play
        .expect(HtmlLocator.role('link', { name: '90 jours' }))
        .toHaveAttributes({ href: '/nutrition', 'aria-current': false, class: false })
      yield* play
        .expect(HtmlLocator.role('link', { name: '1 an' }))
        .toHaveAttributes({ href: '/nutrition?days=365', 'aria-current': 'page', class: 'on' })
      yield* play
        .expect(
          Locator.attr('aria-label', /^Poids sur 1 an, dernière pesée 70,4\u00A0kg le jeu\. 10 déc\./u)
        )
        .toExist()
    })
  )

  test.effect('says the pace against the plan, and draws the mean toward the target', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(/^Tu perds 400\sg par semaine, c’est ce que tu visais\.$/u)
      yield* play.expect(Locator.className('hero')).toHaveText(/^70,[0-9]kg$/u)
      yield* play
        .expect(Locator.className('weight-figure-words'))
        .toHaveText(/^moyenne sur 7 jours, encore 2,[0-9] kg jusqu’à 68 kg$/u)
      yield* play.expect(Locator.text('Dans la cible')).toHaveAttribute('class', 'status good')
      yield* play
        .expect(HtmlLocator.role('img', { name: /^Poids, moyenne sur 7 jours : 70,[0-9]\skg/u }))
        .toExist()
      yield* play.expect(Locator.text('68\u00A0kg, ta cible')).toExist()
      yield* play
        .expect(Locator.inside(Locator.className('weight-legend'), Locator.tag('li')))
        .toHaveCount(4)
      // On track: no warning beside the drawing
      yield* play
        .expect(Locator.inside(Locator.className('weight-hero'), Locator.className('tip')))
        .toBeAbsent()
    })
  )

  test.effect(
    'writes the target to its tenth and the pace to its hundredth, the same everywhere',
    () =>
      Effect.gen(function* () {
        const plan = { ...DEFAULT_PLAN, target_kg: 68.5, loss_kg_per_week: { min: 0.25, max: 0.5 } }
        const play = yield* pageOf(Effect.succeed(viewOf({ plan }))).play
        yield* play.expect(Locator.className('weight-figure-words')).toHaveText(/jusqu’à 68,5 kg$/u)
        yield* play
          .expect(Locator.inside(Locator.className('weight-plan'), Locator.className('note')))
          .toHaveText(/^Vers 68,5\skg, à 0,25 à 0,5\skg de moins par semaine/u)
      })
  )

  test.effect('warns beside the drawing of a loss too fast, kindly', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed({ ...viewOf(), status: 'too-fast' as const })).play
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(/plus vite que prévu\. Mange un peu plus les jours faciles/u)
      yield* play
        .expect(Locator.inside(Locator.className('weight-hero'), Locator.className('tip')))
        .toHaveText(/te blesser\. Mange un peu plus/u)
    })
  )

  test.effect('says what today needs, from its type, and the plan with the phase after', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      yield* play
        .expect(Locator.className('weight-need-figure'))
        .toHaveText(/^1\s900kcal(?:et) 130\sg de protéines$/u)
      yield* play.expect(Locator.text('Jour de repos, rien de prévu ni de fait.')).toExist()
      yield* play
        .expect(
          Locator.inside(
            Locator.className('weight-need'),
            HtmlLocator.role('link', { name: 'Repas' })
          )
        )
        .toHaveAttribute('href', '/repas')
      yield* play
        .expect(Locator.text(unbroken('Déficit jusqu’au 31 janvier 2027, encore 53 jours.')))
        .toExist()
      yield* play
        .expect(Locator.inside(Locator.className('weight-plan'), Locator.tag('b')))
        .toHaveText('Marathon de Paris')
    })
  )

  test.effect('says « au moins » of what was eaten when a food gives no kcal', () =>
    Effect.gen(function* () {
      const entry = (id: string, kcal: number | null) => ({
        day: TODAY,
        id,
        time: `${TODAY} 08:00:00`,
        meal: 'breakfast' as const,
        name: 'Pain',
        amount: 100,
        unit: 'g',
        kcal,
        carb_g: null,
        protein_g: null,
        fat_g: null,
      })
      const play = yield* pageOf(
        Effect.succeed(viewOf({ food: [entry('a', 1200), entry('b', null)] }))
      ).play
      yield* play
        .expect(Locator.inside(Locator.className('weight-need'), Locator.text('Tu en es à')))
        .toHaveText(/^Tu en es à au moins 1\s200 kcal\./u)
    })
  )

  test.effect('lists a day of meals for the target, with their total', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      const ideas = section('Idées pour aujourd’hui')
      yield* play.expect(Locator.inside(ideas, Locator.tag('li'))).toHaveCount(4)
      yield* play.expect(Locator.inside(ideas, Locator.text('Déjeuner au bureau'))).toExist()
      yield* play.expect(Locator.inside(ideas, Locator.text('Collation 17–18 h'))).toExist()
      yield* play
        .expect(
          Locator.inside(
            ideas,
            Locator.text(', pour 1\u202F900\u00A0kcal et 130\u00A0g de protéines', { exact: false })
          )
        )
        .toExist()
      // The day's total kept whole, each figure with its unit
      yield* play
        .expect(
          Locator.inside(
            ideas,
            Locator.text('En tout 1\u202F902\u00A0kcal et 140\u00A0g de protéines')
          )
        )
        .toExist()
    })
  )

  test.effect('says when no combination of meals fits the target', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed({ ...viewOf(), ideas: { kind: 'none' } })).play
      const ideas = section('Idées pour aujourd’hui')
      yield* play
        .expect(Locator.inside(ideas, Locator.className('note')))
        .toHaveText('Aucune combinaison du catalogue ne tient 1 900 kcal et 130 g de protéines.')
      yield* play.expect(Locator.inside(ideas, Locator.tag('li'))).toBeAbsent()
    })
  )

  test.effect('lists today’s supplements to tick, their rhythm and a nutrient over its limit', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      const today = Locator.className('supp-today')
      yield* play.expect(Locator.inside(today, HtmlLocator.role('checkbox'))).toHaveCount(2)
      yield* play
        .expect(Locator.inside(today, Locator.className('supp-head')))
        .toHaveText('À prendre aujourd’hui0 sur 2')
      yield* play
        .expect(HtmlLocator.role('checkbox', { name: /^MagnésiumMarque A2 gélules$/u }))
        .toExist()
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
      yield* play.click(HtmlLocator.role('checkbox', { name: /^Magnésium/u }))
      yield* play
        .expect(Locator.inside(today, Locator.className('supp-head')))
        .toHaveText('À prendre aujourd’hui1 sur 2')
      // The table of nutrients is folded
      const nutrients = Locator.inside(Locator.className('supp-nutrients'), Locator.tag('tbody'))
      yield* play
        .expect(nutrients)
        .toHaveText(/Magnésium300\smg.{0,4}Au-dessus.{0,4}250\smg, compléments seuls/u)
      yield* play
        .expect(nutrients)
        .toHaveText(/Vitamine D25\sµg.{0,4}Sous la limite.{0,4}100\sµg, aliments compris/u)
      yield* play.expect(nutrients).toHaveText(/Ashwagandha600\smgpas de limite/u)
    })
  )

  test.effect('ticks one of two supplements of one name at one moment, the other not', () =>
    Effect.gen(function* () {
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
      const play = yield* pageOf(
        Effect.succeed(viewOf({ supplements: [iron('Marque A'), iron('Marque B')] }))
      ).play
      const today = Locator.className('supp-today')
      yield* play.expect(Locator.inside(today, HtmlLocator.role('checkbox'))).toHaveCount(2)
      // One tick, one taken: a key shared by both would tick both
      yield* play.click(HtmlLocator.role('checkbox', { name: /^FerMarque B/u }))
      yield* play
        .expect(Locator.inside(today, Locator.className('supp-head')))
        .toHaveText('À prendre aujourd’hui1 sur 2')
    })
  )

  test.effect('says when no supplement is recorded', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf({ supplements: [] }))).play
      const today = Locator.className('supp-today')
      yield* play
        .expect(Locator.inside(today, Locator.className('supp-none')))
        .toHaveText('Aucun complément enregistré. Demande à Claude d’en ajouter un.')
      yield* play.expect(Locator.className('supp-nutrients')).toBeAbsent()
    })
  )

  test.effect('folds the peak weight and its levers', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      yield* play
        .expect(Locator.className('weight-peak-levers'))
        .toHaveText(/^Poids de forme · long terme.*Cible proche du plan : 68 kg/u)
      const levers = Locator.inside(Locator.className('levers'), Locator.tag('li'))
      yield* play.expect(levers).toHaveCount(10)
      // 6 000 steps a day, under the goal: room, with its number and its window
      yield* play
        .expect(Locator.className('levers'))
        .toHaveText(
          /Pas au quotidienÀ travailler6\s000 pas\/jour · du 12 novembre 2026 au 9 décembre 2026/u
        )
    })
  )

  test.effect('holds without a phase of the plan, and without a weigh-in', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(
        Effect.succeed(
          viewOf({ plan: { ...DEFAULT_PLAN, phases: [] }, weighIns: dailyWeighIns([]) })
        )
      ).play
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(
          'Pas encore assez de pesées pour une tendance. Pèse-toi le matin, plusieurs fois par semaine.'
        )
      yield* play
        .expect(Locator.inside(Locator.className('weight-hero'), Locator.className('empty')))
        .toHaveText(/^Pas encore de pesée sur cette période\./u)
      yield* play.expect(Locator.text('Hors plan. Aucune phase ne couvre aujourd’hui.')).toExist()
      yield* play.expect(Locator.text('Aucune pesée.')).toExist()
      yield* play
        .expect(Locator.text('Aucune pesée du 27\u00A0novembre 2026 au 10\u00A0décembre 2026.'))
        .toExist()
      yield* play
        .expect(
          Locator.attr(
            'aria-label',
            /^Poids sur 90 jours, aucune pesée, tendance : pas assez de pesées, statut : Hors plan$/u
          )
        )
        .toExist()
    })
  )

  test.effect('folds fat and muscle, and how it is computed', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      yield* play
        .expect(Locator.inside(Locator.className('weight-composition'), Locator.tag('svg')))
        .toHaveCount(2)
      yield* play
        .expect(Locator.className('folds'))
        .toHaveText(/La ligne est la moyenne de tes pesées sur 7 jours/u)
    })
  )

  test.effect('hydrates what the server rendered', () =>
    Effect.gen(function* () {
      const result = yield* ssr(NutritionPage, { route: AppRoute.Nutrition() }).pipe(
        over(
          apiOf({ Nutrition: () => Effect.succeed(viewOf()) }).pipe(
            Layer.provideMerge(TestHost.layer())
          )
        )
      )
      assert.include(result.html, 'Ce qu’il te faut aujourd’hui')
      assert.include(result.html, 'Poids de forme · long terme')
    })
  )
})
