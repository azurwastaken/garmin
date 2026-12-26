// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer, Array as Arr } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { Feature } from '../../features.ts'
import { unbroken } from '../../format.ts'
import type { SleepSpan, SleepView } from '../../stats.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { insightsOf, mealOf, nightOf, sleepViewOf, trackerOf } from '../sleep/testing.ts'
import { apiOf } from '../testing.ts'

import { SleepPage } from './sleep-page.ts'

// The sleep page on a test host: its states, the night against the usual one, the period it asks,
// and with the sleep part on what goes with a better night, tonight and the meal card (what the
// sentences rest on: analyses-page.test.ts)

// The page's calls over a tracker of today's meals: the periods asked, in order
const sleep = (
  features: ReadonlyArray<Feature>,
  options: {
    readonly meals?: Parameters<typeof trackerOf>[0]
    readonly over?: Partial<SleepView>
    readonly calls?: Parameters<typeof apiOf>[0]
  } = {}
) => {
  const tracker = trackerOf(options.meals ?? [])
  const asked: Array<SleepSpan> = []
  const calls = {
    Settings: () => Effect.succeed({ theme: 'classic' as const, features }),
    // The shell's « Dis-moi », not read here
    Sleep: ({ days }) =>
      Effect.sync(() => {
        asked.push(days)
        return sleepViewOf(days, { meals: tracker.meals(), ...options.over })
      }),
    ...tracker.calls,
    ...options.calls,
  } satisfies Parameters<typeof apiOf>[0]
  return {
    tracker,
    asked,
    calls,
    layer: apiOf(calls).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const period = HtmlLocator.role('navigation', { name: 'Période' })
const periodLink = (name: string) => HtmlLocator.role('link', { name }).pipe(Locator.inside(period))
const heading = (name: string | RegExp, level = 2) => HtmlLocator.role('heading', { name, level })
// A chart by the start of its label: its title, before the chart's own reading hint; folded ones
// among the hidden (the test host opens no <details>)
const chart = (name: RegExp) => HtmlLocator.role('img', { name, hidden: true })
const schedule = HtmlLocator.role('list', {
  name: 'Heures de coucher et de lever : flèches gauche et droite pour les lire',
})
const scheduleReadout = Locator.className('hud-readout')
const todayMeals = HtmlLocator.role('list', { name: 'Repas d’aujourd’hui' })

const CORE = ['Cette nuit', 'Tes 30 dernières nuits', 'Ton corps cette nuit']
const PART = ['Ce qui joue sur ton sommeil', 'Ce soir', 'Repas et lumière']

describe('SleepPage', () => {
  test.effect('shows its shape until the nights arrive, the period switch first', () => {
    const { layer } = sleep([], { calls: { Sleep: () => Effect.never } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      assert.strictEqual(play.root.head().title, 'Sommeil')
      yield* play.expect(Locator.text('Chargement…')).toExist()
      yield* play.expect(heading('Sommeil', 1)).toExist()
      yield* play.expect(periodLink('30 nuits')).toHaveAttribute('aria-current', 'page')
    }).pipe(over(layer))
  })

  test.effect('says so when the nights do not load', () => {
    const { layer } = sleep([], {
      calls: { Sleep: () => Effect.fail(new Refused({ status: 500, message: 'boom' })) },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Le sommeil ne se charge pas.')
    }).pipe(over(layer))
  })

  test.effect('says what will come before any night, and the one thing to do', () => {
    const { layer } = sleep([], { over: { last: null, nights: [] } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      yield* play
        .expect(Locator.className('empty'))
        .toHaveText(/^Tes nuits viendront ici dès que ta montre les aura envoyées\./u)
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Connecter Garmin' }))
        .toHaveAttribute('href', '/garmin')
      yield* play.expect(HtmlLocator.role('list', { name: 'Les phases de la nuit' })).toBeAbsent()
      yield* play.expect(period).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says the night against the usual one while the sleep part is off', () => {
    const { layer, asked } = sleep([], { meals: [mealOf('12:40', 'lunch')] })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      assert.deepStrictEqual(asked, [30])
      for (const name of CORE) {
        yield* play.expect(heading(name)).toExist()
      }
      for (const name of PART) {
        yield* play.expect(heading(name)).toBeAbsent()
      }
      yield* play.expect(todayMeals).toBeAbsent()
      yield* play.expect(HtmlLocator.role('button', { name: 'J’ai dîné' })).toBeAbsent()

      // The lead, the night, its shape and its stages
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Tu as dormi 7 h 15, comme d’habitude. Ta HRV est dans ta plage habituelle.')
      yield* play.expect(Locator.className('hero')).toHaveText(/^7 h 15/u)
      yield* play.expect(Locator.text('D’habitude 7 h 15, de 23:10 à 06:40.')).toExist()
      yield* play
        .expect(chart(/^Endormi à 23:10, levé à 06:40, d’habitude de 23:10 à 06:40/u))
        .toExist()
      yield* play
        .expect(HtmlLocator.role('list', { name: 'Les phases de la nuit' }))
        .toHaveText('Profond1 h 30Paradoxal1 h 45Léger4 h 00Éveillé0 h 15')
      // The body that night
      yield* play.expect(Locator.text('dans ta plage 52 à 68')).toExist()
      yield* play.expect(Locator.text('47 bpm')).toExist()

      // The period, its schedule and its trends; the rest folded
      yield* play
        .expect(
          Locator.text(
            unbroken('7 h 15 par nuit en moyenne, 15 min de plus que les 30 nuits d’avant.')
          )
        )
        .toExist()
      yield* play
        .expect(
          Locator.text(
            unbroken(
              'Tu t’endors vers 23:10 et tu te lèves vers 06:40. Ton coucher est régulier, à 25 min près.'
            )
          )
        )
        .toExist()
      yield* play.expect(schedule).toHaveText(/Nuit du mar\. 10 mars : couché 23:10, levé 06:40$/u)
      yield* play.expect(Locator.text('Les phases, nuit par nuit')).toExist()
      yield* play
        .expect(Locator.text('En moyenne, 21 % de profond et 24 % de paradoxal, sur 3 nuits.'))
        .toExist()
      for (const name of [
        /^Phases par nuit/u,
        /^Durée :/u,
        /^HRV :/u,
        /^Score :/u,
        /^Cœur au repos :/u,
        /^Body Battery au réveil :/u,
      ]) {
        yield* play.expect(chart(name)).toExist()
      }
      // The period's mean score against the one before, with its trend
      yield* play
        .expect(Locator.text(unbroken('Score moyen 78 sur 100, autant que la période d’avant.')))
        .toExist()
      yield* play.expect(Locator.text('Comment c’est calculé')).toExist()
    }).pipe(over(layer))
  })

  test.effect('reads one night of the schedule by keyboard, every night in its table', () => {
    const { layer } = sleep([], {
      over: { previous: { ...sleepViewOf(30).previous, sleep_score: 74.6 } },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      yield* play.expect(scheduleReadout).toHaveText('Survole les nuitsSuis les nuits du doigt')
      // From the last night measured, then the one before
      yield* play.focus(schedule)
      yield* play.press('ArrowLeft')
      yield* play
        .expect(scheduleReadout)
        .toHaveText('Nuit du mar. 10 mars : couché 23:10, levé 06:40')
      yield* play.press('ArrowLeft')
      yield* play.expect(scheduleReadout).toHaveText(/^Nuit du lun\. 9 mars : couché/u)
      yield* play.press('Home')
      yield* play.expect(scheduleReadout).toHaveText(/^Nuit du sam\. 7 mars : couché/u)
      yield* play.blur(schedule)
      yield* play.expect(scheduleReadout).toHaveText('Survole les nuitsSuis les nuits du doigt')
      yield* play
        .expect(
          HtmlLocator.role('row', { name: /^Nuit du mar\. 10 mars/u, hidden: true }).pipe(
            Locator.inside(Locator.className('schedule'))
          )
        )
        .toHaveText('Nuit du mar. 10 mars23:1006:40')
      yield* play
        .expect(
          Locator.text(unbroken('Score moyen 78 sur 100, 3 points de plus que la période d’avant.'))
        )
        .toExist()
    }).pipe(over(layer))
  })

  test.effect('says when the last night measured is not this one', () => {
    const { layer } = sleep([], { over: { last: nightOf('2026-03-09') } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('La dernière nuit mesurée, hier, a duré 7 h 15.')
      yield* play.expect(heading('Nuit du dimanche au lundi 9 mars')).toExist()
    }).pipe(over(layer))
  })

  test.effect('marks the period asked and links to the others', () => {
    const { layer, asked } = sleep([])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, {
        route: AppRoute.Sleep({ search: { days: 'all' } }),
      })
      assert.deepStrictEqual(asked, ['all'])
      yield* play.expect(periodLink('Tout')).toHaveAttributes({
        href: '/sleep?days=all',
        class: 'on',
        'aria-current': 'page',
      })
      yield* play.expect(periodLink('30 nuits')).toHaveAttributes({
        href: '/sleep',
        class: false,
        'aria-current': false,
      })
      yield* play.expect(periodLink('90 nuits')).toHaveAttribute('href', '/sleep?days=90')
      yield* play.expect(periodLink('1 an')).toHaveAttribute('href', '/sleep?days=365')
      // The whole history: nothing before it, and past 120 nights a column per week
      yield* play.expect(heading('Toutes tes nuits')).toExist()
      yield* play
        .expect(Locator.text(unbroken('7 h 15 par nuit en moyenne, sur 3 nuits.')))
        .toExist()
      yield* play.expect(Locator.text('Les phases, semaine par semaine')).toExist()
      yield* play.expect(chart(/^Phases par semaine, moyenne par nuit/u)).toExist()
    }).pipe(over(layer))
  })

  test.effect('reads the nights again when a period link is followed', () => {
    const { calls, asked } = sleep([])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(heading('Tes 30 dernières nuits')).toExist()
      const href = AppRoute.Sleep.href({ search: { days: 90 } })
      yield* play.expect(periodLink('90 nuits')).toHaveAttribute('href', href)
      const router = yield* Router.Router
      yield* router.navigate(href)
      yield* play.expect(heading('Tes 90 dernières nuits')).toExist()
      yield* play.expect(periodLink('90 nuits')).toHaveAttribute('aria-current', 'page')
      assert.deepStrictEqual(asked, [30, 90])
    }).pipe(
      over(
        Layer.mergeAll(Router.memory({ routes: AppRoute, url: '/sleep' }), apiOf(calls)).pipe(
          Layer.provideMerge(TestHost.layer())
        )
      )
    )
  })

  test.effect('adds what helps, tonight and the meal card while the sleep part is on', () => {
    const { layer } = sleep(['sleep'], { meals: [mealOf('12:40', 'lunch')] })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      const headings = play.root.all(HtmlLocator.role('heading', { level: 2 }))
      assert.deepStrictEqual(
        Arr.map(headings, (node) => Locator.textOf(node)),
        ['Cette nuit', 'Tes 30 dernières nuits', PART[0], 'Ton corps cette nuit', PART[1], PART[2]]
      )

      // What helps: the net links as sentences, their numbers folded, the rest on /analyses
      yield* play
        .expect(
          Locator.text(
            unbroken(
              'Après 7 h à 7 h 30 de sommeil, ton score de sommeil est de 84 en moyenne, 8 points de plus qu’après 6 h 30 à 7 h de sommeil.'
            )
          )
        )
        .toExist()
      yield* play.expect(Locator.text('Lien net')).toExist()
      yield* play
        .expect(HtmlLocator.role('list', { name: 'Les chiffres : Durée de la nuit', hidden: true }))
        .toHaveText(/7 h–7 h 30, le plateauNuits 8, Score 84 ± 2,5/u)
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Toutes les associations' }))
        .toHaveAttribute('href', '/analyses')

      // Tonight, and why that hour
      yield* play.expect(Locator.className('tonight-figure')).toHaveText('22:30endormi→06:45levé')
      yield* play.expect(Locator.text('sur 6 nuits')).toExist()
      yield* play
        .expect(Locator.text('Endormi à 23:00 pour un lever à 06:45.', { exact: false }))
        .toExist()
      yield* play
        .expect(Locator.text(unbroken('Ce soir, 30 min plus tôt : la dette de la semaine.')))
        .toExist()
      yield* play
        .expect(
          Locator.text(
            unbroken(
              'Lu sur les 23 nuits mesurées depuis le 11 décembre, 90 jours au moins quelle que soit la période. Des associations, pas des causes.'
            )
          )
        )
        .toExist()

      // The meal card, with today's meals
      yield* play.expect(Locator.text('Dîner conseillé avant')).toExist()
      yield* play.expect(todayMeals).toHaveText(/12:40Déjeuner/u)
    }).pipe(over(layer))
  })

  test.effect('says why there is no plan yet, once tonight and once in the card', () => {
    const { layer } = sleep(['sleep'], {
      over: {
        days: 90,
        insights: insightsOf({
          plan: {
            kind: 'too-few',
            missing: ['anchor'],
            mornings: 1,
            reason: 'Trop peu de matins.',
          },
        }),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      yield* play.expect(Locator.text('Trop peu de matins.')).toHaveCount(2)
      yield* play.expect(Locator.text('Pourquoi cette heure')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect("logs a dinner from the card: today's list reads it back", () => {
    const { layer, tracker, asked } = sleep(['sleep'])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SleepPage, { route: AppRoute.Sleep() })
      yield* play.expect(Locator.text('Aucun repas noté aujourd’hui.')).toExist()
      yield* play.click(HtmlLocator.role('button', { name: 'J’ai dîné' }))
      assert.deepStrictEqual(tracker.logged, [{ kind: 'dinner' }])
      // The meals tag made the page's nights stale
      assert.deepStrictEqual(asked, [30, 30])
      yield* play.expect(todayMeals).toHaveText(/20:30Dîner/u)
      yield* play
        .expect(Locator.className('meal-last'))
        .toHaveText(/Noté : Dîner du 10 mars 2026 à 20:30/u)

      yield* play.click(HtmlLocator.role('button', { name: 'Supprimer : Dîner de 20:30' }))
      assert.deepStrictEqual(tracker.deleted, ['2026-03-10T19:30:00.000Z'])
      yield* play.expect(todayMeals).toBeAbsent()
      yield* play.expect(Locator.className('meal-last')).toBeAbsent()
      yield* play.expect(Locator.text('Aucun repas noté aujourd’hui.')).toExist()
    }).pipe(over(layer))
  })

  test.effect('hydrates what the server rendered, the sleep part included', () => {
    const { layer } = sleep(['sleep'], { meals: [mealOf('12:40', 'lunch')] })
    return Effect.gen(function* () {
      const result = yield* ssr(SleepPage, { route: AppRoute.Sleep() })
      assert.include(result.html, 'Cette nuit')
      assert.include(result.html, 'Ce soir')
      assert.include(result.html, 'Repas et lumière')
      assert.include(result.adopted, '/SleepPage/MealCard[]')
    }).pipe(over(layer))
  })
})
