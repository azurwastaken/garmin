// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, pipe } from 'effect'
import { Router } from 'effect/ui'
import type { HtmlHead } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../test/over.ts'
import { Refused } from '../api/rpcs.ts'
import type { SettingsJson } from '../features.ts'

import { App } from './app.ts'
import { AppRoute } from './routes.ts'
import { apiOf } from './testing.ts'

// The whole app on a test host: the shell around a page (the tabs, a tab's pages, the Réglages
// menu), the settings that shape it. A page's own data is not answered here: it says it failed.

const refused = () => Effect.fail(new Refused({ status: 500, message: 'Not in this test.' }))

const appAt = (url: string, initial: SettingsJson) => {
  let settings = initial
  return Layer.mergeAll(
    Router.memory({ routes: AppRoute, url }),
    apiOf({
      Settings: () => Effect.sync(() => settings),
      SaveSettings: (next) => Effect.sync(() => (settings = next)),
      Runs: refused,
      Sleep: refused,
      FoodDay: refused,
      Blood: refused,
      Activity: refused,
      Goals: refused,
      Memory: refused,
    })
  ).pipe(Layer.provideMerge(TestHost.layer()))
}

const nav = HtmlLocator.role('navigation', { name: 'Navigation' })
// The tab bar's tabs, by their label (the header's tabs are the same links)
const tabIn = (name: string | RegExp) => Locator.inside(nav, HtmlLocator.role('link', { name }))
// A closed popover: out of the accessibility tree, found by its id
const menu = Locator.attr('id', 'settings')

// The head's say on a phone's bars: the status bar's style, and the browser's colour if any
const barsOf = (head: HtmlHead.HtmlHead) =>
  pipe(
    head.meta,
    Arr.filter(
      ({ name }) => name === 'apple-mobile-web-app-status-bar-style' || name === 'theme-color'
    ),
    Arr.map(({ name, content }) => [name, content])
  )
// The stylesheets the head links
const sheetsOf = (head: HtmlHead.HtmlHead) =>
  pipe(
    head.links,
    Arr.filter(({ attributes }) => attributes.rel === 'stylesheet'),
    Arr.map(({ attributes }) => attributes.href)
  )
const LIGHT = [['apple-mobile-web-app-status-bar-style', 'default']]
const HOLOGRAM = [
  ['apple-mobile-web-app-status-bar-style', 'black'],
  ['theme-color', '#05080a'],
]

describe('App', () => {
  test.effect('shows the core’s tabs only until a part is turned on', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      assert.strictEqual(play.root.head().title, 'Réglages · Health')
      yield* play.expect(Locator.inside(nav, Locator.tag('a'))).toHaveCount(4)
      yield* play.expect(HtmlLocator.role('checkbox')).toHaveCount(11)
      yield* play.expect(tabIn(/Stats$/u)).toHaveAttribute('href', '/')
      yield* play.expect(tabIn(/Nutrition$/u)).toBeAbsent()
      // Vision keeps the core's projections; the races open it on theirs
      yield* play.expect(tabIn(/Vision$/u)).toHaveAttribute('href', '/projections')
      yield* play.click(HtmlLocator.role('checkbox', { name: /^Courses/u }))
      yield* play.expect(tabIn(/Vision$/u)).toHaveAttribute('href', '/races')
      // The goals lead Vision once on
      yield* play.click(HtmlLocator.role('checkbox', { name: /^Objectifs/u }))
      yield* play.expect(tabIn(/Vision$/u)).toHaveAttribute('href', '/objectifs')
      // Café alone opens the Nutrition tab on its page
      yield* play.click(HtmlLocator.role('checkbox', { name: /^Café/u }))
      yield* play.expect(tabIn(/Nutrition$/u)).toHaveAttribute('href', '/cafe')
      // The food diary leads Nutrition
      yield* play.click(HtmlLocator.role('checkbox', { name: /^Nutrition/u }))
      yield* play.expect(tabIn(/Nutrition$/u)).toHaveAttribute('href', '/repas')
      yield* play.click(HtmlLocator.role('checkbox', { name: /^Aujourd’hui/u }))
      yield* play.expect(tabIn(/Aujourd’hui$/u)).toHaveAttribute('href', '/')
    }).pipe(over(appAt('/settings', { theme: 'classic', features: [] })))
  )

  test.effect('keeps the settings in the Réglages menu, lit on one of them', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const button = HtmlLocator.role('button', { name: 'Réglages' })
      yield* play
        .expect(button)
        .toHaveAttributes({ popovertarget: 'settings', 'data-status': 'active' })
      yield* play
        .expect(menu)
        .toHaveText('Apparence et fonctionsConnexion GarminAccès MCPMot de passeDéconnexion')
      yield* play.expect(menu).toHaveAttributes({ popover: 'auto', 'aria-label': 'Réglages' })
      yield* play
        .expect(Locator.inside(menu, Locator.attr('aria-current')))
        .toHaveAttribute('href', '/settings')
      // No tab is the page's
      yield* play.expect(Locator.inside(nav, Locator.attr('aria-current'))).toBeAbsent()
    }).pipe(over(appAt('/settings', { theme: 'classic', features: [] })))
  )

  test.effect('switches between a tab’s pages over each, the tab lit on all of them', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const pages = HtmlLocator.role('navigation', { name: 'Entraînement' })
      yield* play.expect(pages).toHaveText('SemaineSéancesSortiesRenfo')
      yield* play
        .expect(Locator.inside(pages, HtmlLocator.role('link', { name: 'Sorties' })))
        .toHaveAttributes({ href: '/runs', class: 'active', 'aria-current': 'page' })
      // The tab opens on its first page, lit while one of its others is shown
      yield* play
        .expect(tabIn(/Entraînement$/u))
        .toHaveAttributes({ href: '/semaine', class: 'active', 'aria-current': 'true' })
      yield* play
        .expect(HtmlLocator.role('button', { name: 'Réglages' }))
        .toHaveAttribute('data-status', false)
    }).pipe(over(appAt('/runs?span=52', { theme: 'classic', features: ['strength'] })))
  )

  test.effect('leaves the switch out where a tab holds one page, and under a tab’s pages', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('navigation', { name: 'Récup' })).toBeAbsent()
      yield* play.expect(tabIn(/Récup$/u)).toHaveAttribute('aria-current', 'page')
    }).pipe(over(appAt('/sleep', { theme: 'classic', features: [] })))
  )

  test.effect('lights the tab of a page under its pages, with no switch over it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('navigation', { name: 'Entraînement' })).toBeAbsent()
      yield* play.expect(tabIn(/Entraînement$/u)).toHaveAttribute('aria-current', 'true')
    }).pipe(over(appAt('/activities/31', { theme: 'classic', features: [] })))
  )

  test.effect.each([
    {
      url: '/repas?day=2026-12-20',
      on: 'nutrition',
      title: 'Repas',
      tab: 'Nutrition',
      pages: 'RepasPoids',
    },
    { url: '/bilans', on: 'blood', title: 'Prises de sang', tab: 'Récup', pages: 'SommeilBilans' },
    { url: '/memoire', on: 'memory', title: 'Mémoire', tab: 'Stats', pages: 'StatsMémoire' },
    {
      url: '/objectifs',
      on: 'goals',
      title: 'Objectifs',
      tab: 'Vision',
      pages: 'ObjectifsProjections',
    },
  ] as const)('shows $url under its tab while its part is on', ({ url, on, title, tab, pages }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('heading', { name: title })).toExist()
      yield* play.expect(HtmlLocator.role('navigation', { name: tab })).toHaveText(pages)
      assert.strictEqual(play.root.head().title, `${title} · Health`)
    }).pipe(over(appAt(url, { theme: 'classic', features: [on] })))
  )

  test.effect.each(['/repas', '/bilans', '/memoire', '/objectifs'])(
    'answers %s as not found while its part is off',
    (url) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        yield* play.expect(HtmlLocator.role('heading', { name: 'Page introuvable' })).toExist()
      }).pipe(over(appAt(url, { theme: 'classic', features: [] })))
  )

  test.effect.each([
    { name: /^Papier/u, sheet: '/themes/paper.css' },
    { name: /^Hologramme/u, sheet: '/themes/hologram.css' },
  ])('swaps the stylesheet with the theme: $sheet', ({ name, sheet }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.click(HtmlLocator.role('radio', { name }))
      yield* play.expect(HtmlLocator.role('radio', { name })).toBeChecked()
      // The classic sheet gone, not left beside the new one
      assert.deepStrictEqual(sheetsOf(play.root.head()), [sheet])
    }).pipe(over(appAt('/settings', { theme: 'classic', features: [] })))
  )

  test.effect.each([
    { theme: 'classic', bars: LIGHT },
    { theme: 'paper', bars: LIGHT },
    { theme: 'hologram', bars: HOLOGRAM },
  ] as const)('serves the page with its theme’s bars: $theme', ({ theme, bars }) =>
    Effect.gen(function* () {
      const result = yield* ssr(App, Router.props(AppRoute))
      assert.deepStrictEqual(barsOf(result.head), bars)
    }).pipe(over(appAt('/settings', { theme, features: [] })))
  )

  test.effect('changes the bars with the theme, without a reload', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      assert.deepStrictEqual(barsOf(play.root.head()), LIGHT)
      yield* play.click(HtmlLocator.role('radio', { name: /^Hologramme/u }))
      yield* play.expect(HtmlLocator.role('radio', { name: /^Hologramme/u })).toBeChecked()
      assert.deepStrictEqual(barsOf(play.root.head()), HOLOGRAM)
      yield* play.click(HtmlLocator.role('radio', { name: /^Papier/u }))
      yield* play.expect(HtmlLocator.role('radio', { name: /^Papier/u })).toBeChecked()
      assert.deepStrictEqual(barsOf(play.root.head()), LIGHT)
    }).pipe(over(appAt('/settings', { theme: 'classic', features: [] })))
  )

  test.effect('answers a page of a part that is off as not found', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('heading', { name: 'Page introuvable' })).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Retour à l’accueil' }))
        .toHaveAttribute('href', '/')
      // The navigation stays around it
      yield* play.expect(nav).toExist()
    }).pipe(over(appAt('/cafe', { theme: 'classic', features: [] })))
  )

  test.effect('hydrates what the server rendered', () =>
    Effect.gen(function* () {
      const result = yield* ssr(App, Router.props(AppRoute))
      assert.include(result.html, 'Réglages')
      assert.include(result.adopted, '/App/SettingsPage[/settings]')
    }).pipe(over(appAt('/settings', { theme: 'paper', features: ['caffeine'] })))
  )
})
