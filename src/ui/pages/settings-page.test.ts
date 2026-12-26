// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Order } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { FEATURES } from '../../features.ts'
import type { SettingsJson } from '../../features.ts'
import { apiOf } from '../testing.ts'

import { GROUPS, leadOf, SettingsPage } from './settings-page.ts'

// The settings: what they come to in a sentence, the look chosen by its picture, the parts by
// their switch, and how each save went

// The link cut: the call fails before any answer
const cut = new RpcClientError.RpcClientError({
  reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
})

// A server holding these settings: a save keeps them, or is refused
const serverOf = (initial: SettingsJson, options: { readonly refuses?: boolean } = {}) => {
  let settings = initial
  return apiOf({
    Settings: () => Effect.sync(() => settings),
    SaveSettings: (next) =>
      options.refuses === true
        ? Effect.fail(cut)
        : Effect.sync(() => {
            settings = next
            return next
          }),
  }).pipe(Layer.provideMerge(TestHost.layer()))
}

const status = HtmlLocator.role('status')
const alert = HtmlLocator.role('alert')

describe('leadOf', () => {
  test.effect('says the home, the theme and how many parts are on', () =>
    Effect.sync(() => {
      assert.strictEqual(
        leadOf({ theme: 'classic', features: ['races', 'goals'] }),
        'Ta journée s’ouvre en cadran, dans le thème Health. Health suit 2 parties sur 11 pour toi.'
      )
      assert.strictEqual(
        leadOf({ theme: 'hologram', home: 'board', features: ['sleep'] }),
        'Ta journée s’ouvre en tableau, dans le thème Hologramme. Health suit une partie sur 11 pour toi.'
      )
    })
  )

  test.effect('says when nothing, or everything, is on', () =>
    Effect.sync(() => {
      assert.strictEqual(
        leadOf({ theme: 'paper', home: 'thread', features: [] }),
        'Ta journée s’ouvre en fil, dans le thème Papier. Pour l’instant, Health ne suit que ta montre.'
      )
      assert.strictEqual(
        leadOf({ theme: 'classic', features: FEATURES }),
        'Ta journée s’ouvre en cadran, dans le thème Health. Health suit tout pour toi.'
      )
    })
  )
})

test.effect('groups every part once, by the place that shows it', () =>
  Effect.sync(() => {
    const grouped = Arr.flatMap(GROUPS, (group) => group.features)
    assert.deepStrictEqual(Arr.sort(grouped, Order.String), Arr.sort(FEATURES, Order.String))
  })
)

describe('SettingsPage', () => {
  test.effect('shows what the settings come to, the look chosen and the parts on', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      assert.strictEqual(play.root.head().title, 'Réglages')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(
          'Ta journée s’ouvre en cadran, dans le thème Health. Health suit une partie sur 11 pour toi.'
        )
      yield* play.expect(HtmlLocator.role('radio', { name: /^Cadran/u })).toBeChecked()
      yield* play.expect(HtmlLocator.role('radio', { name: /^Health/u })).toBeChecked()
      yield* play.expect(HtmlLocator.role('switch')).toHaveCount(11)
      yield* play.expect(HtmlLocator.role('switch', { name: /^Courses/u })).toBeChecked()
      yield* play.expect(HtmlLocator.role('switch', { name: /^Café/u })).toBeChecked(false)
      yield* play
        .expect(HtmlLocator.role('link', { name: /^Tes comptes/u }))
        .toHaveAttribute('href', '/garmin')
      yield* play.expect(status).toHaveText('')
    }).pipe(over(serverOf({ theme: 'classic', features: ['races'] })))
  )

  test.effect('saves a part turned on, says so, then lets it go', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      yield* play.click(HtmlLocator.role('switch', { name: /^Café/u }))
      yield* play.expect(status).toHaveText('Enregistré.')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(
          'Ta journée s’ouvre en cadran, dans le thème Health. Health suit 2 parties sur 11 pour toi.'
        )
      yield* TestClock.adjust('3 seconds')
      yield* play.expect(status).toHaveText('')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(serverOf({ theme: 'classic', features: ['races'] })))
  )

  test.effect('saves the home chosen by its picture', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      yield* play.click(HtmlLocator.role('radio', { name: /^Fil/u }))
      yield* play.expect(HtmlLocator.role('radio', { name: /^Fil/u })).toBeChecked()
      yield* play.expect(Locator.text('Ta journée s’ouvre en fil', { exact: false })).toExist()
    }).pipe(over(serverOf({ theme: 'classic', features: [] })))
  )

  test.effect('says when a save failed', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      yield* play.click(HtmlLocator.role('switch', { name: /^Café/u }))
      yield* play.expect(alert).toHaveText('Les réglages n’ont pas pu être enregistrés.')
      yield* TestClock.adjust('3 seconds')
      yield* play.expect(alert).toExist()
    }).pipe(over(serverOf({ theme: 'classic', features: [] }, { refuses: true })))
  )

  test.effect('says when the settings do not load', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      yield* play.expect(alert).toHaveText('Les réglages ne se chargent pas.')
    }).pipe(
      over(apiOf({ Settings: () => Effect.fail(cut) }).pipe(Layer.provideMerge(TestHost.layer())))
    )
  )
})
