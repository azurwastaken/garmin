// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Schema } from 'effect'
import type { Duration } from 'effect'
import { TestClock } from 'effect/testing'
import { Query, Router, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'
import { vi } from 'vitest'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { Feature } from '../../features.ts'
import { DEFAULT_PREFS } from '../../proactive/prefs.ts'
import { roundedPlace } from '../../weather/place.ts'
import type { Place } from '../../weather/place.ts'
import { App } from '../app.ts'
import { SettingsPage } from '../pages/settings-page.ts'
import { GetDay } from '../queries/get-day.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { SetWeatherPlace, WeatherCard } from './weather-card.ts'

const EXACT = { latitude: 48.8566, longitude: 2.3522 }
const PARIS = roundedPlace(EXACT)

const toggle = HtmlLocator.role('switch', { name: /^Météo sur l’accueil/u })
const status = HtmlLocator.role('status')
const toast = Locator.className('toast')
const card = Locator.className('weather-card')
const REFUSED = 'Position indisponible. Vérifie que la localisation est autorisée, puis réessaie.'
const UNSAVED = 'Les réglages n’ont pas pu être enregistrés.'
const TO_ASK = 'La localisation sera demandée à l’activation.'
const ZONE = 'Zone utilisée · 48,85° N · 2,35° E'
const leave = HtmlLocator.role('button', { name: 'Tourner la page' })
const zone = Locator.text(ZONE)
const title = HtmlLocator.role('heading', { name: 'Météo des sorties' })
const said = Locator.inside(status, Locator.className('error'))
const icon = Locator.inside(status, Locator.className('icon'))

// The card whole, from top to bottom, with what its line says and what is under the switch’s name
const cardOf = (line: string, under: string) =>
  Arr.join(
    [
      'Pour la météo, la qualité de l’air et le pollen, Health envoie à Open-Meteo une position arrondie à 0,05° près, soit quelques kilomètres. La position exacte reste sur cet appareil.',
      'Actualisation toutes les trois heures. Sans données, la ligne disparaît.',
      line,
      'Météo sur l’accueil',
      under,
      'Ouvrir « Aujourd’hui »',
      'Open-Meteo · CC BY 4.0',
      'Air et pollen · Copernicus (CAMS)',
    ],
    ''
  )

type Found = (found: { readonly coords: object }) => void
type Refuse = (reason: object) => void

// The browser, whose answer waits for the test's, and the server, `way` from it: what is cut before it
// gets there never does
const worldOf = ({
  place = null,
  refuses = false,
  features = ['today'],
  way = '0 millis',
}: {
  readonly place?: Place | null
  readonly refuses?: boolean
  readonly features?: ReadonlyArray<Feature>
  readonly way?: Duration.Input
} = {}) => {
  const server = {
    place,
    refuses,
    down: false,
    unread: false,
    // What a read takes
    late: 0,
    sent: [] as Array<Place | null>,
  }
  const refused = Effect.fail(new Refused({ status: 500, message: 'plein' }))
  const asked: Array<{ readonly found: Found; readonly refused: Refuse; readonly how: object }> = []
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (found: Found, refused: Refuse, how: object) =>
        void asked.push({ found, refused, how }),
    },
  })
  const layer = apiOf({
    Settings: () => Effect.succeed({ theme: 'refuge', features }),
    // Under it, in the settings
    Coach: () => Effect.succeed({ prefs: DEFAULT_PREFS, quiet: false, devices: [], failed: null }),
    SaveSettings: (next) => Effect.succeed(next),
    WeatherPlace: () =>
      Effect.andThen(
        Effect.sleep(server.late),
        Effect.suspend(() =>
          server.down || server.unread ? refused : Effect.succeed(server.place)
        )
      ),
    SetWeatherPlace: ({ place: next }) =>
      Effect.sleep(way).pipe(
        Effect.andThen(
          Effect.suspend(() => {
            if (server.refuses || server.down) {
              return refused
            }
            server.sent.push(next)
            server.place = next
            return Effect.void
          })
        ),
        Effect.andThen(Effect.sleep(way))
      ),
  }).pipe(
    Layer.provideMerge(TestHost.layer()),
    // « Off » goes to its end: one on its way as a test fails would keep it from ending, and saying why
    Layer.merge(Layer.effectDiscard(Effect.addFinalizer(() => TestClock.adjust('5 seconds'))))
  )
  return { server, asked, layer }
}

const PageMessage = UiSchema.TaggedEnum({ Left: {} })
// The card in a page that can be left
const Page = Html.component({
  name: 'LeftPage',
  model: Schema.Struct({ isHere: Schema.Boolean }),
  message: PageMessage,
}).make({
  init: () => ({ isHere: true }),
  update: ($) => $.evolve({ isHere: false }),
  view: (h, { isHere }) =>
    h.div.children(
      h.button
        .attrs({ type: 'button' })
        .on('click', PageMessage.Left())
        .children('Tourner la page'),
      isHere && WeatherCard(h, { key: 'card' })
    ),
})

describe('the weather of the outings in the settings', () => {
  test.effect('asks at a tap alone, sends the rounded place, then says its zone', () => {
    const { server, asked, layer } = worldOf()
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.expect(toggle).toBeChecked(false)
      assert.strictEqual(asked.length, 0)
      yield* s.click(toggle)
      // Its question may stay unanswered: the browser counts its ten seconds, not the card
      yield* TestClock.adjust('1 minute')
      yield* s.expect(toggle).toBeChecked()
      assert.strictEqual(asked.length, 1)
      assert.deepStrictEqual(asked[0]?.how, { timeout: 10_000 })
      assert.deepStrictEqual(server.sent, [])
      asked[0]?.found({ coords: { ...EXACT, accuracy: 12 } })
      yield* s
        .expect(HtmlLocator.role('switch', { name: /Zone utilisée · 48,85° N · 2,35° E$/u }))
        .toBeChecked()
      assert.deepStrictEqual(server.sent, [PARIS])
    }).pipe(over(layer))
  })

  test.effect(
    'stays off and says so when the browser gives no position, until the next tap',
    () => {
      const { server, asked, layer } = worldOf()
      return Effect.gen(function* () {
        const s = yield* HtmlPlay.make(WeatherCard, {})
        yield* s.expect(status).toHaveText('')
        yield* s.focus(toggle)
        yield* s.click(toggle)
        asked[0]?.refused({ code: 1 })
        yield* s.expect(status).toHaveText(REFUSED)
        // A note, no error
        yield* s.expect(icon).toExist()
        yield* s.expect(said).toBeAbsent()
        yield* s.expect(toggle).toBeChecked(false)
        yield* s.expect(toggle).toBeFocused()
        assert.deepStrictEqual(server.sent, [])
        assert.strictEqual(asked.length, 1)
        yield* s.click(toggle)
        yield* s.expect(status).toHaveText('')
        assert.strictEqual(asked.length, 2)
        // Turned off meanwhile, a « no » is no news
        yield* s.click(toggle)
        asked[1]?.refused({ code: 1 })
        yield* s.expect(status).toHaveText('')
      }).pipe(over(layer))
    }
  )

  test.effect('says the same in a browser that has no geolocation at all', () => {
    const { server, layer } = worldOf()
    vi.stubGlobal('navigator', {})
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      yield* s.expect(status).toHaveText(REFUSED)
      yield* s.expect(toggle).toBeChecked(false)
      assert.deepStrictEqual(server.sent, [])
    }).pipe(over(layer))
  })

  test.effect('is turned off at once, its place forgotten on the server', () => {
    const { server, layer } = worldOf({ place: PARIS, way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.expect(zone).toExist()
      yield* s.click(toggle)
      yield* s.expect(toggle).toBeChecked(false)
      yield* s.expect(zone).toBeAbsent()
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(toggle).toBeChecked(false)
      assert.isNull(server.place)
    }).pipe(over(layer))
  })

  test.effect('turned off before the position is found, sends no place', () => {
    const { server, asked, layer } = worldOf()
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      yield* s.click(toggle)
      asked[0]?.found({ coords: EXACT })
      yield* s.expect(toggle).toBeChecked(false)
      assert.deepStrictEqual(server.sent, [null])
    }).pipe(over(layer))
  })

  test.effect('turned off while its place is on its way, cuts it before it gets there', () => {
    const { server, asked, layer } = worldOf({ way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      asked[0]?.found({ coords: EXACT })
      yield* s.expect(zone).toExist()
      yield* s.click(toggle)
      yield* TestClock.adjust('5 seconds')
      assert.deepStrictEqual(server.sent, [null])
    }).pipe(over(layer))
  })

  test.effect('is off again once one comes back to a page left while the browser was asked', () => {
    const { server, asked, layer } = worldOf()
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      yield* s.click(toggle)
      yield* s.expect(toggle).toBeChecked()
      yield* router.navigate('/nulle-part')
      yield* s.expect(toggle).toBeAbsent()
      asked[0]?.found({ coords: EXACT })
      yield* router.back
      yield* s.expect(toggle).toBeChecked(false)
      assert.deepStrictEqual(server.sent, [])
    }).pipe(over(Layer.provideMerge(Router.memory({ routes: AppRoute, url: '/settings' }), layer)))
  })

  test.effect('asked again, waits for its new answer, whatever becomes of the first', () => {
    const { server, asked, layer } = worldOf({ way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      yield* s.click(toggle)
      yield* s.click(toggle)
      // The first one's ten seconds are over
      asked[0]?.refused({ code: 3 })
      yield* s.expect(status).toHaveText('')
      // Nor does the « off » between the two, once it went
      yield* TestClock.adjust('2 seconds')
      asked[1]?.found({ coords: EXACT })
      yield* s.expect(zone).toExist()
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(server.sent, [null, PARIS])
    }).pipe(over(layer))
  })

  test.effect(
    'turned off before the answer to its place, then left at once: off all the same',
    () => {
      const { server, asked, layer } = worldOf({ way: '1 second' })
      return Effect.gen(function* () {
        const s = yield* HtmlPlay.make(Page, {})
        yield* s.click(toggle)
        asked[0]?.found({ coords: EXACT })
        yield* s.expect(zone).toExist()
        yield* TestClock.adjust('1500 millis')
        assert.deepStrictEqual(server.sent, [PARIS])
        yield* s.click(toggle)
        yield* s.click(leave)
        yield* s.expect(toggle).toBeAbsent()
        yield* TestClock.adjust('2 seconds')
        assert.deepStrictEqual(server.sent, [PARIS, null])
      }).pipe(over(layer))
    }
  )

  test.effect('stays on, its zone kept, when turning it off fails, said until one went', () => {
    const { server, layer } = worldOf({ place: PARIS, refuses: true, way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.focus(toggle)
      yield* s.click(toggle)
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText(UNSAVED)
      yield* s.expect(icon).toBeAbsent()
      yield* s.expect(toggle).toBeChecked()
      yield* s.expect(zone).toExist()
      yield* s.expect(toggle).toBeFocused()
      // Said until the next « off » went, not while it is on its way, the browser asked again or not
      server.refuses = false
      yield* s.click(toggle)
      yield* s.expect(status).toHaveText(UNSAVED)
      yield* s.click(toggle)
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText('')
    }).pipe(over(layer))
  })

  test.effect('has no switch before the place is read, nor when it does not read', () => {
    const { server, layer } = worldOf()
    server.down = true
    server.late = 1000
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.expect(card).toHaveText('Chargement…')
      yield* TestClock.adjust('1 second')
      yield* s
        .expect(HtmlLocator.role('alert'))
        .toHaveText('La météo des sorties ne se charge pas.')
      yield* s.expect(toggle).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says a failed save until one went, not until the next tap', () => {
    const { server, asked, layer } = worldOf({ refuses: true, way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      asked[0]?.found({ coords: EXACT })
      yield* s.expect(zone).toExist()
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText(UNSAVED)
      yield* s.expect(toggle).toBeChecked(false)
      server.refuses = false
      yield* s.click(toggle)
      yield* s.expect(status).toHaveText(UNSAVED)
      yield* s.expect(toggle).toBeChecked()
      asked[1]?.found({ coords: EXACT })
      yield* s.expect(zone).toExist()
      yield* s.expect(status).toHaveText(UNSAVED)
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText('')
      assert.deepStrictEqual(server.sent, [PARIS])
    }).pipe(over(layer))
  })

  test.effect('shows what was saved, though the place no longer reads after it', () => {
    const { server, asked, layer } = worldOf()
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      server.unread = true
      asked[0]?.found({ coords: EXACT })
      yield* s.expect(toggle).toBeChecked()
      yield* s.expect(zone).toExist()
      yield* s.click(toggle)
      yield* s.expect(toggle).toBeChecked(false)
      assert.deepStrictEqual(server.sent, [PARIS, null])
    }).pipe(over(layer))
  })

  test.effect('says its last news alone: a refusal after a failed save', () => {
    const { asked, layer } = worldOf({ place: PARIS, refuses: true, way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      yield* s.click(toggle)
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText(UNSAVED)
      // Its ten seconds are over
      asked[0]?.refused({ code: 3 })
      yield* s.expect(status).toHaveText(REFUSED)
      // The server still has the place: a switch drawn off would hide it
      yield* s.expect(toggle).toBeChecked()
      yield* s.expect(zone).toExist()
    }).pipe(over(layer))
  })

  test.effect('says its last news alone: a failed save after a refusal', () => {
    const { server, asked, layer } = worldOf({ place: PARIS, refuses: true, way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      yield* s.click(toggle)
      // The device has no position to give
      asked[0]?.refused({ code: 2 })
      yield* s.expect(status).toHaveText(REFUSED)
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText(UNSAVED)
      // An « off » that goes is no news, and leaves the refusal after it
      server.refuses = false
      yield* s.click(toggle)
      yield* s.click(toggle)
      asked[1]?.refused({ code: 1 })
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText(REFUSED)
    }).pipe(over(layer))
  })

  test.effect('goes on asking though the save before it fails, and sends what is found', () => {
    const { server, asked, layer } = worldOf({ place: PARIS, refuses: true, way: '1 second' })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.click(toggle)
      yield* s.click(toggle)
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText(UNSAVED)
      yield* s.expect(toggle).toBeChecked()
      server.refuses = false
      asked[0]?.found({ coords: EXACT })
      yield* TestClock.adjust('2 seconds')
      yield* s.expect(status).toHaveText('')
      assert.deepStrictEqual(server.sent, [PARIS])
    }).pipe(over(layer))
  })

  test.effect('says its failed save by its switch alone, whatever is saved after it', () => {
    const { layer } = worldOf({ place: PARIS, refuses: true })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(SettingsPage, {})
      yield* s.click(toggle)
      yield* s.expect(toast).toBeAbsent()
      yield* s.click(HtmlLocator.role('switch', { name: /^Journal/u }))
      yield* s.expect(toast).toHaveText('Enregistré.')
      yield* TestClock.adjust('3 seconds')
      yield* s.expect(toast).toBeAbsent()
      yield* s.expect(Locator.className('error')).toHaveText(UNSAVED)
    }).pipe(over(layer))
  })

  test.effect('tells a reader in one line that stays, the server away then back', () => {
    const { server, layer } = worldOf({ place: PARIS })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      const line = s.root.get(status)
      server.down = true
      yield* s.focus(toggle)
      yield* s.click(toggle)
      yield* s.expect(HtmlLocator.role('alert')).toExist()
      yield* s.expect(status).toHaveText(UNSAVED)
      // Who uses a keyboard is still on the switch, whatever line came above it
      yield* s.expect(toggle).toBeFocused()
      const words = s.root.get(said)
      yield* s.click(toggle)
      yield* s.expect(status).toHaveText(UNSAVED)
      assert.notStrictEqual(s.root.get(said), words)
      assert.strictEqual(s.root.get(status), line)
      server.down = false
      yield* s.click(toggle)
      yield* s.expect(HtmlLocator.role('alert')).toBeAbsent()
      yield* s.expect(status).toHaveText('')
      assert.strictEqual(s.root.get(status), line)
    }).pipe(over(layer))
  })

  test.effect('ends on the way to the day, and on who gives the figures, each by its link', () =>
    Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WeatherCard, {})
      yield* s.expect(Locator.text('Ouvrir «\u00A0Aujourd’hui\u00A0»')).toHaveAttribute('href', '/')
      for (const [name, href] of [
        ['Open-Meteo', 'https://open-meteo.com/'],
        ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
        ['Copernicus (CAMS)', 'https://atmosphere.copernicus.eu/'],
      ] as const) {
        yield* s
          .expect(HtmlLocator.role('link', { name }))
          .toHaveAttributes({ href, target: '_blank', rel: 'noopener noreferrer' })
      }
    }).pipe(over(worldOf().layer))
  )

  test.effect('has the day read again, whose line it is', () =>
    Effect.sync(() => {
      assert.isTrue(Query.invalidatesEntry(SetWeatherPlace.make({ place: null }), GetDay, {}))
    })
  )

  test.effect('has one title over its four states, each whole, the coach after it', () => {
    const { server, asked, layer } = worldOf()
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(SettingsPage, {})
      const stands = Effect.fnUntraced(function* (line: string, under: string) {
        yield* s.expect(card).toHaveText(cardOf(line, under))
        yield* s.expect(title).toHaveCount(1)
      })
      yield* stands('', TO_ASK)
      yield* s.expect(HtmlLocator.role('main')).toHaveText(/Copernicus \(CAMS\)\s*Le coach/u)
      yield* s.click(toggle)
      asked[0]?.refused({ code: 1 })
      yield* stands(REFUSED, TO_ASK)
      yield* s.click(toggle)
      asked[1]?.found({ coords: EXACT })
      yield* stands('', ZONE)
      server.refuses = true
      yield* s.click(toggle)
      yield* stands(UNSAVED, ZONE)
    }).pipe(over(layer))
  })

  for (const [features, count] of [
    [['today'], 1],
    [['goals'], 0],
  ] as const) {
    test.effect(`is ${count === 1 ? 'in' : 'out of'} the settings with ${features[0]} on`, () =>
      Effect.gen(function* () {
        const s = yield* HtmlPlay.make(SettingsPage, {})
        yield* s.expect(HtmlLocator.role('heading', { name: 'Réglages' })).toExist()
        yield* s.expect(toggle).toHaveCount(count)
        yield* s.expect(title).toHaveCount(count)
      }).pipe(over(worldOf({ features }).layer))
    )
  }
})
