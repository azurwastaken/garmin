// @vitest-environment happy-dom
import { describe, it as test } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { DayView } from '../../day/day.ts'
import { at, dayInput, session } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import type { Home, Theme } from '../../features.ts'
import { WatchClock } from '../clock.ts'
import { HomePage } from '../pages/home-page.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { OutingWeather } from './outing-weather.ts'

const NOW = at('10:00')
const UNTIL = at('13:00')
const weather = {
  parts: ['3 prochaines heures', '11 °C', 'Pluie 20 %', 'Vent 9 km/h', 'Air bon', 'Pollen élevé'],
  until: UNTIL,
}
const unsaid = dayViewOf(dayInput({ clock: '10:00', planned: [session('Sortie facile')] }))
const run: DayView = { ...unsaid, outing: { kind: 'run', weather } }

const line = Locator.className('weather')
const icon = Locator.inside(line, Locator.className('icon'))
const SAID =
  'Pour courir · 3 prochaines heures · 11 °C · Pluie 20 % · Vent 9 km/h · Air bon · Pollen élevé · Open-Meteo'
// A walk's, to the character: no break inside a part, one after each dot
const WALK =
  'Pour\u00A0marcher\u00A0· 3\u00A0prochaines\u00A0heures\u00A0· 13\u00A0°C\u00A0· Pluie\u00A010\u00A0%\u00A0· Vent\u00A07\u00A0km/h\u00A0· Air\u00A0bon\u00A0· Open-Meteo'
const mild = {
  parts: ['3 prochaines heures', '13 °C', 'Pluie 10 %', 'Vent 7 km/h', 'Air bon'],
  until: UNTIL,
}

const dayOf = (view: DayView) => {
  const server = { view, down: false }
  const layer = apiOf({
    Day: () =>
      Effect.suspend(() =>
        server.down
          ? Effect.delay(Effect.fail(new Refused({ status: 500, message: 'coupé' })), '1 second')
          : Effect.succeed(server.view)
      ),
  }).pipe(Layer.provideMerge(TestHost.layer()))
  return { server, layer }
}

describe('the line of the weather', () => {
  test.effect('names its hours and who gave them, and goes once they are past', () =>
    Effect.gen(function* () {
      const s = yield* HtmlPlay.make(OutingWeather, {})
      // For a reader, a paragraph as any other: no news
      yield* s.expect(HtmlLocator.role('paragraph')).toHaveText(SAID)
      yield* s
        .expect(HtmlLocator.role('link', { name: 'Open-Meteo' }))
        .toHaveAttribute('href', 'https://open-meteo.com/')
      yield* s.mounted(WatchClock, UNTIL - 1)
      yield* s.expect(line).toHaveText(SAID)
      yield* s.expect(icon).toHaveAttribute('aria-hidden', 'true')
      yield* s.mounted(WatchClock, UNTIL)
      yield* s.expect(line).toHaveText('')
      yield* s.expect(icon).toBeAbsent()
    }).pipe(over(dayOf(run).layer))
  )

  test.effect('goes once the day no longer reads, though the day stays', () => {
    const { server, layer } = dayOf(run)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const s = yield* HtmlPlay.make(OutingWeather, {})
      yield* s.expect(line).toHaveText(SAID)
      server.down = true
      yield* TestHost.setVisible(false)
      yield* TestClock.adjust('5 minutes')
      yield* TestHost.setVisible(true)
      // Not while it is read again
      yield* s.expect(line).toHaveText(SAID)
      yield* TestClock.adjust('1 second')
      yield* s.expect(line).toHaveText('')
    }).pipe(over(layer))
  })

  test.effect('says a walk by its name, and breaks between two parts alone', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const s = yield* HtmlPlay.make(OutingWeather, {})
      yield* s.expect(Locator.text(WALK)).toExist()
    }).pipe(over(dayOf({ ...run, outing: { kind: 'walk', weather: mild } }).layer))
  )

  for (const [what, view] of [
    ['a figure', unsaid],
    ['an outing', { ...run, outing: null }],
  ] as const) {
    test.effect(`says nothing without ${what}`, () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW)
        const s = yield* HtmlPlay.make(OutingWeather, {})
        yield* s.expect(line).toHaveText('')
      }).pipe(over(dayOf(view).layer))
    )
  }

  const homeOf = (home: Home, theme: Theme, view: DayView) =>
    apiOf({
      Day: () => Effect.succeed(view),
      Settings: () => Effect.succeed({ theme, home, features: ['today'] }),
      Dashboard: () => Effect.never,
      Nutrition: () => Effect.never,
    }).pipe(Layer.provideMerge(TestHost.layer()))

  for (const [home, theme, where] of [
    ['board', 'refuge', /Open-Meteo\s*Au programme/u],
    ['board', 'classic', /Open-Meteo\s*0369/u],
    ['dial', 'refuge', /Ta journée\s*Pour courir/u],
    ['thread', 'refuge', /Dis-moi[^·]*Pour courir/u],
  ] as const) {
    test.effect(`is there once on the home page, ${home} under ${theme}`, () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW)
        const s = yield* HtmlPlay.make(HomePage, {})
        yield* s.expect(line).toHaveCount(1)
        yield* s.expect(line).toHaveText(SAID)
        yield* s.expect(HtmlLocator.role('main')).toHaveText(where)
      }).pipe(over(homeOf(home, theme, run)))
    )
  }

  test.effect('comes right after « Dis-moi » in the letter, before the watch to connect', () => {
    const action = { label: 'Connecter Garmin', href: AppRoute.Garmin.href() }
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const s = yield* HtmlPlay.make(HomePage, {})
      yield* s
        .expect(Locator.className('thread-now'))
        .toHaveText(/Dis-moi[^·]*Pour courir ·.*Open-Meteo\s*Connecter Garmin/u)
    }).pipe(over(homeOf('thread', 'refuge', { ...run, brief: { ...run.brief, action } })))
  })
})
