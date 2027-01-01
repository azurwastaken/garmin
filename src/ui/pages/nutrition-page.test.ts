// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, String as Str } from 'effect'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { unbroken } from '../../format.ts'
import { measurementsView } from '../../nutrition/measure.ts'
import type { Entry, MeasurementsView } from '../../nutrition/measure.ts'
import type { nutritionView, NutritionView } from '../../nutrition/nutrition.ts'
import { DEFAULT_PLAN } from '../../nutrition/plan.ts'
import { TURNING } from '../../nutrition/testing.ts'
import { dailyWeighIns } from '../../nutrition/trend.ts'
import { eatenBefore, LATEST, viewOn, weighed } from '../nutrition/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf, drawn } from '../testing.ts'

import { NutritionPage } from './nutrition-page.ts'

// The nutrition page on a test host, over made-up weigh-ins and sessions

const TODAY = '2026-12-10'
const PEAK = Locator.className('weight-peak-levers')

const viewOf = (change: Partial<Parameters<typeof nutritionView>[0]> = {}) => viewOn(TODAY, change)

// The same on a day of the plan that turns
const viewIn = (today: string, weighIns: ReturnType<typeof dailyWeighIns>) =>
  viewOn(today, { plan: TURNING, weighIns })

// The body's measurements, these sheets of them
const measured = (...sheets: ReadonlyArray<Entry>) =>
  Effect.succeed(measurementsView(sheets, TODAY))

// The page at a span, over what the server answers for it
const pageOf = (
  answer: Effect.Effect<NutritionView, Refused>,
  days: 90 | 365 = 90,
  measurements: Effect.Effect<MeasurementsView, Refused> = measured()
) => {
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
          Measurements: () => measurements,
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    ),
  }
}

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
          Locator.attr(
            'aria-label',
            /^Poids sur 1 an, dernière pesée 70,4\u00A0kg le jeu\. 10 déc\./u
          )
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
        const plan = {
          ...DEFAULT_PLAN,
          target_kg: 68.46,
          loss_kg_per_week: { min: 0.254, max: 0.496 },
        }
        const play = yield* pageOf(Effect.succeed(viewOf({ plan }))).play
        yield* play.expect(Locator.className('weight-figure-words')).toHaveText(/jusqu’à 68,5 kg$/u)
        yield* play
          .expect(Locator.inside(Locator.className('weight-plan'), Locator.className('note')))
          .toHaveText(/^Vers 68,5\skg, à 0,25 à 0,5\skg de moins par semaine/u)
        // The last fortnight weighs 70.74 kg: 4.06 to 6.29 kg over the peak's range, 2.28 over the target
        assert.deepStrictEqual(Arr.filter(drawn(play, PEAK), Str.includes('Encore ')), [
          'Encore 4,1 à 6,3 kg : 8,2 à 24,8 semaines à 0,25–0,5 kg par semaine, entre le 6 février 2027 et le 2 juin 2027. Au-delà du déficit en cours (jusqu’au 31 janvier 2027) : plutôt après Marathon de Paris.',
          'Cible proche du plan : 68,5 kg (moyenne actuelle 70,7 kg). Encore 2,3 kg : 4,6 à 9 semaines à 0,25–0,5 kg par semaine, entre le 12 janvier 2027 et le 11 février 2027. Au mieux dans le déficit en cours (jusqu’au 31 janvier 2027), au rythme le plus rapide ; sinon plutôt après Marathon de Paris.',
        ])
        yield* play
          .expect(Locator.className('folds'))
          .toHaveText(
            /En déficit, la bande part de ta moyenne au début de la phase et descend de 0,25 à 0,5 kg par semaine, le rythme convenu\.Entre 0,25 et 0,5 kg perdus par semaine, continue ainsi\./u
          )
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

  test.effect('shows the plan with the phase after, and nothing of what to eat today', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      yield* play
        .expect(Locator.text(unbroken('Déficit jusqu’au 31 janvier 2027, encore 53 jours.')))
        .toExist()
      yield* play
        .expect(Locator.inside(Locator.className('weight-plan'), Locator.tag('b')))
        .toHaveText('Marathon de Paris')
      // Today's meals, ideas and supplements are /repas'
      yield* play.expect(Locator.text('Idées pour aujourd’hui')).toBeAbsent()
      yield* play.expect(Locator.text('À prendre aujourd’hui')).toBeAbsent()
    })
  )

  test.effect('in a gain, says its pace and its bounds on the paper, toward its own target', () =>
    Effect.gen(function* () {
      const view = viewIn('2027-01-24', weighed('2027-01-24', 69.4, 0.2))
      const play = yield* pageOf(Effect.succeed(view)).play
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Tu prends 200 g par semaine, c’est ce que tu visais.')
      yield* play
        .expect(Locator.className('weight-figure-words'))
        .toHaveText('moyenne sur 7 jours, encore 0,7 kg jusqu’à 70 kg')
      // The paper says how it goes: the hero does not say it twice
      yield* play
        .expect(Locator.inside(Locator.className('weight-hero'), Locator.className('status')))
        .toBeAbsent()
      assert.deepStrictEqual(drawn(play, Locator.className('weight-plan')), [
        '‹scale› Prise de poids',
        'Dans le rythme',
        'Tendance +0,2 kg / sem.',
        'Intervalle du plan · +0,15 à +0,25 kg par semaine',
        'Jusqu’au 30 avril, encore 97 jours.',
        'Ensuite, maintien du 1er mai au 30 juin.',
        'Vers 70 kg. Convenu le 20 décembre 2026 avec le coach.',
        '‹pencil› Modifier la phase',
      ])
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Modifier la phase' }))
        .toHaveAttribute('href', '/nutrition/phase')
      yield* play.expect(Locator.text('70\u00A0kg, ta cible')).toExist()
      yield* play
        .expect(
          Locator.attr('aria-label', /tendance : \+0,2 kg \/ semaine, statut : Dans le rythme$/u)
        )
        .toExist()
    })
  )

  test.effect('in a gain, folds when its target comes, and how its band climbs', () =>
    Effect.gen(function* () {
      const view = viewIn('2027-01-24', weighed('2027-01-24', 69.4, 0.2))
      const play = yield* pageOf(Effect.succeed(view)).play
      yield* play
        .expect(PEAK)
        .toHaveText(/Encore [0-9,]+ à [0-9,]+ kg ; le plan ne prévoit pas de perte\./u)
      yield* play
        .expect(PEAK)
        .toHaveText(
          /Cible proche du plan : 70 kg \(moyenne actuelle 69,2 kg\)\. Encore 0,8 kg : 3,1 à 5,1 semaines à 0,15–0,25 kg par semaine, entre le 15 février 2027 et le 1er mars 2027\./u
        )
      yield* play
        .expect(Locator.className('folds'))
        .toHaveText(
          /En prise de poids, la bande part de ta moyenne au début de la phase et monte de 0,15 à 0,25 kg par semaine, le rythme convenu\.Entre 0,15 et 0,25 kg pris par semaine, continue ainsi\./u
        )
    })
  )

  test.effect('in a gain not weighed enough yet, says so where its pace will be', () =>
    Effect.gen(function* () {
      const view = viewIn('2026-12-28', weighed('2026-12-28', 68.2, 0.2))
      const play = yield* pageOf(Effect.succeed(view)).play
      yield* play
        .expect(Locator.className('weight-plan'))
        .toHaveText(
          /^Prise de poidsTendance à venirIl manque encore des pesées pour estimer le rythme\.Intervalle du plan/u
        )
      yield* play
        .expect(Locator.className('weight-plan'))
        .toHaveText(/Jusqu’au 30 avril 2027, encore 124 jours\./u)
    })
  )

  test.effect('tells a weight under its target and one over it, in a gain as in a deficit', () =>
    Effect.gen(function* () {
      const cases = [
        ['2027-01-24', 70.4, 0.2, 'moyenne sur 7 jours, 0,3 kg au-dessus de ta cible de 70 kg'],
        ['2026-10-20', 67.7, -0.4, 'moyenne sur 7 jours, 0,1 kg sous ta cible de 68 kg'],
        ['2027-05-20', 69.96, 0, 'moyenne sur 7 jours, pile sur ta cible de 70 kg'],
      ] as const
      for (const [day, kg, perWeek, words] of cases) {
        const view = viewIn(day, weighed(day, kg, perWeek))
        const play = yield* pageOf(Effect.succeed(view)).play
        yield* play.expect(Locator.className('weight-figure-words')).toHaveText(words)
      }
    })
  )

  test.effect('holds the gain’s target in the maintenance after it, the deficits’ before it', () =>
    Effect.gen(function* () {
      const after = yield* pageOf(
        Effect.succeed(viewIn('2027-05-20', weighed('2027-05-20', 69.5, 0)))
      ).play
      yield* after
        .expect(Locator.className('weight-plan'))
        .toHaveText(
          'Le planMaintien jusqu’au 30 juin, encore 42 jours.Ensuite, déficit du 10 juillet au 31 août.Vers 70 kg. Convenu le 20 décembre 2026 avec le coach.'
        )
      yield* after
        .expect(Locator.className('weight-figure-words'))
        .toHaveText('moyenne sur 7 jours, encore 0,5 kg jusqu’à 70 kg')
      yield* after
        .expect(PEAK)
        .toHaveText(
          /70 kg \(moyenne actuelle 69,5 kg\)\. Encore 0,5 kg ; le plan ne prévoit pas de prise\./u
        )

      const before = yield* pageOf(
        Effect.succeed(viewIn('2026-12-19', weighed('2026-12-19', 69.5, 0)))
      ).play
      yield* before
        .expect(Locator.className('weight-plan'))
        .toHaveText(
          /^Le planMaintien jusqu’au 19 décembre, encore 1 jour\.Ensuite, prise de poids du 20 décembre au 30 avril 2027\.Vers 68 kg, à 0,3 à 0,5 kg de moins par semaine en déficit\./u
        )
      yield* before
        .expect(Locator.className('weight-figure-words'))
        .toHaveText('moyenne sur 7 jours, encore 1,5 kg jusqu’à 68 kg')
    })
  )

  test.effect('says on which side a target too far to draw is', () =>
    Effect.gen(function* () {
      const gain = viewIn('2027-01-24', weighed('2027-01-24', 64, 0.2))
      const climbing = yield* pageOf(Effect.succeed(gain)).play
      yield* climbing.expect(Locator.text('Ta cible, 70\u00A0kg, plus haut')).toExist()
      const loss = viewOf({ plan: { ...DEFAULT_PLAN, target_kg: 60 } })
      const falling = yield* pageOf(Effect.succeed(loss)).play
      yield* falling.expect(Locator.text('Ta cible, 60\u00A0kg, plus bas')).toExist()
    })
  )

  test.effect('folds the peak weight and its levers', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(Effect.succeed(viewOf())).play
      yield* play
        .expect(PEAK)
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
          apiOf({
            Nutrition: () => Effect.succeed(viewOf()),
            Measurements: () => measured(LATEST),
          }).pipe(Layer.provideMerge(TestHost.layer()))
        )
      )
      assert.include(result.html, 'Le plan')
      assert.include(result.html, 'Poids de forme · long terme')
      assert.include(result.html, 'Dernière pesée')
      assert.include(result.html, '8 mesures')
    })
  )
})

describe('the last weigh-in', () => {
  const card = Locator.className('weight-last')
  const WEIGHED = { time: '2026-12-09T06:00:00.000Z', day: '2026-12-09', weight_kg: 68.24 }
  const scaled = { ...WEIGHED, body_fat_pct: 18.46, muscle_mass_kg: 55, source: 'WITHINGS' }

  test.effect('gives its own day and its source, then leads to what goes with it', () =>
    Effect.gen(function* () {
      const view = viewOf({
        weighIns: dailyWeighIns([scaled]),
        food: eatenBefore(TODAY, 12, 96),
      })
      const play = yield* pageOf(
        Effect.succeed(view),
        90,
        measured({ day: '2026-12-04', waist: 77, hips: 94 })
      ).play
      assert.deepStrictEqual(drawn(play, card), [
        'Dernière pesée',
        '9 décembre · Withings',
        'Poids 68,2 kg',
        'Masse grasse 18,5 %',
        'Mensurations 2 mesures · 4 décembre‹chevron-right›',
        'Protéines 12 jours de repas notés‹chevron-right›',
      ])
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Mensurations 2 mesures · 4 décembre' }))
        .toHaveAttribute('href', '/nutrition/mensurations')
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Protéines 12 jours de repas notés' }))
        .toHaveAttribute('href', '/nutrition/proteines')
      // Nothing of the gain's form out of one
      yield* play.expect(Locator.text('Modifier la phase')).toBeAbsent()
      // Under the plan
      assert.deepStrictEqual(
        drawn(play, Locator.inside(Locator.className('weight-pane'), Locator.tag('h2'))),
        ['Le plan', 'Dernière pesée']
      )
    })
  )

  test.effect.each([
    {
      of: 'noted by hand, its fat not measured',
      weighIn: { ...scaled, source: 'INDEX_SCALE', body_fat_pct: null },
      sheets: [{ day: '2025-12-28', waist: 77 }],
      food: 1,
      says: 'Dernière pesée9 décembrePoids 68,2 kgMensurations 1 mesure · 28 décembre 2025Protéines 1 jour de repas noté',
    },
    {
      of: 'the only thing noted',
      weighIn: scaled,
      sheets: [],
      food: 0,
      says: 'Dernière pesée9 décembre · WithingsPoids 68,2 kgMasse grasse 18,5 %Mensurations Aucune mesureProtéines Aucun jour de repas noté',
    },
    {
      of: 'none yet',
      weighIn: null,
      sheets: [LATEST],
      food: 0,
      says: 'Dernière peséeAucune pesée.Mensurations 8 mesures · 28 décembreProtéines Aucun jour de repas noté',
    },
  ])('says what there is: $of', ({ weighIn, sheets, food, says }) =>
    Effect.gen(function* () {
      const view = viewOf({
        weighIns: dailyWeighIns(weighIn === null ? [] : [weighIn]),
        food: eatenBefore(TODAY, food, 96),
      })
      const play = yield* pageOf(Effect.succeed(view), 90, measured(...sheets)).play
      yield* play.expect(card).toHaveText(says)
    })
  )

  test.effect('stays over measurements that do not load, which it says in their place', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(
        Effect.succeed(viewOf({ weighIns: dailyWeighIns([scaled]) })),
        90,
        Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' }))
      ).play
      yield* play
        .expect(card)
        .toHaveText(
          'Dernière pesée9 décembre · WithingsPoids 68,2 kgMasse grasse 18,5 %Les mensurations ne se chargent pas.Protéines Aucun jour de repas noté'
        )
      yield* play.expect(HtmlLocator.role('link', { name: /^Mensurations/u })).toBeAbsent()
    })
  )

  test.effect('waits for the measurements alone', () =>
    Effect.gen(function* () {
      const play = yield* pageOf(
        Effect.succeed(viewOf({ weighIns: dailyWeighIns([scaled]) })),
        90,
        Effect.never
      ).play
      yield* play.expect(card).toHaveText(/Masse grasse 18,5 %Mensurations Chargement…Protéines/u)
    })
  )
})
