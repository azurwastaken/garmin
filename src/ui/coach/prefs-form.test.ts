// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, TestGlobalEvents } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { at } from '../../day/testing.ts'
import type { Feature } from '../../features.ts'
import { DEFAULT_PREFS } from '../../proactive/prefs.ts'
import type { CoachPrefs } from '../../proactive/prefs.ts'
import type { CoachView } from '../../proactive/proactive.ts'
import { PATHS } from '../kit/icons.ts'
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

// A server with these choices on file, and a browser that gives this answer. `called`: what each was asked, in
// order; `becomes`: what is changed in the browser's own settings meanwhile
const coachOf = (
  prefs: Partial<CoachPrefs> = {},
  options: {
    readonly features?: ReadonlyArray<Feature>
    readonly view?: Partial<CoachView>
    readonly browser?: Browser
    readonly answer?: NotificationPermission
    // The browser fails at whatever it is asked but its question
    readonly fails?: boolean
    // Why the server keeps nothing
    readonly refuses?: string
  } = {}
) => {
  const called: Array<unknown> = []
  const { answer = 'granted', fails = false, features = ['today', 'goals'] } = options
  const { refuses } = options
  let browser = options.browser ?? BrowserJson.Off()
  const becomes = (next: Browser) => {
    browser = next
  }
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
  const keeps = (call: unknown, next: () => CoachView) =>
    Effect.suspend(() => {
      called.push(call)
      if (refuses !== undefined) {
        return Effect.fail(new Refused({ status: 400, message: refuses }))
      }
      view = next()
      return Effect.void
    })
  const failing = Effect.fail(new PushFailed({ message: 'Ce navigateur n’a pas pu.' }))
  const layer = Layer.mergeAll(
    apiOf({
      Settings: () => Effect.succeed({ theme: 'classic', features }),
      // Above it, with « Aujourd’hui » on
      WeatherPlace: () => Effect.succeed(null),
      Coach: () => Effect.sync(() => view).pipe(Effect.delay('100 millis')),
      SaveCoach: (prefs) => keeps(prefs, () => ({ ...view, prefs })).pipe(Effect.delay('1 second')),
      PushKey: () => asked('key', () => 'the-key'),
      AddDevice: ({ endpoint }) =>
        keeps(['add', endpoint], () => ({ ...view, devices: [...view.devices, endpoint] })),
      RemoveDevice: ({ endpoint }) =>
        keeps(['remove', endpoint], () => ({
          ...view,
          devices: Arr.filter(view.devices, (one) => one !== endpoint),
        })),
    }),
    Layer.succeed(PushBrowser, {
      read: Effect.sync(() => browser),
      ask: asked('ask', () => {
        if (answer === 'denied') {
          becomes(BrowserJson.Blocked())
        }
        return answer
      }).pipe(Effect.tap(() => Effect.sleep('500 millis'))),
      subscribe: (key) =>
        Effect.andThen(
          asked(['subscribe', key], () => becomes(BrowserJson.On({ endpoint: HERE }))),
          fails ? failing : Effect.succeed({ endpoint: HERE, keys })
        ),
      unsubscribe: Effect.andThen(
        asked('unsubscribe', () => {}),
        fails ? failing : Effect.void
      ),
    })
  ).pipe(Layer.provideMerge(Layer.merge(TestHost.layer(), TestGlobalEvents.layer)))
  return { becomes, called, layer }
}

const radio = (name: RegExp) => HtmlLocator.role('radio', { name })
const IN_APP = radio(/^Dans l’app/u)
const ON_DEVICE = radio(/^Notifications sur cet appareil/u)
const NTFY = radio(/^Mon serveur ntfy/u)
const button = (name: string) => HtmlLocator.role('button', { name })
const SAVE = button('Enregistrer')
const ASK = button('Demander l’autorisation')
const ON = Locator.text('Notifications activées sur cet appareil.')
const STOP = button('Désactiver les notifications')
const STAY = button('Rester dans l’app')
const NOTICE = HtmlLocator.role('heading', { name: 'Par où passent les alertes\u00A0?', level: 3 })
const BLOCKED = HtmlLocator.role('heading', {
  name: 'Notifications bloquées dans ce navigateur.',
  level: 3,
})
const SAVED = Locator.text('Réglages enregistrés.')
const WHEN = Locator.and(Locator.tag('summary'), Locator.text('Quand peut-il me prévenir\u00A0?'))
const QUIET = Locator.text('Heures calmes en cours.')
const MAXIMUM = HtmlLocator.role('combobox', { name: /^Maximum de messages par jour/u })
const alert = HtmlLocator.role('alert')
const opened = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(SettingsPage, {})
  yield* TestClock.adjust('1 second')
  return play
})

// The page left for another tab and shown again; or never hidden, the site's settings over it
const shownAgain = TestHost.setVisible(false).pipe(
  Effect.andThen(TestHost.setVisible(true)),
  Effect.andThen(TestHost.settle)
)
const inFrontAgain = Effect.andThen(TestGlobalEvents.fire('window', 'focus'), TestHost.settle)

describe('the coach in the settings', () => {
  test.effect('is off at first, and changes with its button alone', () => {
    const { called, layer } = coachOf()
    return Effect.gen(function* () {
      const play = yield* opened
      const form = Locator.className('coach-prefs')
      const frequency = HtmlLocator.role('heading', { name: 'Fréquence', level: 3 })
      assert.deepStrictEqual(
        Arr.map(play.root.all(HtmlLocator.role('heading', { level: 2 })), Locator.textOf),
        [
          'L’apparence',
          'Ce que Health suit pour toi',
          'Météo des sorties',
          'Le coach',
          'Ton compte',
        ]
      )
      yield* play.expect(radio(/^Coupé/u)).toBeChecked()
      yield* play
        .expect(Locator.text('Le coach est coupé. Tu peux toujours ouvrir le bilan du soir.'))
        .toExist()
      // Its first sheet alone, no wider than it reads
      yield* play.expect(form).toHaveAttribute('data-off', 'true')
      yield* play.expect(frequency).toBeAbsent()
      yield* play.expect(Locator.text('Où recevoir les messages\u00A0?')).toBeAbsent()
      yield* play.expect(WHEN).toBeAbsent()
      yield* play.click(radio(/^Rappels/u))
      yield* play
        .expect(Locator.text('Choisis quand et comment le coach peut te prévenir.'))
        .toExist()
      yield* play.expect(form).toHaveAttribute('data-off', false)
      yield* play.expect(frequency).toExist()
      yield* play
        .expect(form)
        .toHaveText(
          /^Le coach.+Fréquence.+Où recevoir les messages.+EnregistrerRetour à ma journée$/u
        )
      yield* play.expect(QUIET).toBeAbsent()
      // A change leaves the focus where it is
      yield* play.expect(radio(/^Rappels/u)).toBeFocused()
      yield* play.expect(IN_APP).toBeChecked()
      // Nobody relays what stays in the app
      yield* play.expect(NOTICE).toBeAbsent()
      assert.deepStrictEqual(called, [])
      yield* play.click(SAVE)
      yield* play.click(SAVE)
      yield* play.expect(SAVE).toHaveAttribute('aria-disabled', 'true')
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, mode: 'nudge' }])
      // Kept, and being read again: never back to what it was meanwhile
      yield* play.expect(radio(/^Rappels/u)).toBeChecked()
      yield* TestClock.adjust('1 second')
      yield* play.expect(Locator.and(HtmlLocator.role('status'), SAVED)).toExist()
      yield* play.expect(SAVE).toBeFocused()
      // Gone at the next change
      yield* play.click(radio(/^Brouillons/u))
      yield* play.expect(SAVED).toBeAbsent()
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      yield* play.click(radio(/^Coupé/u))
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called.slice(1), [{ ...DEFAULT_PREFS, mode: 'drafts' }, DEFAULT_PREFS])
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Retour à ma journée' }))
        .toHaveAttribute('href', '/')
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
      yield* play.expect(address).toBeAbsent()
      yield* play.click(NTFY)
      yield* play
        .expect(
          Locator.text(
            'Choisis une adresse que tu contrôles. Le serveur recevra le contenu des messages.'
          )
        )
        .toExist()
      yield* play.expect(address).toHaveAttribute('placeholder', 'https://ntfy.example/mon-coach')
      yield* play.type(address, 'mon-coach')
      yield* play.click(SAVE)
      yield* play.expect(alert).toHaveText('Indique une adresse complète pour ntfy.')
      yield* play.expect(address).toBeFocused()
      yield* play.expect(address).toHaveAttribute('aria-invalid', 'true')
      // An address typed is still there when one comes back to it
      yield* play.type(address, 'https://ntfy.example/mon-coach')
      yield* play.expect(address).toBeFocused()
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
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

  test.effect('says what each choice does, in order, with its icon', () => {
    const { layer } = coachOf({ mode: 'nudge' })
    return Effect.gen(function* () {
      const play = yield* opened
      const choices = [
        ['bell-off', 'Coupé', 'Aucun message du coach.'],
        ['bell', 'Rappels', 'Le coach te prévient quand une action demande ton attention.'],
        [
          'notebook-pen',
          'Brouillons',
          'Le coach prépare aussi des changements. Tu confirmes chacun d’eux.',
        ],
        [
          'inbox',
          'Dans l’app',
          'Les messages restent dans l’app. Aucun envoi vers un service externe.',
        ],
        [
          'smartphone',
          'Notifications sur cet appareil',
          'Les alertes passent par le service de notification de ton appareil.',
        ],
        ['send', 'Mon serveur ntfy', 'Les messages sont envoyés à l’adresse de ton serveur.'],
      ] as const
      assert.deepStrictEqual(
        Arr.map(play.root.all(Locator.className('coach-option')), Locator.textOf),
        Arr.map(choices, ([, name, about]) => `${name}${about}`)
      )
      for (const [icon, name, about] of choices) {
        const said = Locator.text(`${name}${about}`)
        yield* play.expect(Locator.inside(said, Locator.attr('d', PATHS[icon]))).toExist()
      }
      // The arrows move among the radios of one name, each of them behind its drawn dot. The first
      // group's name is its sheet's title already
      for (const [legend, look, name] of [
        ['Le coach', 'sr-only', 'coach-mode'],
        ['Où recevoir les messages\u00A0?', 'card-title', 'coach-way'],
      ] as const) {
        const group = HtmlLocator.role('group', { name: legend })
        const hidden = Locator.and(Locator.attr('name', name), Locator.className('sr-only'))
        yield* play.expect(Locator.inside(group, hidden)).toHaveCount(3)
        yield* play.expect(Locator.inside(group, Locator.className('coach-dot'))).toHaveCount(3)
        const named = Locator.and(Locator.tag('legend'), Locator.className(look))
        yield* play.expect(Locator.inside(group, named)).toExist()
      }
    }).pipe(over(layer))
  })

  test.effect('shows what is on file, and keeps it', () => {
    const address = 'https://ntfy.example/mon-coach'
    const prefs: CoachPrefs = {
      mode: 'drafts',
      max_per_day: 4,
      quiet_from: '21:30',
      quiet_to: '06:45',
      way: { kind: 'ntfy', address },
    }
    const { called, layer } = coachOf(prefs)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(radio(/^Brouillons/u)).toBeChecked()
      yield* play.expect(MAXIMUM).toHaveValue('4')
      yield* play.expect(NTFY).toBeChecked()
      for (const [label, type, value] of [
        ['Silence de', 'time', '21:30'],
        ['Jusqu’à', 'time', '06:45'],
        ['Adresse de ton serveur ntfy', 'url', address],
      ] as const) {
        const field = HtmlLocator.label(label)
        yield* play.expect(field).toHaveValue(value)
        yield* play.expect(field).toHaveAttribute('type', type)
      }
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [prefs])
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

  test.effect('says what the server refuses, which can be tried again as it was changed', () => {
    const refuses = 'coach.json ne se lit pas.'
    const browser = BrowserJson.On({ endpoint: HERE })
    const { called, layer } = coachOf(PUSH, { browser, refuses, view: { devices: [HERE] } })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(radio(/^Brouillons/u))
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(alert).toHaveText(refuses)
      yield* play.expect(SAVED).toBeAbsent()
      yield* play.expect(SAVE).toBeFocused()
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      const prefs = { ...DEFAULT_PREFS, ...PUSH, mode: 'drafts' }
      assert.deepStrictEqual(called, [prefs, prefs])
      // Nor are the notifications taken off
      yield* play.click(STOP)
      yield* play.expect(alert).toBeAbsent()
      yield* TestClock.adjust('1 second')
      yield* play.expect(alert).toHaveText(refuses)
      yield* play.expect(ON).toExist()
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
      yield* play.expect(QUIET).toExist()
      yield* play
        .expect(Locator.text('Heure de Paris. Les heures calmes peuvent passer minuit.'))
        .toExist()
      assert.deepStrictEqual(
        Arr.map(play.root.all(Locator.inside(MAXIMUM, Locator.tag('option'))), Locator.textOf),
        ['0 · Aucun message', '1', '2', '3', '4', '5']
      )
      yield* play.expect(Locator.attr('value', '0')).toHaveText('0 · Aucun message')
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
      yield* play.expect(WHEN).toExist()
      yield* play.expect(Locator.text(says)).toExist()
      yield* play.expect(Locator.text('Un même rappel ne revient pas dans la journée.')).toExist()
    }).pipe(over(layer))
  })

  test.effect('says when its choices do not load', () => {
    const layer = apiOf({
      Settings: () => Effect.succeed({ theme: 'classic', features: ['goals'] }),
      Coach: () => Effect.fail(new Refused({ status: 400, message: 'coach.json ne se lit pas.' })),
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(HtmlLocator.role('heading', { name: 'Le coach', level: 2 })).toExist()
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
      for (const words of [
        'Avant d’activer',
        'Les notifications chiffrées passent par un service de relais, par exemple celui d’Apple ou de Google. Ce service peut voir quand elles sont envoyées. Leur contenu peut aussi s’afficher sur ton écran verrouillé.',
        'Si tu continues, ton navigateur te demandera ton autorisation. Tu peux aussi garder les messages dans l’app.',
      ]) {
        yield* play.expect(Locator.text(words)).toExist()
      }
      // Nothing would take them yet
      yield* play.expect(SAVE).toBeAbsent()
      assert.deepStrictEqual(called, [])
      yield* play.click(ASK)
      yield* play.click(ASK)
      yield* play.expect(ASK).toHaveAttribute('aria-disabled', 'true')
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, ['ask', 'key', ['subscribe', 'the-key'], ['add', HERE]])
      yield* play.expect(ON).toExist()
      yield* play.expect(STOP).toBeFocused()
      // Still on after a look at another way
      yield* play.click(IN_APP)
      yield* play.click(ON_DEVICE)
      yield* play.expect(ON).toExist()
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
      // Still true while the way stays, and read again
      yield* play.change(MAXIMUM, '3')
      yield* shownAgain
      yield* play.expect(told).toExist()
      // Chosen again, the browser would not even ask
      yield* play.click(ON_DEVICE)
      yield* play.expect(Locator.text('Autorisation refusée.')).toBeAbsent()
      yield* play.expect(NOTICE).toBeAbsent()
      yield* play.expect(BLOCKED).toExist()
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
      yield* play.change(MAXIMUM, '3')
      yield* play.click(ON_DEVICE)
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, ['ask', 'key', ['subscribe', 'the-key']])
      yield* play.expect(alert).toHaveText('Ce navigateur n’a pas pu.')
      // It can be asked again
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.lengthOf(called, 6)
      yield* play.click(STAY)
      yield* play.expect(IN_APP).toBeChecked()
      yield* play.expect(IN_APP).toBeFocused()
      yield* play.expect(alert).toBeAbsent()
      // Chosen, and nothing more: it is kept with its own button
      yield* TestClock.adjust('2 seconds')
      assert.lengthOf(called, 6)
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called[6], { ...DEFAULT_PREFS, mode: 'nudge', max_per_day: 3 })
    }).pipe(over(layer))
  })

  test.effect('refused here while a phone has them, the choice stays', () => {
    const { becomes, called, layer } = coachOf(PUSH, {
      answer: 'denied',
      view: { devices: [PHONE] },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      // Alone: the messages do not stay in the app
      yield* play.expect(Locator.text('Autorisation refusée.', { exact: true })).toExist()
      yield* play.expect(ON_DEVICE).toBeChecked()
      yield* play.expect(ON_DEVICE).toBeFocused()
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, ['ask', { ...DEFAULT_PREFS, ...PUSH }])
      // Allowed since in the site's settings, it is no longer refused
      becomes(BrowserJson.Off())
      yield* shownAgain
      yield* play.expect(Locator.text('Autorisation refusée.')).toBeAbsent()
      yield* play.expect(NOTICE).toExist()
    }).pipe(over(layer))
  })

  test.effect('blocked here already, say how to allow them, and ask for nothing', () => {
    const { called, layer } = coachOf({ mode: 'nudge' }, { browser: BrowserJson.Blocked() })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(BLOCKED).toBeAbsent()
      yield* play.click(ON_DEVICE)
      yield* play.expect(BLOCKED).toExist()
      // In the place of who relays them: under the ways, over what ends the form. Nothing would take them
      yield* play
        .expect(Locator.className('coach-prefs'))
        .toHaveText(
          /à l’adresse de ton serveur\.Notifications bloquées dans ce navigateur\.Pour les recevoir ici, autorise les notifications dans les réglages du site\.Rester dans l’appRetour à ma journée$/u
        )
      // The other ways can still be chosen
      yield* play.click(NTFY)
      yield* play.expect(NTFY).toBeChecked()
      yield* play.expect(BLOCKED).toBeAbsent()
      yield* play.click(ON_DEVICE)
      yield* play.click(STAY)
      yield* play.expect(IN_APP).toBeChecked()
      yield* play.expect(IN_APP).toBeFocused()
      // Chosen, and nothing more: it is kept with its own button
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [])
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, mode: 'nudge' }])
    }).pipe(over(layer))
  })

  test.effect('blocked here while a phone has them, change nothing by themselves', () => {
    const { called, layer } = coachOf(PUSH, {
      browser: BrowserJson.Blocked(),
      view: { devices: [PHONE] },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(BLOCKED).toExist()
      yield* play.expect(ON_DEVICE).toBeChecked()
      yield* play.change(MAXIMUM, '3')
      assert.deepStrictEqual(called, [])
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, ...PUSH, max_per_day: 3 }])
    }).pipe(over(layer))
  })

  test.effect.each([
    { back: 'its tab', comes: shownAgain },
    { back: 'its window', comes: inFrontAgain },
  ])('allowed since in the site’s settings, can be asked for once back on $back', ({ comes }) => {
    const { becomes, called, layer } = coachOf(
      { mode: 'nudge' },
      { browser: BrowserJson.Blocked() }
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ON_DEVICE)
      yield* play.focus(STAY)
      becomes(BrowserJson.Off())
      yield* play.expect(BLOCKED).toExist()
      yield* comes
      yield* play.expect(BLOCKED).toBeAbsent()
      yield* play.expect(NOTICE).toExist()
      // The way out is the same, and not the button that is now before it
      yield* play.expect(STAY).toBeFocused()
      // By their own button alone, however often it is come back to, and nothing is kept
      yield* comes
      yield* play.expect(ON_DEVICE).toBeChecked()
      assert.deepStrictEqual(called, [])
    }).pipe(over(layer))
  })

  test.effect(
    'blocked since in the site’s settings, say so once back, and the choice stays',
    () => {
      const { becomes, called, layer } = coachOf(PUSH, {
        browser: BrowserJson.On({ endpoint: HERE }),
        view: { devices: [HERE, PHONE] },
      })
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(ON).toExist()
        becomes(BrowserJson.Blocked())
        // Nothing is read on the way out
        yield* TestHost.setVisible(false)
        yield* TestHost.settle
        yield* play.expect(ON).toExist()
        yield* shownAgain
        yield* play.expect(BLOCKED).toExist()
        yield* play.expect(ON).toBeAbsent()
        yield* play.expect(ON_DEVICE).toBeChecked()
        assert.deepStrictEqual(called, [])
      }).pipe(over(layer))
    }
  )

  test.effect('are not read again over the browser’s own question', () => {
    const { called, layer } = coachOf({ mode: 'nudge' })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ON_DEVICE)
      yield* play.click(ASK)
      yield* inFrontAgain
      yield* play.expect(ASK).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(ASK)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(called, ['ask', 'key', ['subscribe', 'the-key'], ['add', HERE]])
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

  test.effect('that no browser takes never keep the coach from being turned off', () => {
    const { called, layer } = coachOf(PUSH)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(SAVE).toBeAbsent()
      yield* play.click(radio(/^Coupé/u))
      yield* play.click(SAVE)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ ...DEFAULT_PREFS, way: PUSH.way }])
    }).pipe(over(layer))
  })

  test.effect('that no browser has here leave the app, and the phone that has them', () => {
    const { layer } = coachOf(PUSH, { browser: BrowserJson.Never(), view: { devices: [PHONE] } })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play
        .expect(
          Locator.text(
            'Les notifications ne passent pas ici. Sur iPhone, elles passent par Health ajouté à l’écran d’accueil depuis Safari.'
          )
        )
        .toExist()
      yield* play.expect(ASK).toBeAbsent()
      yield* play.expect(SAVE).toExist()
      yield* play.click(STAY)
      yield* play.expect(IN_APP).toBeChecked()
    }).pipe(over(layer))
  })
})
