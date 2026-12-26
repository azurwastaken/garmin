// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { ANALYSIS_PERIODS } from '../../api/periods.ts'
import { Refused } from '../../api/rpcs.ts'
import type { AnalysesView } from '../../api/views.ts'
import type { Feature } from '../../features.ts'
import { unbroken } from '../../format.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { insightsOf, mealOf, TODAY } from '../sleep/testing.ts'
import { apiOf } from '../testing.ts'

import { AnalysesPage } from './analyses-page.ts'

// The /analyses page on a test host: what goes with a better night, as sentences over the period
// asked, the strongest first and the weak ones folded; the caffeine's only while its part is on

type Period = (typeof ANALYSIS_PERIODS)[number]

const few = { kind: 'few', n: 2 } as const
const score = { kind: 'measured', n: 9, mean: 80, ci95: 2 } as const
const recovery = { score, hrv: few, resting_hr: few, body_battery: few, readiness: few }

const TOO_FEW: AnalysesView['caffeine'] = { kind: 'too-few', high: 3, low: 6, needed: 10 }

const viewOf = (over: Partial<AnalysesView> = {}): AnalysesView => ({
  sleep: insightsOf({
    load: [
      { label: 'aucune', nights: 4, median_s: 26_000, from: null, to: 1, recovery },
      { label: 'moins de 100', nights: 9, median_s: 26_500, from: 1, to: 100, recovery },
    ],
  }),
  caffeine: TOO_FEW,
  ...over,
})

// The page's calls: the periods asked, in order
const analyses = (
  features: ReadonlyArray<Feature>,
  options: { readonly view?: AnalysesView; readonly calls?: Parameters<typeof apiOf>[0] } = {}
) => {
  const asked: Array<Period> = []
  const calls = {
    Settings: () => Effect.succeed({ theme: 'classic' as const, features }),
    // The shell's « Dis-moi », not read here
    Analyses: ({ days }) =>
      Effect.sync(() => {
        asked.push(days)
        return options.view ?? viewOf()
      }),
    ...options.calls,
  } satisfies Parameters<typeof apiOf>[0]
  return { asked, calls, layer: apiOf(calls).pipe(Layer.provideMerge(TestHost.layer())) }
}

const period = HtmlLocator.role('navigation', { name: 'Période' })
const periodLink = (name: string) => HtmlLocator.role('link', { name }).pipe(Locator.inside(period))
const heading = (name: string | RegExp, level = 2) => HtmlLocator.role('heading', { name, level })
// What is folded is found among the hidden (the test host opens no <details>)
const folded = (role: 'list', name: string) => HtmlLocator.role(role, { name, hidden: true })

describe('AnalysesPage', () => {
  test.effect('shows its head until the analysis arrives', () => {
    const { layer } = analyses(['sleep'], { calls: { Analyses: () => Effect.never } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AnalysesPage, { route: AppRoute.Analyses() })
      assert.strictEqual(play.root.head().title, 'Analyses')
      yield* play.expect(heading('Analyses', 1)).toExist()
      yield* play.expect(Locator.text('Chargement…')).toExist()
      yield* play.expect(Locator.text('Une association n’est pas une cause.')).toExist()
      yield* play.expect(periodLink('90 jours')).toHaveAttribute('aria-current', 'page')
    }).pipe(over(layer))
  })

  test.effect('says so when the analysis does not load', () => {
    const { layer } = analyses(['sleep'], {
      calls: { Analyses: () => Effect.fail(new Refused({ status: 500, message: 'boom' })) },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AnalysesPage, { route: AppRoute.Analyses() })
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Les analyses ne se chargent pas.')
    }).pipe(over(layer))
  })

  test.effect('says what will come before any night, and the one thing to do', () => {
    const { layer } = analyses(['sleep'], { view: viewOf({ sleep: insightsOf({ nights: 0 }) }) })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AnalysesPage, { route: AppRoute.Analyses() })
      yield* play
        .expect(Locator.className('empty'))
        .toHaveText(/^Ce qui va avec tes meilleures nuits viendra ici\./u)
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Connecter Garmin' }))
        .toHaveAttribute('href', '/garmin')
      yield* play.expect(heading('Régularité')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says the strongest link first, folds the weak ones, without the café', () => {
    const { layer, asked } = analyses(['sleep'])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AnalysesPage, { route: AppRoute.Analyses() })
      assert.deepStrictEqual(asked, [90])
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(
          'Sur tes 23 dernières nuits, le lien le plus net est avec la durée de tes nuits.'
        )

      // The strongest, drawn, its numbers on demand
      const strongest = Locator.className('assoc-first')
      yield* play.expect(heading('Durée de la nuit', 3).pipe(Locator.inside(strongest))).toExist()
      yield* play.expect(Locator.text('Lien net').pipe(Locator.inside(strongest))).toExist()
      // The drawings' key, once a page
      yield* play.expect(Locator.className('assoc-key')).toHaveCount(1)
      yield* play
        .expect(Locator.className('assoc-key'))
        .toHaveText(
          /^le score moyen de ces nuits\s*là où cette moyenne se tient, 95 fois sur 100$/u
        )
      yield* play
        .expect(Locator.className('assoc-sentence').pipe(Locator.inside(strongest)))
        .toHaveText(
          'Après 7 h à 7 h 30 de sommeil, ton score de sommeil est de 84 en moyenne, 8 points de plus qu’après 6 h 30 à 7 h de sommeil.'
        )
      yield* play
        .expect(Locator.className('assoc-dots').pipe(Locator.inside(strongest)))
        .toHaveText('6 h 30–7 h767 h–7 h 3084')
      yield* play
        .expect(folded('list', 'Les chiffres : Durée de la nuit'))
        .toHaveText(/^6 h 30–7 hNuits 6, Score 76 ± 4, HRV –/u)

      // The load of the day before gives the same score: a weak link, folded
      yield* play.expect(heading('Les autres liens')).toBeAbsent()
      yield* play.expect(Locator.text('Un lien faible')).toExist()
      yield* play
        .expect(
          Locator.text(
            'Sans entraînement la veille ou après une charge de moins de 100 la veille, ton score de sommeil est le même, 80 en moyenne.'
          )
        )
        .toExist()

      // What waits for more nights
      yield* play
        .expect(HtmlLocator.role('list', { name: 'En attente de nuits' }))
        .toHaveText(
          /^Heure d’endormissementIl faut 5 nuits au moins dans deux tranches\. Une seule les a\.Heure du dînerAucun dîner noté/u
        )
      yield* play.expect(heading('Caféine du soir', 3)).toBeAbsent()
      yield* play.expect(Locator.text('Caféine du soir')).toBeAbsent()

      // Beside: regularity, each evening folded, and the tagged nights
      yield* play
        .expect(
          Locator.text(
            unbroken(
              'Il faut 5 nuits pour dire si tes horaires sont réguliers, tu en as 3. Le vendredi et le samedi, ta nuit se décale de 48 min plus tard.'
            )
          )
        )
        .toExist()
      yield* play
        .expect(folded('list', 'Nuits par soir de la semaine'))
        .toHaveText('Le lundi3 nuits, score –23:05Le vendredi6 nuits, score 78 ± 500:00')
      yield* play.expect(Locator.text('Aucune note de compléments', { exact: false })).toExist()
      yield* play.expect(Locator.text('Fenêtre conseillée')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('compares the nights by the caffeine left while that part is on', () => {
    const { layer } = analyses(['sleep', 'caffeine'], {
      view: viewOf({
        caffeine: {
          kind: 'compared',
          high: 12,
          low: 15,
          metrics: [
            {
              kind: 'compared',
              key: 'sleep_score',
              high: { n: 12, mean: 71.4 },
              low: { n: 15, mean: 78 },
              diff: -6.6,
            },
            { kind: 'too-few', key: 'hrv', high_n: 4, low_n: 15 },
          ],
        },
      }),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AnalysesPage, { route: AppRoute.Analyses() })
      yield* play.expect(heading('Les autres liens')).toExist()
      yield* play.expect(heading('Caféine du soir', 3)).toExist()
      yield* play
        .expect(
          Locator.text(
            unbroken(
              'Avec 50 mg ou moins au coucher, ton score de sommeil est de 78 en moyenne, 7 points de plus qu’avec plus de 50 mg de caféine au coucher.'
            )
          )
        )
        .toExist()
      yield* play
        .expect(folded('list', 'Les chiffres : Caféine du soir'))
        .toHaveText(
          'ScorePlus de 50 mg (12 nuits) 71,4, 50 mg ou moins (15 nuits) 78, Écart −6,6HRVNuits 4 et 15 sur 10, trop peu'
        )
      yield* play
        .expect(
          Locator.text('Le temps pour s’endormir n’est pas dans les données de Garmin', {
            exact: false,
          })
        )
        .toExist()
    }).pipe(over(layer))
  })

  test.effect('waits for the caffeine’s nights, and says how many there are', () => {
    const { layer } = analyses(['sleep', 'caffeine'])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AnalysesPage, { route: AppRoute.Analyses() })
      yield* play
        .expect(HtmlLocator.role('list', { name: 'En attente de nuits' }))
        .toHaveText(
          /Caféine du soirIl faut 10 nuits de chaque côté\. Tu en as 3 avec plus de 50 mg au coucher et 6 avec 50 mg ou moins\./u
        )
    }).pipe(over(layer))
  })

  test.effect(
    'reads the dinners, the tagged nights and the supplements once there are some',
    () => {
      const side = { nights: 9, score, hrv: few, resting_hr: few }
      const { layer } = analyses(['sleep'], {
        view: viewOf({
          sleep: insightsOf({
            dinner: {
              gap: [
                {
                  label: 'moins de 2 h',
                  nights: 9,
                  median_s: 26_000,
                  from_s: null,
                  to_s: 7200,
                  recovery,
                },
              ],
              nights: [
                {
                  night: TODAY,
                  dinner: mealOf('20:00', 'dinner', '2026-03-09').time,
                  gap_s: 6000,
                  fast_s: null,
                  sleep_score: 82,
                  hrv: 61,
                  resting_hr: 47,
                },
              ],
            },
            tags: {
              nights: [
                {
                  source: 'journal',
                  time: '2026-03-08T19:00:00.000Z',
                  text: 'deux bières',
                  tags: ['alcohol'],
                  day: '2026-03-08',
                  night: '2026-03-09',
                  started: [],
                  sleep_score: 71,
                  hrv: 48,
                  resting_hr: 52,
                },
                {
                  source: 'supplements',
                  tags: ['supplements'],
                  day: '2026-03-01',
                  night: '2026-03-02',
                  started: ['magnésium'],
                  sleep_score: null,
                  hrv: null,
                  resting_hr: null,
                },
              ],
              supplements: {
                kind: 'compared',
                first_night: '2026-03-02',
                before: side,
                after: side,
              },
            },
          }),
        }),
      })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(AnalysesPage, { route: AppRoute.Analyses() })
        // One dinner bucket measured: it waits for a second
        yield* play
          .expect(HtmlLocator.role('list', { name: 'En attente de nuits' }))
          .toHaveText(
            /Heure du dînerIl faut 5 nuits au moins dans deux tranches\. Une seule les a\./u
          )
        const tagged = HtmlLocator.role('list', { name: 'Nuits notées : journal et compléments' })
        yield* play
          .expect(tagged)
          .toHaveText(/^Alcool deux bièresNuit du 9 mars 2026score 71, HRV 48, cœur 52/u)
        yield* play
          .expect(tagged)
          .toHaveText(/Compléments début de magnésiumNuit du 2 mars 2026score –, HRV –, cœur –$/u)
        // The same score before and since: a weak link, folded, its numbers on demand
        yield* play.expect(Locator.text('Un lien faible')).toExist()
        yield* play
          .expect(folded('list', 'Les chiffres : Compléments'))
          .toHaveText(
            '28 jours avantNuits 9, Score 80 ± 2, HRV –, Cœur au repos –depuis le 2 marsNuits 9, Score 80 ± 2, HRV –, Cœur au repos –'
          )
      }).pipe(over(layer))
    }
  )

  test.effect('marks the period asked and links to the others', () => {
    const { layer, asked } = analyses(['sleep'])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AnalysesPage, {
        route: AppRoute.Analyses({ search: { days: 'all' } }),
      })
      assert.deepStrictEqual(asked, ['all'])
      yield* play.expect(periodLink('Tout')).toHaveAttributes({
        href: '/analyses?days=all',
        class: 'on',
        'aria-current': 'page',
      })
      yield* play.expect(periodLink('90 jours')).toHaveAttributes({
        href: '/analyses',
        class: false,
        'aria-current': false,
      })
      yield* play.expect(periodLink('1 an')).toHaveAttribute('href', '/analyses?days=365')
    }).pipe(over(layer))
  })

  test.effect('is not found while the sleep part is off', () => {
    const { calls, asked } = analyses([])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('heading', { name: 'Page introuvable' })).toExist()
      assert.deepStrictEqual(asked, [])
    }).pipe(
      over(
        Layer.mergeAll(Router.memory({ routes: AppRoute, url: '/analyses' }), apiOf(calls)).pipe(
          Layer.provideMerge(TestHost.layer())
        )
      )
    )
  })

  test.effect('hydrates what the server rendered', () => {
    const { layer } = analyses(['sleep'])
    return Effect.gen(function* () {
      const result = yield* ssr(AnalysesPage, { route: AppRoute.Analyses() })
      assert.include(result.html, 'le lien le plus net est avec la durée de tes nuits')
      assert.include(result.html, 'Régularité')
    }).pipe(over(layer))
  })
})
