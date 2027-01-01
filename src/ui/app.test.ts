// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Deferred, Effect, Layer, Option, Stream, String as Str, pipe } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import type { HtmlHead } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../test/over.ts'
import { Refused } from '../api/rpcs.ts'
import { dayInput } from '../day/testing.ts'
import { dayViewOf } from '../day/view.ts'
import { parisInstant } from '../days.ts'
import type { SettingsJson } from '../features.ts'
import type { GameView } from '../game/game.ts'
import { DEFAULT_PREFS } from '../proactive/prefs.ts'

import { App } from './app.ts'
import { dashboardOf, WEIGHT } from './day/testing.ts'
import { ENDURANCE, VIEW } from './game/testing.ts'
import { goalsTrackerOf } from './goals/testing.ts'
import { AT, THINGS } from './memory/testing.ts'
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
      Coach: () =>
        Effect.succeed({ prefs: DEFAULT_PREFS, quiet: false, devices: [], failed: null }),
      Runs: refused,
      Progression: refused,
      Seasons: refused,
      SeasonReview: refused,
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
// The page shown, by its title
const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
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
const DAY_VIEW = {
  ...dayViewOf(dayInput({ clock: '14:00' })),
  energy: {
    eaten_kcal: 1200,
    target_kcal: 2600,
    protein_g: 80,
    protein_target_g: 130,
    partial: [],
  },
}

describe('App', () => {
  test.effect('shows the core’s places only until a part is turned on', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      assert.strictEqual(play.root.head().title, 'Réglages · Health')
      yield* play.expect(Locator.className('place-link')).toHaveCount(4)
      yield* play.expect(HtmlLocator.role('switch')).toHaveCount(13)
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
      // No place is the page's; the bar has the settings' own pages (Refuge shows them)
      yield* play
        .expect(Locator.and(Locator.className('place-link'), Locator.attr('aria-current')))
        .toBeAbsent()
      yield* play
        .expect(Locator.inside(nav, Locator.attr('aria-current')))
        .toHaveAttribute('href', '/settings')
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
            SayBox: () => Effect.succeed({ assistant: true, features: ['memory'], about: false }),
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

  test.effect('lights a tab at the click, its page shown in one go once it has its data', () => {
    const answered = Deferred.makeUnsafe<true>()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      yield* router.navigate('/runs')
      yield* play.expect(placeIn('sport')).toHaveAttribute('aria-current', 'true')
      yield* play.expect(placeIn('ahead')).toHaveAttribute('aria-current', false)
      // The page before stays meanwhile, its title with it
      yield* play.expect(title('Projections')).toExist()
      assert.strictEqual(play.root.head().title, 'Projections · Health')
      yield* Deferred.succeed(answered, true)
      yield* play.expect(title('Tendances')).toExist()
      assert.strictEqual(play.root.head().title, 'Tendances · Health')
    }).pipe(
      over(
        appAt(
          '/projections',
          { theme: 'classic', features: [] },
          { Runs: () => Deferred.await(answered).pipe(Effect.andThen(refused)) }
        )
      )
    )
  })

  // Once it has, the browser shows it from its top, reads its title and gives the focus to what asks for it
  test.effect('has settled once the page asked for shows, not before', () => {
    const answered = Deferred.makeUnsafe<true>()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      const settledAt = Stream.runHead(router.settled).pipe(
        Effect.map(Option.map(({ location }) => location.url))
      )
      yield* router.navigate('/runs')
      yield* play.expect(placeIn('sport')).toHaveAttribute('aria-current', 'true')
      assert.deepStrictEqual(yield* settledAt, Option.some('/projections'))
      yield* Deferred.succeed(answered, true)
      yield* play.expect(title('Tendances')).toExist()
      assert.deepStrictEqual(yield* settledAt, Option.some('/runs'))
    }).pipe(
      over(
        appAt(
          '/projections',
          { theme: 'classic', features: [] },
          { Runs: () => Deferred.await(answered).pipe(Effect.andThen(refused)) }
        )
      )
    )
  })

  test.effect('shows a page whose data take their time, waiting for them', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      yield* router.navigate('/runs')
      yield* TestClock.adjust('999 millis')
      yield* play.expect(title('Projections')).toExist()
      yield* TestClock.adjust('1 millis')
      yield* play.expect(title('Tendances')).toExist()
      yield* play.expect(Locator.className('skeleton')).toExist()
    }).pipe(
      over(appAt('/projections', { theme: 'classic', features: [] }, { Runs: () => Effect.never }))
    )
  )

  test.effect('goes to the last of the tabs clicked, whichever answers first', () => {
    const answered = Deferred.makeUnsafe<true>()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      yield* router.navigate('/runs')
      yield* router.navigate('/sleep')
      yield* play.expect(placeIn('health')).toHaveAttribute('aria-current', 'page')
      yield* play.expect(placeIn('sport')).toHaveAttribute('aria-current', false)
      yield* play.expect(title('Projections')).toExist()
      yield* Deferred.succeed(answered, true)
      yield* play.expect(title('Sommeil')).toExist()
      yield* play.expect(title('Tendances')).toBeAbsent()
      // Back on the page shown while another is awaited: it stays, the tab lit again
      yield* router.navigate('/runs')
      yield* router.navigate('/sleep')
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(title('Sommeil')).toExist()
      yield* play.expect(placeIn('health')).toHaveAttribute('aria-current', 'page')
    }).pipe(
      over(
        appAt(
          '/projections',
          { theme: 'classic', features: [] },
          {
            Runs: () => Effect.never,
            Sleep: () => Deferred.await(answered).pipe(Effect.andThen(refused)),
          }
        )
      )
    )
  })

  test.effect.each([
    { url: '/memoire', name: 'Mémoire' },
    { url: '/objectifs/seance', name: 'Respirer' },
  ])('asks for a page once, as the pointer reaches its link: $name', ({ url, name }) => {
    let asked = 0
    const counted = <A, E>(answer: Effect.Effect<A, E>) =>
      Effect.suspend(() => {
        asked += 1
        return answer
      })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      yield* play.expect(title('Réglages')).toExist()
      assert.strictEqual(asked, 0)
      yield* router.intent(url)
      yield* play.expect(title('Réglages')).toExist()
      assert.strictEqual(asked, 1)
      yield* router.navigate(url)
      yield* play.expect(title(name)).toExist()
      assert.strictEqual(asked, 1)
    }).pipe(
      over(
        appAt(
          '/settings',
          { theme: 'classic', features: ['goals', 'memory'] },
          {
            Goals: () => counted(goalsTrackerOf([]).calls.Goals()),
            Memory: () => counted(Effect.succeed({ at: AT, things: THINGS })),
          }
        )
      )
    )
  })

  // Its figures are parts of their own, shown once the day is there: named in prepare.ts, they come
  // with it
  test.effect.each(['refuge', 'classic'] as const)(
    'opens the board from another page whole, all it reads asked for: %s',
    (theme) => {
      const asked: Array<string> = []
      const tell = <A>(call: string, answer: A) =>
        Effect.sync(() => {
          asked.push(call)
          return answer
        })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        yield* router.intent('/')
        yield* play.expect(title('Réglages')).toExist()
        assert.deepStrictEqual(asked, ['Day', 'Dashboard', 'Nutrition'])
        yield* router.navigate('/')
        yield* play.expect(HtmlLocator.role('link', { name: 'Poids' })).toExist()
        assert.strictEqual(asked.length, 3)
        const days = Arr.filter(play.root.frames(), (frame) => Str.includes(frame, 'Énergie'))
        assert.isAbove(days.length, 0)
        for (const day of days) {
          assert.include(day, '12 semaines')
          assert.include(day, 'Poids')
        }
      }).pipe(
        over(
          appAt(
            '/settings',
            { theme, home: 'board', features: ['nutrition'] },
            {
              Day: () => tell('Day', DAY_VIEW),
              Dashboard: () => tell('Dashboard', dashboardOf()),
              Nutrition: () => tell('Nutrition', WEIGHT),
            }
          )
        )
      )
    }
  )

  test.effect('keeps the places and the look when the settings cannot be read again', () => {
    const settings: SettingsJson = { theme: 'paper', features: ['nutrition'] }
    // The server restarting, say
    const cut = new RpcClientError.RpcClientError({
      reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
    })
    let reads = 0
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(placeIn('meals')).toExist()
      const before = reads
      yield* play.click(HtmlLocator.role('switch', { name: /^Café/u }))
      yield* play.expect(placeIn('meals')).toExist()
      assert.isAbove(reads, before)
      assert.deepStrictEqual(sheetsOf(play.root.head()), ['/themes/paper.css'])
    }).pipe(
      over(
        appAt('/settings', settings, {
          Settings: () =>
            Effect.suspend(() => {
              reads += 1
              return reads === 1 ? Effect.succeed(settings) : Effect.fail(cut)
            }),
        })
      )
    )
  })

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

  // A page of the place stands for them, which their own address would not tell
  test.effect.each([
    { url: '/progression/saison', shows: 'Créer une saison', name: 'Progression' },
    { url: '/progression/bilan', shows: 'Bilan introuvable', name: 'Progression' },
    { url: '/objectifs/seance', shows: 'Séance guidée', name: 'Objectifs' },
  ])('lights « $name » over the pages under it: $url', ({ url, shows, name }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(title(shows)).toExist()
      const lit = Locator.and(
        HtmlLocator.role('link', { name }),
        Locator.attr('aria-current', 'true')
      )
      yield* play
        .expect(Locator.inside(HtmlLocator.role('navigation', { name: 'Cap' }), lit))
        .toHaveAttribute('href', `/${Str.toLowerCase(name)}`)
      yield* play
        .expect(Locator.inside(Locator.className('place-pages'), lit))
        .toHaveAttribute('href', `/${Str.toLowerCase(name)}`)
      yield* play.expect(placeIn('ahead')).toHaveAttribute('aria-current', 'true')
      yield* play.expect(Locator.attr('aria-current', 'page')).toBeAbsent()
    }).pipe(over(appAt(url, { theme: 'refuge', features: ['goals', 'game'] })))
  )

  test.effect.each(['/progression/saison', '/progression/bilan'])(
    'does not know %s while their part is off',
    (url) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        yield* play.expect(title('Page introuvable')).toExist()
      }).pipe(over(appAt(url, { theme: 'refuge', features: ['goals'] })))
  )

  test.effect('has no guided session while « Objectifs » is off', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(title('Page introuvable')).toExist()
    }).pipe(over(appAt('/objectifs/seance', { theme: 'refuge', features: ['game'] })))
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
    {
      url: '/progression',
      on: 'game',
      title: 'Progression',
      place: 'Cap',
      pages: 'ProgressionProjections',
    },
  ] as const)('shows $url in its place while its part is on', ({ url, on, title, place, pages }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role('heading', { name: title })).toExist()
      yield* play.expect(HtmlLocator.role('navigation', { name: place })).toHaveText(pages)
      assert.strictEqual(play.root.head().title, `${title} · Health`)
    }).pipe(over(appAt(url, { theme: 'classic', features: [on] })))
  )

  test.effect.each([
    '/repas',
    '/repas/2026-12-20/aliment/2026-12-20T07%3A10%3A00.000Z',
    '/repas/2026-12-20/refaire/lunch',
    '/repas/code',
    '/nutrition/phase',
    '/nutrition/proteines',
    '/nutrition/mensurations',
    '/nutrition/mensurations/noter',
    '/nutrition/mensurations/waist',
    '/bilans',
    '/memoire',
    '/objectifs',
    '/progression',
  ])('answers %s as not found while its part is off', (url) =>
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

  test.effect('comes back to the levels alone once the parts of the other views are off', () => {
    let view: GameView = VIEW
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      const records = HtmlLocator.role('button', { name: 'Records' })
      yield* play.click(records)
      yield* router.navigate('/settings')
      view = { ...VIEW, pillars: [ENDURANCE], records: { goals: [], lifts: [] }, feats: [] }
      yield* play.click(HtmlLocator.role('switch', { name: /^Objectifs/u }))
      yield* router.back
      yield* play.expect(Locator.className('game-domain')).toHaveCount(1)
      yield* play.expect(records).toBeAbsent()
    }).pipe(
      over(
        appAt(
          '/progression',
          { theme: 'classic', features: ['goals', 'game'] },
          { Progression: () => Effect.sync(() => view) }
        )
      )
    )
  })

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
