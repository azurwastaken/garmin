// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, String as Str } from 'effect'
import { ssr } from 'effect/ui/html/testing'
import { TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { DayView } from '../../day/day.ts'
import { dayInput } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { FEATURES } from '../../features.ts'
import type { Home, Theme } from '../../features.ts'
import { HomePage } from '../pages/home-page.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { dashboardOf } from './testing.ts'

// The lantern on the arrangements of the home: once, at its place

const PARTS = Arr.filter(FEATURES, (feature) => feature !== 'nutrition')
const LIT = { days: 2, stage: 1, sentence: 'Deux jours tenus de suite.' } as const

const pageOf = (home: Home, theme: Theme, lantern: DayView['lantern']) =>
  ssr(HomePage, {}).pipe(
    Effect.map(({ html }) => html),
    over(
      Layer.mergeAll(
        apiOf({
          Settings: () => Effect.succeed({ theme, home, features: PARTS }),
          Day: () => Effect.succeed({ ...dayViewOf(dayInput({ clock: '14:00' })), lantern }),
          Dashboard: () => Effect.sync(dashboardOf),
        }).pipe(Layer.provideMerge(TestHost.layer())),
        deviceOf().layer
      )
    )
  )

describe('the lantern on the home', () => {
  for (const { name, home, theme, before, after } of [
    { name: 'the dial', home: 'dial', theme: 'classic', before: 'hello', after: 'day-board' },
    { name: 'the letter', home: 'thread', theme: 'classic', before: 'hello', after: 'thread' },
    { name: 'the board', home: 'board', theme: 'classic', before: 'board-head', after: 'band' },
    { name: 'the lake', home: 'board', theme: 'refuge', before: 'board-head', after: 'lake' },
  ] as const) {
    test.effect(`stands once in ${name}, between what it opens on and the day`, () =>
      Effect.gen(function* () {
        const html = yield* pageOf(home, theme, LIT)
        assert.lengthOf(Arr.fromIterable(Str.matchAll(/class="lantern"/gu)(html)), 1)
        assert.match(
          html,
          new RegExp(`class="${before}[^"]*".*class="lantern".*class="${after}[^"]*"`, 'su')
        )
        // Its sentence says all of it: a screen reader has nothing of its lamp
        assert.match(html, /<svg[^>]* class="lantern-lamp"[^>]* aria-hidden="true"/u)
        assert.include(html, '<figcaption>Deux jours tenus de suite.</figcaption>')
        assert.notInclude(yield* pageOf(home, theme, null), 'class="lantern"')
      })
    )
  }

  // What is drawn of a stage: its halo, the size of its flame, its rays
  const lampOf = (stage: 0 | 1 | 2 | 3 | 4) =>
    Effect.map(pageOf('dial', 'classic', { ...LIT, stage }), (html) => {
      const lamp = /<svg[^>]* class="lantern-lamp".*?<\/svg>/su.exec(html)?.[0] ?? ''
      const figure = (pattern: RegExp) => Number(pattern.exec(lamp)?.[1])
      const [x, y, r] = [
        figure(/ cx="([\d.]+)"/u),
        figure(/ cy="([\d.]+)"/u),
        figure(/ r="([\d.]+)"/u),
      ]
      return {
        halo: r,
        margin: Math.min(x - r, y - r, 160 - x - r, 148 - y - r),
        flame: figure(/ scale\(([\d.]+)\)/u),
        rays: Arr.fromIterable(Str.matchAll(/<path[^>]* class="ray"/gu)(lamp)).length,
      }
    })

  test.effect('grows at each stage, its halo inside its drawing to the last', () =>
    Effect.gen(function* () {
      const lamps = yield* Effect.forEach([0, 1, 2, 3, 4] as const, lampOf)
      const grows = (sizes: ReadonlyArray<number>) =>
        assert.isTrue(Arr.every(Arr.zip(sizes, Arr.drop(sizes, 1)), ([one, next]) => one < next))
      grows(Arr.map(lamps, ({ halo }) => halo))
      grows(Arr.map(lamps, ({ flame }) => flame))
      assert.deepStrictEqual(
        Arr.map(lamps, ({ rays }) => rays),
        [1, 1, 1, 2, 3]
      )
      assert.deepInclude(lamps[4], { halo: 62, margin: 3 })
    })
  )
})
