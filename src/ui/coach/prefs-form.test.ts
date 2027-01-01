// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { at } from '../../day/testing.ts'
import type { Feature } from '../../features.ts'
import { DEFAULT_PREFS } from '../../proactive/prefs.ts'
import type { CoachPrefs } from '../../proactive/prefs.ts'
import type { CoachView } from '../../proactive/proactive.ts'
import { SettingsPage } from '../pages/settings-page.ts'
import { apiOf } from '../testing.ts'

import { BrowserJson, PushBrowser, PushFailed } from './push-browser.ts'
import type { Browser } from './push-browser.ts'

// « Le coach » in the settings: nothing is kept but by its own button, and the browser is asked for
// notifications only from the button under who relays them

const HERE = 'https://relay.example/here'
const PHONE = 'https://relay.example/phone'
const keys = { p256dh: new Uint8Array(65), auth: new Uint8Array(16) }
const PUSH = { mode: 'nudge', way: { kind: 'push' } } as const

// A server with these choices on file, and a browser that gives this answer. `called`: what each was asked, in order
const coachOf = (
  prefs: Partial<CoachPrefs> = {},
  options: {
    readonly features?: ReadonlyArray<Feature>
    readonly view?: Partial<CoachView>
    readonly browser?: Browser
    readonly answer?: NotificationPermission
    // The browser fails at whatever it is asked but its question
    readonly fails?: boolean
  } = {}
) => {
  const called: Array<unknown> = []
  const { answer = 'granted', fails = false, features = ['today', 'goals'] } = options
  let browser = options.browser ?? BrowserJson.Off()
  let view: CoachView = {
    prefs: { ...DEFAULT_PREFS, ...prefs },
    quiet: false,
    devices: [],
    failed: null,
    ...options.view,
  }
  const asked = <A>(call: unknown, done: () => A) =>
    Effect.sync(() => {
      called.push(call)
      return done()
    })
  const failing = Effect.fail(new PushFailed({ message: 'Ce navigateur n’a pas pu.' }))
  const layer = Layer.mergeAll(
    apiOf({
      Settings: () => Effect.succeed({ theme: 'classic', features }),
      Coach: () => Effect.sync(() => view),
      SaveCoach: (next) =>
        asked(next, () => {
          view = { ...view, prefs: next }
        }).pipe(Effect.delay('1 second')),
      PushKey: () => asked('key', () => 'the-key'),
      AddDevice: ({ endpoint }) =>
        asked(['add', endpoint], () => {
          view = { ...view, devices: [...view.devices, endpoint] }
        }),
      RemoveDevice: ({ endpoint }) =>
        asked(['remove', endpoint], () => {
          view = { ...view, devices: Arr.filter(view.devices, (one) => one !== endpoint) }
        }),
    }),
    Layer.succeed(PushBrowser, {
      read: Effect.sync(() => browser),
      ask: asked('ask', () => answer),
      subscribe: (key) =>
        Effect.andThen(
          asked(['subscribe', key], () => {
            browser = BrowserJson.On({ endpoint: HERE })
          }),
          fails ? failing : Effect.succeed({ endpoint: HERE, keys })
        ),
      unsubscribe: Effect.andThen(
        asked('unsubscribe', () => {}),
        fails ? failing : Effect.void
      ),
    })
  ).pipe(Layer.provideMerge(TestHost.layer()))
  return { called, layer }
}

const radio = (name: RegExp) => HtmlLocator.role('radio', { name })
const IN_APP = radio(/^Dans l’app/u)
const ON_DEVICE = radio(/^Notifications sur cet appareil/u)
const NTFY = radio(/^Mon serveur ntfy/u)
const button = (name: string) => HtmlLocator.role('button', { name })
const SAVE = button('Enregistrer')
const ASK = button('Demander l’autorisation')
const STOP = button('Désactiver les notifications')
const NOTICE = HtmlLocator.role('heading', { name: 'Par où passent les alertes\u00A0?', level: 3 })
const SAVED = Locator.text('Réglages enregistrés.')
const MAXIMUM = HtmlLocator.role('combobox', { name: /^Maximum de messages par jour/u })
const alert = HtmlLocator.role('alert')
const opened = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(SettingsPage, {})
  yield* TestClock.adjust('1 second')
  return play
})

describe('the coach in the settings', () => {
  test.effect('is off at first, and changes with its button alone', () => {
    const { called, layer } = coachOf()
    return Effect.gen(function* () {
      const play = yield* opened
      const frequency = HtmlLocator.role('heading', { name: 'Fréquence', level: 3 })
      yield* play.expect(radio(/^Coupé/u)).toBeChecked()
      yield* play.expect(frequency).toBeAbsent()
      yield* play.expect(Locator.text('Où recevoir les messages\u00A0?')).toBeAbsent()
      yield* play.click(radio(/^Rappels/u))
      yield* play.expect(frequency).toExist()
      // A change leaves the focus where it is
      yield* play.expect(radio(/^Rappels/u)).toBeFocused()
      yield* play.expect(IN_APP).toBeChecked()
      assert.deepStrictEqual(called, [])
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, mode: 'nudge' }])
      yield* play.expect(Locator.and(HtmlLocator.role('status'), SAVED)).toExist()
      yield* play.expect(SAVE).toBeFocused()
      // Gone at the next change
      yield* play.click(radio(/^Coupé/u))
      yield* play.expect(SAVED).toBeAbsent()
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called[1], DEFAULT_PREFS)
    }).pipe(over(layer))
  })

  test.effect('gives back the field that cannot be kept, and why', () => {
    const { called, layer } = coachOf({ mode: 'nudge' })
    return Effect.gen(function* () {
      const play = yield* opened
      const from = HtmlLocator.label('Silence de')
      const to = HtmlLocator.label('Jusqu’à')
      const address = HtmlLocator.label('Adresse de ton serveur ntfy')
      // Ours to say, in French: not the browser's
      yield* play
        .expect(Locator.and(Locator.className('coach-prefs'), Locator.attr('novalidate', '')))
        .toExist()
      yield* play.type(to, '22:00')
      yield* play.click(SAVE)
      yield* play.expect(alert).toHaveText('Choisis deux horaires différents.')
      yield* play.expect(to).toBeFocused()
      yield* play.expect(to).toHaveAttribute('aria-invalid', 'true')
      yield* play.expect(Locator.attr('aria-invalid')).toHaveCount(1)
      yield* play.type(to, '07:00')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(to).toBeFocused()
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
      yield* play.type(from, '')
      yield* play.click(SAVE)
      yield* play.expect(from).toBeFocused()
      yield* play.expect(from).toHaveAttribute('aria-invalid', 'true')
      yield* play.type(from, '21:00')
      yield* play.click(NTFY)
      yield* play.type(address, 'mon-coach')
      yield* play.click(SAVE)
      yield* play.expect(alert).toHaveText('Indique une adresse complète pour ntfy.')
      yield* play.expect(address).toBeFocused()
      yield* play.expect(address).toHaveAttribute('aria-invalid', 'true')
      // An address typed is still there when one comes back to it
      yield* play.type(address, 'https://ntfy.example/mon-coach')
      yield* play.expect(address).toBeFocused()
      yield* play.click(IN_APP)
      yield* play.click(NTFY)
      yield* play.expect(address).toHaveValue('https://ntfy.example/mon-coach')
      assert.deepStrictEqual(called, [])
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [
        {
          mode: 'nudge',
          max_per_day: 2,
          quiet_from: '21:00',
          quiet_to: '07:00',
          way: { kind: 'ntfy', address: 'https://ntfy.example/mon-coach' },
        },
      ])
    }).pipe(over(layer))
  })

  test.effect('shows the address on file, and keeps it', () => {
    const way = { kind: 'ntfy', address: 'https://ntfy.example/mon-coach' } as const
    const { called, layer } = coachOf({ mode: 'nudge', way })
    return Effect.gen(function* () {
      const play = yield* opened
      const address = HtmlLocator.label('Adresse de ton serveur ntfy')
      yield* play.expect(address).toHaveValue(way.address)
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, mode: 'nudge', way }])
    }).pipe(over(layer))
  })

  test.effect('is off whatever else was typed, which stays as it was on file', () => {
    const { called, layer } = coachOf({ mode: 'nudge', max_per_day: 3 })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(HtmlLocator.label('Jusqu’à'), '22:00')
      yield* play.click(radio(/^Coupé/u))
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, max_per_day: 3 }])
    }).pipe(over(layer))
  })

  test.effect('keeps what is changed while it is being saved', () => {
    const { layer } = coachOf({ mode: 'nudge' })
    return Effect.gen(function* () {
      const play = yield* opened
      const to = HtmlLocator.label('Jusqu’à')
      yield* play.type(to, '08:00')
      yield* play.click(SAVE)
      yield* play.type(to, '09:00')
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(to).toHaveValue('09:00')
      yield* play.expect(SAVED).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says what each limit does, and that it is quiet now', () => {
    const { called, layer } = coachOf({ mode: 'drafts' }, { view: { quiet: true } })
    return Effect.gen(function* () {
      const play = yield* opened
      const none = Locator.text('Avec cette limite, aucun message ne sera envoyé.')
      yield* play.expect(Locator.text('Heures calmes en cours.')).toExist()
      yield* play.expect(none).toBeAbsent()
      yield* play.change(MAXIMUM, '0')
      yield* play.expect(none).toExist()
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, mode: 'drafts', max_per_day: 0 }])
    }).pipe(over(layer))
  })

  test.effect.each([
    {
      at: '20:15',
      status: 403,
      says: 'Le message du 7 déc., 20:15 a été refusé (réponse 403).',
    },
    { at: '20:15', status: null, says: 'Le message du 7 déc., 20:15 est resté sans réponse.' },
  ])('says that the last message did not get through: $status', ({ at: clock, status, says }) => {
    const { layer } = coachOf(
      { mode: 'nudge', way: { kind: 'ntfy', address: 'https://ntfy.example/a' } },
      { view: { failed: { at: instantOf(at(clock)), status } } }
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(Locator.text(says)).toExist()
    }).pipe(over(layer))
  })

  test.effect.each([
    { features: ['today'], says: 'Pour une séance concernée par le bilan du matin.' },
    {
      features: ['goals'],
      says: 'Pour un objectif prioritaire en retard ou un bilan du soir à compléter.',
    },
    {
      features: ['today', 'goals'],
      says: 'Pour une séance concernée par le bilan du matin, un objectif prioritaire en retard ou un bilan du soir à compléter.',
    },
  ] as const)('says what it speaks of with $features', ({ features, says }) => {
    const { layer } = coachOf({ mode: 'nudge' }, { features })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(Locator.text('Quand peut-il me prévenir\u00A0?')).toExist()
      yield* play.expect(Locator.text(says)).toExist()
    }).pipe(over(layer))
  })

  test.effect('says when its choices do not load', () => {
    const layer = apiOf({
      Settings: () => Effect.succeed({ theme: 'classic', features: ['goals'] }),
      Coach: () => Effect.fail(new Refused({ status: 400, message: 'coach.json ne se lit pas.' })),
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(alert).toHaveText('Les réglages du coach ne se chargent pas.')
    }).pipe(over(layer))
  })

  test.effect('is not there without the morning nor the goals', () => {
    const { layer } = coachOf({}, { features: ['sleep'] })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(HtmlLocator.role('heading', { name: 'Ton compte' })).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Le coach' })).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('notifications on this device', () => {
  test.effect('are asked for under who relays them, then kept with the button', () => {
    const { called, layer } = coachOf({ mode: 'nudge' })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ON_DEVICE)
      yield* play.expect(NOTICE).toExist()
      // Nothing would take them yet
      yield* play.expect(SAVE).toBeAbsent()
      assert.deepStrictEqual(called, [])
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, ['ask', 'key', ['subscribe', 'the-key'], ['add', HERE]])
      yield* play.expect(Locator.text('Notifications activées sur cet appareil.')).toExist()
      yield* play.expect(STOP).toBeFocused()
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called[4], { ...DEFAULT_PREFS, ...PUSH })

      yield* play.click(STOP)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called.slice(5), [['remove', HERE], 'unsubscribe'])
      yield* play.expect(IN_APP).toBeChecked()
      yield* play.expect(IN_APP).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('refused, the messages stay in the app', () => {
    const { called, layer } = coachOf({ mode: 'nudge' }, { answer: 'denied' })
    return Effect.gen(function* () {
      const play = yield* opened
      const told = Locator.text('Autorisation refusée. Tes messages restent dans l’app.')
      yield* play.click(ON_DEVICE)
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, ['ask'])
      yield* play.expect(told).toExist()
      yield* play.expect(IN_APP).toBeChecked()
      yield* play.expect(IN_APP).toBeFocused()
      // Still true while the way stays
      yield* play.change(MAXIMUM, '3')
      yield* play.expect(told).toExist()
      // Chosen again, they can be asked for again
      yield* play.click(ON_DEVICE)
      yield* play.expect(told).toBeAbsent()
      yield* play.expect(NOTICE).toExist()
    }).pipe(over(layer))
  })

  test.effect('put off, nothing changes', () => {
    const { called, layer } = coachOf({ mode: 'nudge' }, { answer: 'default' })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ON_DEVICE)
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, ['ask'])
      yield* play.expect(NOTICE).toExist()
      yield* play.expect(ON_DEVICE).toBeChecked()
    }).pipe(over(layer))
  })

  test.effect('not made by the browser, its reason is said and the way out is there', () => {
    const { called, layer } = coachOf({ mode: 'nudge' }, { fails: true })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ON_DEVICE)
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, ['ask', 'key', ['subscribe', 'the-key']])
      yield* play.expect(alert).toHaveText('Ce navigateur n’a pas pu.')
      // It can be asked again
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.lengthOf(called, 6)
      yield* play.click(button('Rester dans l’app'))
      yield* play.expect(IN_APP).toBeChecked()
      yield* play.expect(IN_APP).toBeFocused()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('refused here while a phone has them, the choice stays', () => {
    const { called, layer } = coachOf(PUSH, { answer: 'denied', view: { devices: [PHONE] } })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      yield* play.expect(Locator.text('Autorisation refusée.')).toExist()
      yield* play.expect(ON_DEVICE).toBeChecked()
      yield* play.expect(ON_DEVICE).toBeFocused()
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, ['ask', { ...DEFAULT_PREFS, ...PUSH }])
    }).pipe(over(layer))
  })

  test.effect('taken off here while a phone has them, the choice stays', () => {
    const { called, layer } = coachOf(PUSH, {
      browser: BrowserJson.On({ endpoint: HERE }),
      view: { devices: [PHONE, HERE] },
      // Nothing is sent to it any more, whatever the browser does
      fails: true,
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(STOP)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, [['remove', HERE], 'unsubscribe'])
      yield* play.expect(ON_DEVICE).toBeChecked()
      yield* play.expect(ON_DEVICE).toBeFocused()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect(
    'still on in a browser the coach has forgotten, they are to be asked for again',
    () => {
      const { layer } = coachOf(PUSH, { browser: BrowserJson.On({ endpoint: HERE }) })
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(NOTICE).toExist()
        yield* play.expect(STOP).toBeAbsent()
      }).pipe(over(layer))
    }
  )

  test.effect('that no browser has here leave the app, and the phone that has them', () => {
    const { layer } = coachOf(PUSH, {
      browser: BrowserJson.Never(),
      view: { devices: [PHONE] },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play
        .expect(Locator.text('Les notifications ne passent pas ici.', { exact: false }))
        .toExist()
      yield* play.expect(ASK).toBeAbsent()
      yield* play.expect(SAVE).toExist()
      yield* play.click(button('Rester dans l’app'))
      yield* play.expect(IN_APP).toBeChecked()
    }).pipe(over(layer))
  })
})
