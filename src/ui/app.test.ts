// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, pipe } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import type { HtmlHead } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../test/over.ts'
import { Refused } from '../api/rpcs.ts'
import { parisInstant } from '../days.ts'
import type { SettingsJson } from '../features.ts'

import { App } from './app.ts'
import { AppRoute } from './routes.ts'
import { apiOf } from './testing.ts'

// The whole app on a test host: the shell around a page (the five places, a place's pages, the
// Réglages menu), the settings that shape it. A page's own data is not answered here: it says it failed.

const refused = () => Effect.fail(new Refused({ status: 500, message: 'Not in this test.' }))

const appAt = (url: string, initial: SettingsJson, calls: Parameters<typeof apiOf>[0] = {}) => {
  let settings = initial
  return Layer.mergeAll(
    Router.memory({ routes: AppRoute, url }),
    apiOf({
      Settings: () => Effect.sync(() => settings),
      SaveSettings: (next) => Effect.sync(() => (settings = next)),
      Runs: refused,
      Projections: refused,
      Sleep: refused,
      FoodDay: refused,
      Blood: refused,
      Activity: refused,
      Goals: refused,
      Memory: refused,
      SayBox: refused,
      ...calls,
    })
  ).pipe(Layer.provideMerge(TestHost.layer()))
}

const nav = HtmlLocator.role('navigation', { name: 'Navigation' })
// A place of the navigation: its own link, not those of its pages
const placeIn = (place: string) =>
  Locator.inside(
    Locator.and(Locator.className('place'), Locator.attr('data-place', place)),
    Locator.className('place-link')
  )
const button = Locator.inside(nav, HtmlLocator.role('button', { name: 'Réglages' }))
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

const AURORA = [
  ['apple-mobile-web-app-status-bar-style', 'black'],
  ['theme-color', '#0b0b21'],
]

// An hour of a winter's day in Paris, its sun up from 08:42 to 17:00
const clockAt = (clock: string) =>
  TestClock.setTime(Option.getOrThrow(parisInstant('2026-12-27', clock)))
// The light on the page's root, and the colour of a phone's bar with it
const lightOf = (head: HtmlHead.HtmlHead) => [
  head.html.data['data-light'],
  Arr.findFirst(head.meta, ({ name }) => name === 'theme-color').pipe(
    Option.map(({ content }) => content),
    Option.getOrUndefined
  ),
]
const REFUGE: SettingsJson = { theme: 'refuge', features: ['memory'] }

describe('App', () => {
  test.effect('shows the core’s places only until a part is turned on', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      assert.strictEqual(play.root.head().title, 'Réglages · Health')
      yield* play.expect(Locator.className('place-link')).toHaveCount(4)
      yield* play.expect(HtmlLocator.role('switch')).toHaveCount(11)
      yield* play.expect(placeIn('day')).toHaveAttribute('href', '/')
      yield* play.expect(placeIn('meals')).toBeAbsent()
      // What lies ahead keeps the core's projections; the races open it on theirs
      yield* play.expect(placeIn('ahead')).toHaveAttribute('href', '/projections')
      yield* play.click(HtmlLocator.role('switch', { name: /^Courses/u }))
      yield* play.expect(placeIn('ahead')).toHaveAttribute('href', '/races')
      // The goals lead it once on
      yield* play.click(HtmlLocator.role('switch', { name: /^Objectifs/u }))
      yield* play.expect(placeIn('ahead')).toHaveAttribute('href', '/objectifs')
      // Café alone opens the meals on its page, the food diary leads them
      yield* play.click(HtmlLocator.role('switch', { name: /^Café/u }))
      yield* play.expect(placeIn('meals')).toHaveAttribute('href', '/cafe')
      yield* play.click(HtmlLocator.role('switch', { name: /^Nutrition/u }))
      yield* play.expect(placeIn('meals')).toHaveAttribute('href', '/repas')
    }).pipe(over(appAt('/settings', { theme: 'classic', features: [] })))
  )

  test.effect('keeps the settings in the Réglages menu, lit on one of them', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play
        .expect(button)
        .toHaveAttributes({ popovertarget: 'settings', 'data-status': 'active' })
      yield* play
        .expect(menu)
        .toHaveText('Apparence et fonctionsTes comptesAccès pour ClaudeMot de passeDéconnexion')
      yield* play.expect(menu).toHaveAttributes({ popover: 'auto', 'aria-label': 'Réglages' })
      yield* play
        .expect(Locator.inside(menu, Locator.attr('aria-current')))
        .toHaveAttribute('href', '/settings')
      // No place is the page's
      yield* play.expect(Locator.inside(nav, Locator.attr('aria-current'))).toBeAbsent()
    }).pipe(over(appAt('/settings', { theme: 'classic', features: [] })))
  )

  test.effect('opens « Dis-moi » from its button or its key, on every page', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play
        .expect(HtmlLocator.role('button', { name: 'Dis-moi' }))
        .toHaveAttributes({ popovertarget: 'say', 'aria-keyshortcuts': '/ Control+K' })
      const box = Locator.attr('id', 'say')
      yield* play.expect(box).toHaveAttribute('popover', 'auto')
      yield* play.press('/')
      yield* play.expect(HtmlLocator.role('dialog', { name: 'Dis-moi' })).toExist()
    }).pipe(over(appAt('/settings', { theme: 'classic', features: ['memory'] })))
  )

  test.effect('keeps what « Dis-moi » holds from page to page, Back included', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      const field = HtmlLocator.role('textbox', { name: 'Dis-moi' })
      const drafts = HtmlLocator.role('list', { name: 'À garder' })
      yield* play.press('/')
      yield* play.type(field, 'acheter du pain')
      yield* play.click(HtmlLocator.role('button', { name: 'Envoyer' }))
      yield* play.expect(drafts).toHaveText(/acheter du pain/u)
      yield* router.navigate('/projections')
      yield* play.expect(placeIn('ahead')).toHaveAttribute('aria-current', 'page')
      yield* play.press('/')
      yield* play.expect(drafts).toHaveText(/acheter du pain/u)
      // What Back restores is the page's: the drafts dropped since do not come back
      yield* play.click(HtmlLocator.role('button', { name: 'Dire autre chose' }))
      yield* play.type(field, 'un café')
      yield* router.back
      yield* play.expect(field).toHaveValue('un café')
    }).pipe(
      over(
        appAt(
          '/settings',
          { theme: 'classic', features: ['memory'] },
          {
            SayBox: () => Effect.succeed({ assistant: true, features: ['memory'] }),
            Say: () =>
              Effect.succeed({
                drafts: [{ kind: 'thing', text: 'acheter du pain' }],
                answer: null,
                dropped: [],
                at: 0,
              }),
          }
        )
      )
    )
  )

  test.effect('switches between a place’s pages over each, the place lit on all of them', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const pages = HtmlLocator.role('navigation', { name: 'Sport' })
      yield* play.expect(pages).toHaveText('SemaineSéancesTendancesRenfo')
      yield* play
        .expect(Locator.inside(pages, HtmlLocator.role('link', { name: 'Tendances' })))
        .toHaveAttributes({ href: '/runs', 'aria-current': 'page' })
      // The place opens on its first page, lit while one of its others is shown
      yield* play
        .expect(placeIn('sport'))
        .toHaveAttributes({ href: '/semaine', 'aria-current': 'true' })
      yield* play.expect(button).toHaveAttribute('data-status', false)
    }).pipe(over(appAt('/runs?span=52', { theme: 'classic', features: ['strength'] })))
  )

  test.effect('leaves the switch out where a place holds one page, and under a place’s pages', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('navigation', { name: 'Santé' })).toBeAbsent()
      yield* play.expect(placeIn('health')).toHaveAttribute('aria-current', 'page')
    }).pipe(over(appAt('/sleep', { theme: 'classic', features: [] })))
  )

  test.effect('lights the place of a page under its pages, with no switch over it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('navigation', { name: 'Sport' })).toBeAbsent()
      yield* play.expect(placeIn('sport')).toHaveAttribute('aria-current', 'true')
    }).pipe(over(appAt('/activities/31', { theme: 'classic', features: [] })))
  )

  test.effect.each([
    {
      url: '/repas?day=2026-12-20',
      on: 'nutrition',
      title: 'Repas',
      place: 'Repas',
      pages: 'RepasPoids',
    },
    {
      url: '/bilans',
      on: 'blood',
      title: 'Bilans',
      place: 'Santé',
      pages: 'SommeilBilans',
    },
    { url: '/memoire', on: 'memory', title: 'Mémoire', place: 'Jour', pages: 'Aujourd’huiMémoire' },
    {
      url: '/objectifs',
      on: 'goals',
      title: 'Objectifs',
      place: 'Cap',
      pages: 'ObjectifsProjections',
    },
  ] as const)('shows $url in its place while its part is on', ({ url, on, title, place, pages }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('heading', { name: title })).toExist()
      yield* play.expect(HtmlLocator.role('navigation', { name: place })).toHaveText(pages)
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
    { name: /^Pastel/u, sheet: '/themes/pastel.css' },
    { name: /^Piste/u, sheet: '/themes/track.css' },
    { name: /^Aurore/u, sheet: '/themes/aurora.css' },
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
    { theme: 'pastel', bars: LIGHT },
    { theme: 'track', bars: LIGHT },
    { theme: 'aurora', bars: AURORA },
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

  test.effect.each(
    Arr.flatMap(
      [
        { clock: '06:00', light: ['night', '#091629'] },
        { clock: '08:30', light: ['golden', '#0c251e'] },
        { clock: '13:00', light: ['day', '#092723'] },
        { clock: '17:00', light: ['golden', '#0c251e'] },
        { clock: '22:00', light: ['night', '#091629'] },
      ],
      (hour) =>
        Arr.map(
          ['/settings', '/runs', '/sleep?day=2026-06-21', '/login', '/nulle-part'],
          (url) => ({
            ...hour,
            url,
          })
        )
    )
  )('serves $url at $clock in the light of the hour', ({ clock, light, url }) =>
    Effect.gen(function* () {
      yield* clockAt(clock)
      const result = yield* ssr(App, Router.props(AppRoute))
      assert.deepStrictEqual(lightOf(result.head), light)
    }).pipe(over(appAt(url, REFUGE)))
  )

  test.effect('takes the light of the hour while one types, the words as they were', () =>
    Effect.gen(function* () {
      yield* clockAt('17:44')
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const field = HtmlLocator.role('textbox', { name: 'Dis-moi' })
      yield* play.press('/')
      yield* play.type(field, 'acheter du')
      assert.deepStrictEqual(lightOf(play.root.head()), ['golden', '#0c251e'])
      yield* TestClock.adjust('1 minute')
      yield* play.expect(field).toHaveValue('acheter du')
      assert.deepStrictEqual(lightOf(play.root.head()), ['night', '#091629'])
    }).pipe(over(appAt('/settings', REFUGE)))
  )

  test.effect('comes back in front in the light of the hour', () =>
    Effect.gen(function* () {
      yield* clockAt('16:00')
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* TestHost.setVisible(false)
      yield* TestClock.adjust('5 hours')
      assert.deepStrictEqual(lightOf(play.root.head()), ['day', '#092723'])
      yield* TestHost.setVisible(true)
      yield* play.expect(nav).toExist()
      assert.deepStrictEqual(lightOf(play.root.head()), ['night', '#091629'])
    }).pipe(over(appAt('/settings', REFUGE)))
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
