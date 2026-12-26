// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Order } from 'effect'
import type { Duration } from 'effect'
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

// A server holding these settings: a save keeps them after `write`, or is refused; `saves` is
// every save sent, in the order it was sent
const serverOf = (
  initial: SettingsJson,
  options: { readonly refuses?: boolean; readonly write?: Duration.Input } = {}
) => {
  let settings = initial
  const saves: Array<SettingsJson> = []
  const layer = apiOf({
    Settings: () => Effect.sync(() => settings),
    SaveSettings: (next) =>
      Effect.sync(() => saves.push(next)).pipe(
        Effect.andThen(Effect.sleep(options.write ?? 0)),
        Effect.andThen(
          options.refuses === true
            ? Effect.fail(cut)
            : Effect.sync(() => {
                settings = next
                return next
              })
        )
      ),
  }).pipe(Layer.provideMerge(TestHost.layer()))
  return { saves, layer }
}

const status = HtmlLocator.role('status')
const alert = HtmlLocator.role('alert')
const toggle = (name: RegExp) => HtmlLocator.role('switch', { name })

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
    }).pipe(over(serverOf({ theme: 'classic', features: ['races'] }).layer))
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
    }).pipe(over(serverOf({ theme: 'classic', features: ['races'] }).layer))
  )

  test.effect('saves the home chosen by its picture', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      yield* play.click(HtmlLocator.role('radio', { name: /^Fil/u }))
      yield* play.expect(HtmlLocator.role('radio', { name: /^Fil/u })).toBeChecked()
      yield* play.expect(Locator.text('Ta journée s’ouvre en fil', { exact: false })).toExist()
    }).pipe(over(serverOf({ theme: 'classic', features: [] }).layer))
  )

  test.effect('says when a save failed', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      yield* play.click(HtmlLocator.role('switch', { name: /^Café/u }))
      yield* play.expect(alert).toHaveText('Les réglages n’ont pas pu être enregistrés.')
      yield* TestClock.adjust('3 seconds')
      yield* play.expect(alert).toExist()
    }).pipe(over(serverOf({ theme: 'classic', features: [] }, { refuses: true }).layer))
  )

  test.effect(
    'saves two parts tapped in a row one after the other, the second with the first',
    () => {
      const server = serverOf({ theme: 'classic', features: ['races'] }, { write: '400 millis' })
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, {})
        yield* play.click(toggle(/^Café/u))
        yield* TestClock.adjust('200 millis')
        yield* play.click(toggle(/^Analyse du sommeil/u))
        // Both drawn on at once, one save in flight
        yield* play.expect(toggle(/^Café/u)).toBeChecked()
        yield* play.expect(toggle(/^Analyse du sommeil/u)).toBeChecked()
        assert.strictEqual(server.saves.length, 1)
        yield* TestClock.adjust('200 millis')
        // The first is back: the second leaves, and nothing is said saved yet
        yield* play.expect(status).toHaveText('Enregistrement…')
        yield* play.expect(toggle(/^Café/u)).toBeChecked()
        yield* TestClock.adjust('400 millis')
        assert.deepStrictEqual(server.saves, [
          { theme: 'classic', features: ['caffeine', 'races'] },
          { theme: 'classic', features: ['sleep', 'caffeine', 'races'] },
        ])
        yield* play.expect(status).toHaveText('Enregistré.')
        yield* play.expect(toggle(/^Café/u)).toBeChecked()
        yield* play.expect(toggle(/^Analyse du sommeil/u)).toBeChecked()
      }).pipe(over(server.layer))
    }
  )

  test.effect('keeps a part turned on when a theme is picked before it is saved', () => {
    const server = serverOf({ theme: 'classic', features: [] }, { write: '400 millis' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SettingsPage, {})
      yield* play.click(toggle(/^Café/u))
      yield* play.click(HtmlLocator.role('radio', { name: /^Papier/u }))
      yield* play.expect(HtmlLocator.role('radio', { name: /^Papier/u })).toBeChecked()
      yield* TestClock.adjust('800 millis')
      assert.deepStrictEqual(server.saves, [
        { theme: 'classic', features: ['caffeine'] },
        { theme: 'paper', features: ['caffeine'] },
      ])
      yield* play.expect(toggle(/^Café/u)).toBeChecked()
      yield* play.expect(status).toHaveText('Enregistré.')
    }).pipe(over(server.layer))
  })

  test.effect(
    'draws a part at its tap, and the server’s settings again when the save fails',
    () => {
      const server = serverOf(
        { theme: 'classic', features: [] },
        { refuses: true, write: '400 millis' }
      )
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, {})
        yield* play.click(toggle(/^Café/u))
        yield* play.expect(toggle(/^Café/u)).toBeChecked()
        yield* TestClock.adjust('400 millis')
        yield* play.expect(alert).toHaveText('Les réglages n’ont pas pu être enregistrés.')
        yield* play.expect(toggle(/^Café/u)).toBeChecked(false)
        yield* play.expect(status).toHaveText('')
      }).pipe(over(server.layer))
    }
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
