import { Context, Effect, Schema } from 'effect'
import { UiSchema } from 'effect/ui'

import { DeviceJson } from '../../proactive/prefs.ts'
import type { Device } from '../../proactive/prefs.ts'

// What the settings ask of the browser for the coach's notifications, which public/sw.js shows. A reference
// whose default is the browser itself, as strength/device.ts; a test provides its own.

// Never: it takes none here (an iPhone's page out of its home screen, the iPhone app, a page without https).
// Refused: asked just now, it was told no. Blocked: told no before, or in its settings, it would not even ask
export const BrowserJson = UiSchema.TaggedEnum({
  Unread: {},
  Never: {},
  Off: {},
  Asking: {},
  Refused: {},
  Blocked: {},
  On: { endpoint: Schema.String },
})
export type Browser = typeof BrowserJson.Type

export class PushFailed extends Schema.TaggedError<PushFailed>()('PushFailed', {
  message: Schema.String,
}) {}

const failed = () =>
  new PushFailed({ message: 'Ce navigateur n’a pas pu activer les notifications.' })

// Each step may be refused by the browser
const step = <A>(call: () => Promise<A>) => Effect.tryPromise({ try: call, catch: failed })

export interface PushBrowserService {
  readonly read: Effect.Effect<Browser>
  // The browser's own question, which it takes from a tap alone
  readonly ask: Effect.Effect<NotificationPermission, PushFailed>
  readonly subscribe: (key: string) => Effect.Effect<Device, PushFailed>
  readonly unsubscribe: Effect.Effect<void, PushFailed>
}

const canPush = () => 'PushManager' in globalThis && 'Notification' in globalThis

const current = Effect.gen(function* () {
  const registration = yield* step(() => navigator.serviceWorker.getRegistration())
  return registration === undefined
    ? null
    : yield* step(() => registration.pushManager.getSubscription())
})

const unsubscribe = Effect.gen(function* () {
  const made = yield* current
  if (made !== null) {
    yield* step(() => made.unsubscribe())
  }
})

const browser = (): PushBrowserService => ({
  read: Effect.gen(function* () {
    if (!canPush()) {
      return BrowserJson.Never()
    }
    const made = yield* current
    if (Notification.permission === 'denied') {
      return BrowserJson.Blocked()
    }
    return made === null ? BrowserJson.Off() : BrowserJson.On({ endpoint: made.endpoint })
  }).pipe(Effect.orElseSucceed(() => BrowserJson.Never())),
  ask: step(() => Notification.requestPermission()),
  subscribe: (key) =>
    Effect.gen(function* () {
      yield* step(() => navigator.serviceWorker.register('/sw.js'))
      const { pushManager } = yield* step(() => navigator.serviceWorker.ready)
      // One made with an older key of the server would be refused
      yield* unsubscribe
      const made = yield* step(() =>
        pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      )
      return yield* Schema.decodeUnknownEffect(DeviceJson)(made.toJSON()).pipe(
        Effect.mapError(failed)
      )
    }),
  unsubscribe,
})

export const PushBrowser = Context.Reference<PushBrowserService>('health/ui/coach/PushBrowser', {
  defaultValue: browser,
})
