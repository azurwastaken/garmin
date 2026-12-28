// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { BrowserHost, BrowserRouter } from 'effect/ui/html'

import { DAY, viewAt } from '../../day/testing.ts'
import type { Home } from '../../features.ts'
import { pianoGoal } from '../../goals/testing.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { dashboardOf } from './testing.ts'

// The app in the framework's own browser host, over its own router: where the link to the evening's
// check-in leaves the focus, and what Back does. A Play runs neither

const appAt = (home: Home, clock: string, container: Element) =>
  BrowserHost.mount(App, Router.props(AppRoute), container).pipe(
    Layer.provide([
      BrowserRouter.layer({ routes: AppRoute }),
      apiOf({
        Settings: () => Effect.succeed({ theme: 'classic', home, features: ['today', 'goals'] }),
        Day: () => Effect.sync(() => viewAt(clock, DAY, [pianoGoal()])),
        Dashboard: () => Effect.sync(dashboardOf),
      }),
      deviceOf().layer,
    ])
  )

// Rather than a time that is long enough: two seconds at most
const until = (isSo: () => boolean) =>
  Effect.sleep('5 millis').pipe(Effect.repeat({ until: isSo, times: 400 }))

// The app live on an address, once `shown` is on its page; the element it is in
const arrive = Effect.fnUntraced(function* (
  address: string,
  app: { home: Home; clock: string; shown: string }
) {
  history.replaceState(null, '', address)
  const container = document.createElement('div')
  document.body.append(container)
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
  yield* Layer.build(appAt(app.home, app.clock, container))
  yield* until(() => container.querySelector(app.shown) !== null)
  return container
})
const follow = (container: Element, link: string) => {
  const found = container.querySelector<HTMLElement>(link)
  found?.focus()
  found?.click()
}

const LINK = `a[href="/?bilan=${DAY}#bilan"]`
const title = () => document.querySelector('h2#bilan')

describe('an arrival on the evening’s check-in', () => {
  test.live.each(['dial', 'thread', 'board'] as const)(
    'by its link gives its title the focus, and Back closes it: %s',
    (home) =>
      Effect.gen(function* () {
        const container = yield* arrive('/', { home, clock: '14:00', shown: LINK })
        // The day's list beside it, which stays where it is while the check-in comes and goes
        const list = container.querySelector('.day-board > .thread')
        follow(container, LINK)
        yield* until(() => title() !== null && document.activeElement === title())
        assert.isNotNull(title())
        assert.strictEqual(document.activeElement, title())
        assert.strictEqual(location.search, `?bilan=${DAY}`)
        assert.strictEqual(container.querySelector('.day-board > .thread'), list)

        history.back()
        yield* until(() => title() === null)
        assert.isNull(title())
        assert.strictEqual(location.search, '')
        assert.isNotNull(container.querySelector(LINK))
      })
  )

  test.live('in the evening, from another page, leaves the focus where it was', () =>
    Effect.gen(function* () {
      const toDay = '.place-link[href="/"]'
      const app = { home: 'dial', clock: '20:40', shown: toDay } as const
      const container = yield* arrive('/introuvable', app)
      follow(container, toDay)
      yield* until(() => title() !== null)
      // Its time to move it, if it did
      yield* Effect.sleep('50 millis')
      assert.isNotNull(title())
      assert.notStrictEqual(document.activeElement, title())
    })
  )
})
