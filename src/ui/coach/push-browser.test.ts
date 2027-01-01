import { afterEach, assert, describe, it as test, vi } from '@effect/vitest'
import { Effect, Record as Rec } from 'effect'

import { BrowserJson, PushBrowser } from './push-browser.ts'

// The browser's own calls, faked one by one: what the settings read of them, what they ask, in which
// order, and what is said when one of them is refused. Then the worker that shows each notification

const ENDPOINT = 'https://relay.example/here'

type Call = 'getRegistration' | 'register' | 'requestPermission' | 'subscribe' | 'unsubscribe'

interface Had {
  // A subscription, from another day
  readonly made: boolean
  // Blocked in its settings, or refused on another day
  readonly blocked?: boolean
  // An iPhone's page out of its home screen has the workers alone; a page without https, none
  readonly lacks?: 'Notification' | 'PushManager' | 'serviceWorker'
  // The call it says no to, or a subscription without its keys
  readonly refuses?: Call | 'keys'
}

// A browser with these. `called`: what it was asked, in order
const browserOf = ({ blocked = false, lacks, made, refuses }: Had) => {
  const called: Array<unknown> = []
  let registered = made
  const answer = <A>(call: Call, value: A, ...said: ReadonlyArray<unknown>) => {
    called.push([call, ...said])
    return call === refuses ? Promise.reject(new Error(call)) : Promise.resolve(value)
  }
  const subscription = {
    endpoint: ENDPOINT,
    toJSON: () => ({
      endpoint: ENDPOINT,
      expirationTime: null,
      keys: refuses === 'keys' ? {} : { p256dh: '0000', auth: '1111' },
    }),
    unsubscribe: () => answer('unsubscribe', true),
  }
  const registration = {
    pushManager: {
      getSubscription: () => Promise.resolve(made ? subscription : null),
      subscribe: (options: unknown) => answer('subscribe', subscription, options),
    },
  }
  const own = {
    PushManager: {},
    Notification: {
      permission: blocked ? 'denied' : 'default',
      requestPermission: () => answer('requestPermission', 'granted'),
    },
  }
  for (const [name, value] of Rec.toEntries(own)) {
    if (name !== lacks) {
      vi.stubGlobal(name, value)
    }
  }
  const serviceWorker = {
    ready: Promise.resolve(registration),
    getRegistration: () => answer('getRegistration', registered ? registration : undefined),
    register: (script: unknown) => {
      registered = true
      return answer('register', registration, script)
    },
  }
  vi.stubGlobal('navigator', lacks === 'serviceWorker' ? {} : { serviceWorker })
  return called
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('this browser', () => {
  test.effect.each([
    { made: true, is: BrowserJson.On({ endpoint: ENDPOINT }) },
    { made: false, is: BrowserJson.Off() },
    // Whatever it kept, it shows none
    { made: true, blocked: true, is: BrowserJson.Blocked() },
    { made: false, blocked: true, is: BrowserJson.Blocked() },
    { made: false, lacks: 'PushManager', is: BrowserJson.Never() },
    { made: false, lacks: 'Notification', is: BrowserJson.Never() },
    { made: false, lacks: 'serviceWorker', is: BrowserJson.Never() },
    { made: true, refuses: 'getRegistration', is: BrowserJson.Never() },
    // Nothing to allow where none can pass
    { made: false, blocked: true, lacks: 'serviceWorker', is: BrowserJson.Never() },
  ] as const)(
    'is $is._tag: made $made, blocked $blocked, lacks $lacks, refuses $refuses',
    ({ is, ...had }) =>
      Effect.gen(function* () {
        const called = browserOf(had)
        const { read } = yield* PushBrowser
        assert.deepStrictEqual(yield* read, is)
        // Read, never asked
        assert.notDeepInclude(called, ['requestPermission'])
      })
  )

  test.effect.each([
    { made: false, off: [] },
    // One made with an older key would be refused
    { made: true, off: [['unsubscribe']] },
  ])('subscribes with the server’s key, over an older one: $made', ({ made, off }) =>
    Effect.gen(function* () {
      const called = browserOf({ made })
      const { ask, subscribe } = yield* PushBrowser
      assert.strictEqual(yield* ask, 'granted')
      assert.deepStrictEqual(yield* subscribe('the-key'), {
        endpoint: ENDPOINT,
        keys: { p256dh: Uint8Array.of(211, 77, 52), auth: Uint8Array.of(215, 93, 117) },
      })
      assert.deepStrictEqual(called, [
        ['requestPermission'],
        ['register', '/sw.js'],
        ['getRegistration'],
        ...off,
        ['subscribe', { userVisibleOnly: true, applicationServerKey: 'the-key' }],
      ])
    })
  )

  test.effect('lets go of its own', () =>
    Effect.gen(function* () {
      const called = browserOf({ made: true })
      const { unsubscribe } = yield* PushBrowser
      yield* unsubscribe
      assert.deepStrictEqual(called, [['getRegistration'], ['unsubscribe']])
    })
  )

  test.effect.each(['register', 'unsubscribe', 'subscribe', 'keys'] as const)(
    'says that it could not, whatever it refuses: %s',
    (refuses) =>
      Effect.gen(function* () {
        browserOf({ made: true, refuses })
        const { subscribe } = yield* PushBrowser
        const { message } = yield* Effect.flip(subscribe('the-key'))
        assert.strictEqual(message, 'Ce navigateur n’a pas pu activer les notifications.')
      })
  )
})

test.effect('the worker shows each notification, and opens its page', () =>
  Effect.gen(function* () {
    const listeners = new Map<string, (event: unknown) => void>()
    const showNotification = vi.fn(() => 'shown')
    const openWindow = vi.fn(() => 'opened')
    const close = vi.fn()
    vi.stubGlobal('self', {
      addEventListener: (event: string, listener: (event: unknown) => void) =>
        listeners.set(event, listener),
      registration: { showNotification },
      clients: { openWindow },
    })
    // As the browser loads it: no import knows it
    const worker = new URL('../../../public/sw.js', import.meta.url).href
    yield* Effect.promise(() => import(/* @vite-ignore */ worker))

    const waitUntil = vi.fn()
    const said = { title: 'Bilan du soir', text: 'Il te reste deux actions.', href: '/?bilan=x' }
    listeners.get('push')?.({ data: { json: () => said }, waitUntil })
    listeners.get('notificationclick')?.({ notification: { data: said.href, close }, waitUntil })
    assert.deepStrictEqual(showNotification.mock.calls, [
      [said.title, { body: said.text, data: said.href, icon: '/icon-192.png', lang: 'fr' }],
    ])
    assert.deepStrictEqual(openWindow.mock.calls, [[said.href]])
    assert.strictEqual(close.mock.calls.length, 1)
    // The browser keeps the worker until both are done
    assert.deepStrictEqual(waitUntil.mock.calls, [['shown'], ['opened']])
  })
)
