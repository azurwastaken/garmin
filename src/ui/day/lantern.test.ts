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
        assert.include(html, '<figcaption>Deux jours tenus de suite.</figcaption>')
        assert.notInclude(yield* pageOf(home, theme, null), 'class="lantern"')
      })
    )
  }

  test.effect('keeps its halo inside its drawing, the beacon’s too', () =>
    Effect.gen(function* () {
      const html = yield* pageOf('dial', 'classic', { ...LIT, stage: 4 })
      const circle = /class="lantern-lamp".*?<circle ([^>]*)>/su.exec(html)?.[1] ?? ''
      const at = (name: string) =>
        Number(new RegExp(`\\b${name}="([\\d.]+)"`, 'u').exec(circle)?.[1])
      const [x, y, r] = [at('cx'), at('cy'), at('r')]
      assert.strictEqual(r, 62)
      assert.isTrue(Math.min(x - r, y - r, 160 - x - r, 148 - y - r) >= 0)
    })
  )
})
