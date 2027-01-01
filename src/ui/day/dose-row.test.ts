// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import type { Duration } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { DayView, DoseToday, Moment } from '../../day/day.ts'
import { DAY, dayInput } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { addDays } from '../../days.ts'
import { FEATURES } from '../../features.ts'
import type { Home, Theme } from '../../features.ts'
import { reachedBy } from '../../goals/adherence.ts'
import { sessionKey } from '../goals/guided.ts'
import { GOAL, heldOn, PIANO, PLAY, READ, READING } from '../goals/testing.ts'
import { HomePage } from '../pages/home-page.ts'
import { AppRoute } from '../routes.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { dashboardOf } from './testing.ts'

// An action with a dose in the four arrangements of the home: its buttons in place of the box the
// other actions keep

const ASKED = { unit: 'min', target: 45, short: 10, step: 5 }

const actionOf = (over: Pick<Moment, 'id' | 'title' | 'tick'>): Moment => ({
  kind: 'action',
  clock: null,
  state: 'ahead',
  minutes: null,
  place: 'ahead',
  sport: null,
  detail: 'Apprendre le piano · après le café',
  href: '/objectifs',
  ...over,
})

// What the server is asked to write
interface Ticked {
  readonly id: string
  readonly action: string
  readonly day: string
  readonly done: boolean
  readonly amount?: number
}

// Until it is noted: still ahead, or what is now once nothing else of the day is left
type Until = 'ahead' | 'now'

const playing = (dose: Pick<DoseToday, 'amount' | 'state'>, until: Until): Moment => ({
  ...actionOf({
    id: 'action play',
    title: 'Jouer',
    tick: {
      of: 'action',
      goal: PIANO,
      action: PLAY,
      dose: { asked: ASKED, since: '2026-11-16', ease: null, at: 0, ...dose },
    },
  }),
  state: dose.state === 'open' ? until : 'done',
})
const READING_TODAY = actionOf({
  id: 'action read',
  title: 'Lire dix pages',
  tick: { of: 'action', goal: GOAL, action: READ, dose: null },
})

const BASE = dayViewOf(dayInput({ clock: '14:00' }))
const viewOf = (dose: Pick<DoseToday, 'amount' | 'state'>, until: Until): DayView => ({
  ...BASE,
  // Another action could be what is now: this day has no other moment
  ...(until === 'now' ? { moments: [] } : {}),
  anytime: [playing(dose, until), READING_TODAY],
})

const OPEN = { amount: null, state: 'open' } as const

// The home over a day that may change between two reads
const homeOf = (
  home: Home,
  theme: Theme,
  until: Until = 'ahead',
  store: Readonly<Record<string, string>> = {}
) => {
  const server = { view: viewOf(OPEN, until), isCut: false }
  const called: Array<Ticked> = []
  return {
    server,
    called,
    layer: Layer.mergeAll(
      apiOf({
        Settings: () =>
          Effect.succeed({
            theme,
            home,
            features: Arr.filter(FEATURES, (feature) => feature !== 'nutrition'),
          }),
        Day: () =>
          Effect.suspend(() =>
            server.isCut
              ? Effect.fail(new Refused({ status: 500, message: 'Coupé.' }))
              : Effect.succeed(server.view)
          ),
        Dashboard: () => Effect.sync(dashboardOf),
        TickAction: (payload) =>
          Effect.sync(() => {
            called.push(payload)
            const amount = payload.done ? (payload.amount ?? ASKED.target) : null
            server.view = viewOf(
              {
                amount,
                state: amount === null ? 'open' : (reachedBy(ASKED, amount) ?? 'open'),
              },
              until
            )
            return { saved: READING, replaced: null }
          }).pipe(Effect.delay('1 second')),
      }).pipe(Layer.provideMerge(TestHost.layer())),
      deviceOf({ store }).layer
    ),
  }
}

// Put away, then looked at again once so long has gone by
const putAway = (time: Duration.Input) =>
  TestHost.setVisible(false).pipe(
    Effect.andThen(TestClock.adjust(time)),
    Effect.andThen(TestHost.setVisible(true))
  )

const button = (name: string) => HtmlLocator.role('button', { name })

describe('an action with a dose on the home', () => {
  for (const { name, home, theme, list } of [
    { name: 'the dial', home: 'dial', theme: 'classic', list: 'day-free' },
    { name: 'the letter', home: 'thread', theme: 'classic', list: 'thread-free' },
    { name: 'the board', home: 'board', theme: 'classic', list: 'board-ticks' },
    { name: 'the board under the lake', home: 'board', theme: 'refuge', list: 'lake-actions' },
  ] as const) {
    test.effect(`has its buttons in ${name}`, () => {
      const { layer, called } = homeOf(home, theme)
      const inList = (locator: Locator.Locator) => Locator.inside(Locator.className(list), locator)
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play
          .expect(inList(HtmlLocator.role('link', { name: 'Jouer, 45 min' })))
          .toHaveAttribute('href', '/objectifs')
        yield* play.expect(inList(button('Fait : Jouer'))).toBeAbsent()
        yield* play.expect(inList(button('Fait : Lire dix pages'))).toExist()
        yield* play.click(inList(button('Court (10 min)')))
        yield* TestClock.adjust('1 second')
        yield* play
          .expect(inList(Locator.className('dose-complete')))
          .toHaveText('Sauvé · 10 minLa journée compte.')
        assert.deepStrictEqual(called, [
          { id: PIANO, action: PLAY, day: DAY, done: true, amount: 10 },
        ])
      }).pipe(over(layer))
    })

    test.effect(`keeps them in ${name} while it is what is now`, () => {
      const { layer, called } = homeOf(home, theme, 'now')
      const inList = (locator: Locator.Locator) => Locator.inside(Locator.className(list), locator)
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        // A box alone would note the whole dose without saying so
        yield* play.expect(button('C’est fait')).toBeAbsent()
        yield* play.click(inList(button('Fait (45 min)')))
        yield* TestClock.adjust('1 second')
        yield* play.expect(inList(Locator.className('dose-complete'))).toHaveCount(1)
        yield* play.expect(inList(button('Annuler'))).toBeFocused()
        assert.lengthOf(called, 1)
      }).pipe(over(layer))
    })
  }

  for (const home of ['dial', 'thread', 'board'] as const) {
    test.effect(`writes the day drawn after a night with « … » open: ${home}`, () => {
      const { server, layer, called } = homeOf(home, 'classic')
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(HomePage, {})
        yield* play.click(button('Autre durée ou minuteur'))
        const next = addDays(DAY, 1)
        server.view = { ...server.view, today: next }
        yield* putAway('10 hours')
        yield* play.click(button('Fait (45 min)'))
        yield* TestClock.adjust('1 second')
        assert.deepStrictEqual(
          Arr.map(called, ({ day }) => day),
          [next]
        )
      }).pipe(over(layer))
    })
  }

  test.effect('keeps what it wrote, and the focus, though the day is not read again', () => {
    const { server, layer } = homeOf('dial', 'classic')
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      server.isCut = true
      yield* play.click(button('Fait (45 min)'))
      yield* TestClock.adjust('1 second')
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Pas à jour, la dernière lecture a échoué.')
      yield* play
        .expect(Locator.className('dose-complete'))
        .toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(button('Annuler')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('starts over once it is counted in another unit, its session not said', () => {
    const store = { [sessionKey(PLAY)]: heldOn(DAY) }
    const { server, layer } = homeOf('thread', 'classic', 'ahead', store)
    const asked = { unit: 'pages', target: 20, short: 5, step: 5 }
    const left = HtmlLocator.role('link', { name: 'Reprendre la séance' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play
        .expect(left)
        .toHaveAttribute('href', AppRoute.Guided.href({ search: { goal: PIANO, action: PLAY } }))
      const dose = { asked, since: '2026-11-16', ease: null, at: 0, ...OPEN }
      const tick = { of: 'action', goal: PIANO, action: PLAY, dose } as const
      server.view = {
        ...server.view,
        anytime: [actionOf({ id: 'action play', title: 'Jouer', tick })],
      }
      yield* putAway('2 minutes')
      yield* play.expect(button('Fait (20 pages)')).toExist()
      yield* play.expect(left).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('leads from the dial’s centre to its goal', () => {
    const { layer } = homeOf('dial', 'classic', 'now')
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      const centre = Locator.className('dial-centre')
      yield* play.expect(Locator.inside(centre, Locator.text('Jouer'))).toExist()
      yield* play
        .expect(Locator.inside(centre, HtmlLocator.role('link', { name: 'Voir l’objectif' })))
        .toHaveAttribute('href', '/objectifs')
    }).pipe(over(layer))
  })
})
