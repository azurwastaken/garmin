// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option } from 'effect'
import type { Duration } from 'effect'
import { Router } from 'effect/ui'
import { BrowserHost, BrowserRouter } from 'effect/ui/html'

import { Refused } from '../../api/rpcs.ts'
import type { DayView } from '../../day/day.ts'
import { DAY, viewAt } from '../../day/testing.ts'
import { addDays } from '../../days.ts'
import type { Home } from '../../features.ts'
import type { Goal } from '../../goals/goal.ts'
import { methodOf, pianoGoal, playing } from '../../goals/testing.ts'
import { messageOf } from '../../proactive/words.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { dashboardOf } from './testing.ts'

// The app in the framework's own browser host, over its own router: where the link to the evening's
// check-in leaves the focus, and what Back does; where a message of the coach leaves it, once closed, and
// what becomes of both when the page is left. A Play runs neither

interface Shown {
  readonly home: Home
  readonly clock: string
  readonly goals?: ReadonlyArray<Goal>
  readonly coach?: DayView['coach']
  // What the coach has to say after each action ticked, in turn
  readonly ticks?: ReadonlyArray<DayView['coach']>
  // How long a message takes to be closed
  readonly closing?: Duration.Input
}
const appAt = ({ home, clock, goals = [pianoGoal()], ...shown }: Shown, container: Element) => {
  const { closing = 0 } = shown
  let coach = shown.coach ?? []
  let ticks = shown.ticks ?? []
  return BrowserHost.mount(App, Router.props(AppRoute), container).pipe(
    Layer.provide([
      BrowserRouter.layer({ routes: AppRoute }),
      apiOf({
        Settings: () => Effect.succeed({ theme: 'classic', home, features: ['today', 'goals'] }),
        Day: () => Effect.sync(() => ({ ...viewAt(clock, DAY, goals), coach })),
        Dashboard: () => Effect.sync(dashboardOf),
        CloseMessage: (closed) =>
          Effect.sync(() => {
            coach = Arr.filter(coach, ({ reason }) => reason !== closed.reason)
          }).pipe(Effect.delay(closing)),
        MoveWorkout: () => Effect.void,
        Week: () => Effect.fail(new Refused({ status: 400, message: 'Pas ici.' })),
        TickAction: () =>
          Effect.sync(() => {
            coach = Option.getOrElse(Arr.head(ticks), () => coach)
            ticks = Arr.drop(ticks, 1)
            return { saved: pianoGoal(), replaced: null }
          }),
      }),
      deviceOf().layer,
    ])
  )
}

// Rather than a time that is long enough: two seconds at most
const until = (isSo: () => boolean) =>
  Effect.sleep('5 millis').pipe(Effect.repeat({ until: isSo, times: 400 }))

// The app live on an address, once `shown` is on its page; the element it is in
const arrive = Effect.fnUntraced(function* (address: string, app: Shown & { shown: string }) {
  history.replaceState(null, '', address)
  const container = document.createElement('div')
  document.body.append(container)
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
  yield* Layer.build(appAt(app, container))
  yield* until(() => container.querySelector(app.shown) !== null)
  return container
})
const follow = (container: Element, link: string) => {
  const found = container.querySelector<HTMLElement>(link)
  found?.focus()
  found?.click()
}

const LINK = `a[href="/?bilan=${DAY}#bilan"]`
const TO_DAY = '.place-link[href="/"]'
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
      const app = { home: 'dial', clock: '20:40', shown: TO_DAY } as const
      const container = yield* arrive('/introuvable', app)
      follow(container, TO_DAY)
      yield* until(() => title() !== null)
      // Its time to move it, if it did
      yield* Effect.sleep('50 millis')
      assert.isNotNull(title())
      assert.notStrictEqual(document.activeElement, title())
    })
  )
})

describe('a message of the coach', () => {
  const evening = messageOf({ reason: 'evening', day: DAY, actions: ['Jouer'] }, 'nudge')
  const red = {
    reason: 'morning',
    light: 'red',
    day: DAY,
    session: { id: 31, kind: 'quality', minutes: 50, name: 'Seuil' },
    move_to: addDays(DAY, 1),
    alone: true,
  } as const
  const morning = messageOf(red, 'nudge')
  const draft = messageOf(red, 'drafts')
  const CROSS = '.coach-message .icon-button'
  const focused = () => document.activeElement?.textContent
  // Said, not seen
  const told = () => document.querySelector('.coach-queue > .sr-only[role=status]')?.textContent

  // On to what comes next on that page: the section's title, or the page's own without any
  test.live.each([
    { home: 'dial', clock: '20:40', next: 'Bilan du soir' },
    { home: 'thread', clock: '20:40', next: 'Bilan du soir' },
    { home: 'board', clock: '20:40', next: 'Bilan du soir' },
    { home: 'dial', clock: '14:00', next: 'Jouer' },
    { home: 'thread', clock: '14:00', next: 'Quand tu veux' },
    { home: 'thread', clock: '14:00', goals: [], next: 'Bonjour.' },
    { home: 'board', clock: '14:00', next: 'Ta nuit' },
  ] as const)(
    'closed, gives the focus to the next title: $home at $clock, « $next »',
    ({ next, ...app }) =>
      Effect.gen(function* () {
        const container = yield* arrive('/', { ...app, coach: [morning, evening], shown: CROSS })
        // Right under the page's own title, over all the others
        const [, first] = container.querySelectorAll('main :is(h1, h2)')
        assert.strictEqual(first?.textContent, morning.title)
        follow(container, CROSS)
        yield* until(() => focused() === evening.title)
        assert.strictEqual(focused(), evening.title)
        assert.isNotNull(document.activeElement?.closest('.coach-message'))
        assert.strictEqual(told(), '')
        follow(container, CROSS)
        yield* until(() => told() !== '')
        assert.strictEqual(told(), 'Message fermé.')
        assert.strictEqual(focused(), next)
        // Else a browser gives a title no focus, whatever this one says
        assert.strictEqual(document.activeElement?.getAttribute('tabindex'), '-1')
      })
  )

  test.live('gone by itself after one was closed, says nothing and leaves the focus', () =>
    Effect.gen(function* () {
      // Without a dose, its box stays in its place; held while it is written
      const box = '.check-in .tick:not([disabled])'
      const container = yield* arrive('/', {
        home: 'dial',
        clock: '20:40',
        goals: [pianoGoal({ method: methodOf([playing({ dose: null })]) })],
        coach: [morning],
        ticks: [[evening], []],
        shown: CROSS,
      })
      const isShown = (link: string) => container.querySelector(link) !== null
      follow(container, CROSS)
      yield* until(() => told() === 'Message fermé.')
      follow(container, box)
      yield* until(() => isShown(CROSS) && isShown(box))
      // The last action ticked: the evening's has nothing left to say, and goes
      follow(container, box)
      yield* until(() => !isShown(CROSS) && isShown(box))
      // Its time to move the focus, if it did
      yield* Effect.sleep('50 millis')
      assert.strictEqual(told(), '')
      assert.strictEqual(document.activeElement, container.querySelector(box))
    })
  )

  test.live('a draft confirmed is said until the page is left, and no more on the way back', () =>
    Effect.gen(function* () {
      const app = { home: 'dial', clock: '14:00', coach: [draft], shown: TO_DAY } as const
      const container = yield* arrive('/introuvable', app)
      const has = (part: string) => container.querySelector(part) !== null
      follow(container, TO_DAY)
      yield* until(() => has('.coach-message .primary'))
      follow(container, '.coach-message .primary')
      yield* until(() => has('.coach-queue .said-done') && !has('.coach-message'))
      assert.isTrue(has('.coach-queue .said-done'))
      history.back()
      yield* until(() => !has('.coach-queue'))
      history.forward()
      yield* until(() => has('.coach-queue'))
      assert.isTrue(has('.coach-queue'))
      assert.isFalse(has('.coach-queue .said-done'))
    })
  )

  test.live('is closed behind the page it leads to, though that one came first', () =>
    Effect.gen(function* () {
      const link = '.coach-message a[href="/semaine"]'
      const container = yield* arrive('/', {
        home: 'dial',
        clock: '20:40',
        coach: [morning],
        closing: '100 millis',
        shown: link,
      })
      const has = (part: string) => container.querySelector(part) !== null
      // The check-in is on this page too, and is not where this one leads
      let isCheckIn = false
      title()?.addEventListener('focus', () => {
        isCheckIn = true
      })
      follow(container, link)
      yield* until(() => !has('.coach-queue'))
      assert.isFalse(isCheckIn)
      history.back()
      yield* until(() => has('.coach-queue') && !has('.coach-message'))
      assert.isTrue(has('.coach-queue'))
      assert.isFalse(has('.coach-message'))
    })
  )

  test.live.each([
    { from: 'the home', address: '/', given: false },
    // Which gives it the focus once already, on arrival
    { from: 'its own address', address: `/?bilan=${DAY}#bilan`, given: true },
  ])('leads to the check-in’s title, from $from', ({ address, given }) =>
    Effect.gen(function* () {
      const link = `.coach-message ${LINK}`
      const app = { home: 'dial', clock: '20:40', coach: [evening], shown: link } as const
      const container = yield* arrive(address, app)
      yield* until(() => (document.activeElement === title()) === given)
      assert.strictEqual(document.activeElement === title(), given)
      follow(container, link)
      yield* until(() => container.querySelector(link) === null)
      yield* until(() => document.activeElement === title())
      assert.isNotNull(title())
      assert.strictEqual(document.activeElement, title())
    })
  )
})
