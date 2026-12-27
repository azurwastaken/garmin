// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { DayView, DoseToday, Moment } from '../../day/day.ts'
import { DAY, dayInput } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { FEATURES } from '../../features.ts'
import type { Home, Theme } from '../../features.ts'
import { reachedBy } from '../../goals/adherence.ts'
import { GOAL, PIANO, PLAY, READ, READING } from '../goals/testing.ts'
import { HomePage } from '../pages/home-page.ts'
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

const playing = (dose: Pick<DoseToday, 'amount' | 'state'>): Moment => ({
  ...actionOf({
    id: 'action play',
    title: 'Jouer',
    tick: { of: 'action', goal: PIANO, action: PLAY, dose: { asked: ASKED, ease: null, ...dose } },
  }),
  state: dose.state === 'open' ? 'ahead' : 'done',
})
const READING_TODAY = actionOf({
  id: 'action read',
  title: 'Lire dix pages',
  tick: { of: 'action', goal: GOAL, action: READ, dose: null },
})

const BASE = dayViewOf(dayInput({ clock: '14:00' }))
const viewOf = (dose: Pick<DoseToday, 'amount' | 'state'>): DayView => ({
  ...BASE,
  anytime: [playing(dose), READING_TODAY],
})

const homeOf = (home: Home, theme: Theme) => {
  let view = viewOf({ amount: null, state: 'open' })
  const called: Array<unknown> = []
  return {
    called,
    layer: Layer.mergeAll(
      apiOf({
        Settings: () =>
          Effect.succeed({
            theme,
            home,
            features: Arr.filter(FEATURES, (feature) => feature !== 'nutrition'),
          }),
        Day: () => Effect.sync(() => view),
        Dashboard: () => Effect.sync(dashboardOf),
        TickAction: (payload) =>
          Effect.sync(() => {
            called.push(payload)
            const amount = payload.done ? (payload.amount ?? ASKED.target) : null
            view = viewOf({
              amount,
              state: amount === null ? 'open' : (reachedBy(ASKED, amount) ?? 'open'),
            })
            return READING
          }),
      }).pipe(Layer.provideMerge(TestHost.layer())),
      deviceOf().layer
    ),
  }
}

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
        yield* play
          .expect(inList(Locator.className('dose-complete')))
          .toHaveText('Sauvé · 10 minLa journée compte.')
        assert.deepStrictEqual(called, [
          { id: PIANO, action: PLAY, day: DAY, done: true, amount: 10 },
        ])
      }).pipe(over(layer))
    })
  }
})
