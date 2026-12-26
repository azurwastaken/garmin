// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { DayGarmin } from '../../day/day.ts'
import { DAY, dayInput } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { apiOf } from '../testing.ts'

import { readSaid, WatchLine } from './watch-line.ts'

// The foot of the home page on a test host: when the watch was read, and the tap that reads it again

const again = HtmlLocator.role('button', { name: 'Relire la montre maintenant' })
const status = HtmlLocator.role('status')

const watchOf = (garmin: Partial<DayGarmin> = {}, options: { readonly refuse?: boolean } = {}) => {
  const day = dayViewOf(dayInput({ clock: '10:00' }))
  const server = {
    view: { ...day, garmin: { ...day.garmin, connected: true, ...garmin } },
    asked: 0,
  }
  const layer = apiOf({
    Day: () => Effect.sync(() => server.view),
    SyncNow: () =>
      Effect.suspend(() => {
        server.asked += 1
        if (options.refuse === true) {
          return Effect.fail(new Refused({ status: 400, message: 'Garmin demande un code.' }))
        }
        server.view = { ...server.view, garmin: { ...server.view.garmin, syncing: true } }
        return Effect.void
      }),
  }).pipe(Layer.provideMerge(TestHost.layer()))
  return { server, layer }
}

describe('readSaid', () => {
  test.effect('says the hour today and yesterday, the day before that', () =>
    Effect.sync(() => {
      assert.strictEqual(readSaid('2026-12-07T11:31:00.000Z', DAY), 'à 12:31')
      assert.strictEqual(readSaid('2026-12-06T21:10:00.000Z', DAY), 'hier à 22:10')
      assert.strictEqual(readSaid('2026-12-01T08:00:00.000Z', DAY), 'le 1er décembre')
    })
  )
})

describe('WatchLine', () => {
  test.effect('reads the watch at a tap and follows it until it is read', () => {
    const { server, layer } = watchOf({ last_ok: `${DAY}T06:00:00.000Z` })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WatchLine, {})
      yield* s.expect(status).toHaveText('Montre lue à 07:00')
      yield* s.click(again)
      yield* s.expect(status).toHaveText('Je lis ta montre…')
      yield* s.expect(again).toBeAbsent()
      yield* TestClock.adjust('800 millis')
      yield* s.expect(status).toHaveText('Je lis ta montre…')
      server.view = {
        ...server.view,
        garmin: { ...server.view.garmin, syncing: false, last_ok: `${DAY}T09:02:00.000Z` },
      }
      yield* TestClock.adjust('3 seconds')
      yield* s.expect(status).toHaveText('Montre lue à 10:02')
      yield* s.expect(again).toExist()
      assert.strictEqual(server.asked, 1)
    }).pipe(over(layer))
  })

  test.effect('says why it is refused', () => {
    const { layer } = watchOf({}, { refuse: true })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WatchLine, {})
      yield* s.click(again)
      yield* s.expect(HtmlLocator.role('alert')).toHaveText('Garmin demande un code.')
    }).pipe(over(layer))
  })

  test.effect('says when it was never read', () => {
    const { layer } = watchOf({ last_ok: null })
    return Effect.gen(function* () {
      const s = yield* HtmlPlay.make(WatchLine, {})
      yield* s.expect(status).toHaveText('Ta montre n’a pas encore été lue.')
    }).pipe(over(layer))
  })
})
