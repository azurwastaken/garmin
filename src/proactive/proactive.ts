import {
  Array as Arr,
  Cache,
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Result,
  Schedule,
  Schema,
} from 'effect'
import { Aead, Kdf, KeyAgreement, SecureRandom, Signature } from 'effect/crypto'
import type { HttpClient } from 'effect/http'

import { instantOf } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'
import { Goals } from '../goals/goals.ts'
import { ChangeRefused, jsonFiles, secretFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import { Races } from '../races/races.ts'
import { Settings } from '../settings.ts'
import { Stats } from '../stats.ts'
import { AppRoute } from '../ui/routes.ts'

import { eventsOf, morningEvent } from './events.ts'
import type { CoachEvent, CoachFacts, Reason } from './events.ts'
import {
  claimed,
  closed,
  CoachLogJson,
  dueOf,
  keptOf,
  lastFailure,
  queueOf,
  settled,
  speaks,
} from './log.ts'
import type { CoachLog, Failure, Went } from './log.ts'
import { CoachPrefsJson, DEFAULT_PREFS, DeviceJson, isQuiet, lackingOf } from './prefs.ts'
import type { CoachPrefs, Device } from './prefs.ts'
import { isGone, sendNtfy, sendPush, together } from './send.ts'
import { newPushKey, publicKeyOf, PushKeyJson, ttlOf, vapid } from './web-push.ts'
import type { PushKey } from './web-push.ts'
import { messageOf } from './words.ts'
import type { CoachMessage } from './words.ts'

// The coach that speaks first: what its owner chose, what it said, and its look at the day, every
// quarter of an hour. What leaves, and by which way, is their choice in the settings.

const FILE = 'coach.json'
const LOG = 'proactive-log.json'

const CoachJson = Schema.Struct({
  prefs: CoachPrefsJson,
  // Null: no browser asked for notifications yet
  key: Schema.NullOr(PushKeyJson),
  devices: Schema.Array(DeviceJson),
})
type Kept = typeof CoachJson.Type
const NOTHING: Kept = { prefs: DEFAULT_PREFS, key: null, devices: [] }

export interface CoachView {
  readonly prefs: CoachPrefs
  readonly quiet: boolean
  // The browsers that take the notifications, by their endpoint
  readonly devices: ReadonlyArray<string>
  // The last message, when it did not get through
  readonly failed: Failure | null
}

// The software's public page: a relay asks for a contact, and is told nothing of who runs it
const CONTACT = 'https://github.com/vafanassieff/health'
const SIGNED_FOR_S = 12 * 3600

const Crypto = Layer.mergeAll(
  Aead.layerWebCrypto,
  Kdf.layerWebCrypto,
  KeyAgreement.layerWebCrypto,
  Signature.layerWebCrypto
).pipe(Layer.provideMerge(SecureRandom.layerWebCrypto))

export class Proactive extends Context.Service<
  Proactive,
  {
    readonly view: Effect.Effect<CoachView, Unreadable>
    // Off, no browser is kept: one that was lost is never spoken to again
    readonly save: (prefs: CoachPrefs) => Effect.Effect<void, ChangeRefused | Unreadable>
    // What a browser subscribes with, made the first time it is asked
    readonly pushKey: Effect.Effect<string, ChangeRefused | Unreadable>
    readonly addDevice: (device: Device) => Effect.Effect<void, ChangeRefused | Unreadable>
    readonly removeDevice: (endpoint: string) => Effect.Effect<void, ChangeRefused | Unreadable>
    readonly close: (reason: Reason) => Effect.Effect<void, ChangeRefused | Unreadable>
    // What was said today and still holds; none when a file does not read
    readonly queue: (facts: CoachFacts) => Effect.Effect<ReadonlyArray<CoachMessage>>
    // The calendar's id of the session kept today against the draft's move; null: none
    readonly kept: (facts: CoachFacts) => Effect.Effect<number | null>
    // One look: what is due leaves, once
    readonly look: Effect.Effect<void>
  }
>()('health/Proactive') {
  static readonly layer = Layer.effect(
    Proactive,
    Effect.gen(function* () {
      const kept = yield* secretFiles(CoachJson)
      const logs = yield* jsonFiles(CoachLogJson)
      const settings = yield* Settings
      const stats = yield* Stats
      const goals = yield* Goals
      const races = yield* Races
      const services = yield* Effect.context<
        | Aead.Aead
        | HttpClient.HttpClient
        | Kdf.Kdf
        | KeyAgreement.KeyAgreement
        | SecureRandom.SecureRandom
        | Signature.Signature
      >()

      // One signed name a relay, kept an hour: Apple's asks for no more often
      const named = yield* Cache.make({
        capacity: 8,
        timeToLive: '1 hour',
        lookup: ({ key, relay }: { readonly key: PushKey; readonly relay: string }) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            vapid(key, { aud: relay, exp: Math.floor(at / 1000) + SIGNED_FOR_S, sub: CONTACT })
          ),
      })

      const read = Effect.map(kept.read(FILE), (file) => file ?? NOTHING)
      const readLog = Effect.map(logs.read(LOG), (log) => log ?? [])
      const change = (next: (now: Kept) => Kept) =>
        kept.update(FILE, (file) =>
          Result.succeed({ next: next(file ?? NOTHING), answer: undefined })
        )
      const changeLog = (next: (now: CoachLog) => CoachLog) =>
        logs.update(LOG, (log) => Result.succeed({ next: next(log ?? []), answer: undefined }))

      // Goals that do not read are left out, as on the home: the morning keeps its message
      const goalsOn = (day: string) =>
        goals
          .viewsOn(day)
          .pipe(
            Effect.catch((error) =>
              Effect.as(Effect.logWarning('the coach leaves the goals out', error), null)
            )
          )

      const factsNow = Effect.gen(function* () {
        const { features } = yield* settings.get
        const at = yield* Clock.currentTimeMillis
        const { day } = parisWall(at)
        return {
          at,
          today_on: features.includes('today'),
          morning: yield* stats.morning(day, { strength: features.includes('strength') }),
          goals: features.includes('goals') ? yield* goalsOn(day) : null,
          races: features.includes('races') ? yield* races.list : null,
        }
      })

      // What leaves for an event by the way chosen, and how it went
      const sent = Effect.fnUntraced(function* (event: CoachEvent, now: Kept, at: number) {
        const { devices, key, prefs } = now
        const { act, text, title } = messageOf(event, prefs.mode === 'drafts' ? 'drafts' : 'nudge')
        // A change prepared is applied in the app alone: its message leads to the home, where its button is
        const said = { title, text, href: act.kind === 'link' ? act.href : AppRoute.Home.href() }
        if (prefs.way.kind === 'ntfy') {
          return yield* sendNtfy(said, prefs.way.address)
        }
        if (key === null) {
          return { kind: 'app' } as const
        }
        const ttl_s = ttlOf(event, { prefs, at })
        const went = yield* Effect.forEach(devices, (device) =>
          Effect.gen(function* () {
            const relay = new URL(device.endpoint).origin
            const authorization = yield* Cache.get(named, { key, relay })
            return { device, how: yield* sendPush(said, { device, authorization, ttl_s }) }
          })
        )
        const gone = new Set(
          Arr.flatMap(went, ({ device, how }) => (isGone(how) ? [device.endpoint] : []))
        )
        if (gone.size > 0) {
          yield* change((file) => ({
            ...file,
            devices: Arr.filter(file.devices, ({ endpoint }) => !gone.has(endpoint)),
          }))
        }
        return together(Arr.map(went, ({ how }) => how))
      })

      const look = Effect.gen(function* () {
        const now = yield* read
        if (!speaks(now.prefs, yield* Clock.currentTimeMillis)) {
          return
        }
        const facts = yield* factsNow
        const { at } = facts
        const due = dueOf(eventsOf(facts), { prefs: now.prefs, log: yield* readLog, at })
        if (Option.isNone(due)) {
          return
        }
        const { way } = now.prefs
        const leaves = way.kind === 'ntfy' || (way.kind === 'push' && now.devices.length > 0)
        const said = { at: instantOf(at), reason: due.value.reason }
        // On file before it leaves: a stop from here on loses it, and never sends it twice
        yield* changeLog((log) =>
          claimed(log, { ...said, went: { kind: leaves ? 'sending' : 'app' } })
        )
        if (leaves) {
          const went: Went = yield* sent(due.value, now, at)
          yield* changeLog((log) => settled(log, { at: said.at, went }))
        }
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning('the coach could not look', cause)),
        Effect.provideContext(services)
      )

      return Proactive.of({
        view: Effect.gen(function* () {
          const { devices, prefs } = yield* read
          const { clock } = parisWall(yield* Clock.currentTimeMillis)
          return {
            prefs,
            quiet: isQuiet(prefs, clock),
            devices: Arr.map(devices, ({ endpoint }) => endpoint),
            failed: prefs.way.kind === 'app' ? null : lastFailure(yield* readLog),
          }
        }),
        save: (prefs) =>
          Effect.gen(function* () {
            const lacking = lackingOf(prefs)
            if (lacking !== null) {
              return yield* new ChangeRefused({ message: lacking.message })
            }
            yield* change((file) => ({
              ...file,
              prefs,
              devices: prefs.mode === 'off' ? [] : file.devices,
            }))
          }),
        pushKey: Effect.gen(function* () {
          const made = yield* Effect.orDie(newPushKey)
          const key = yield* kept.update(FILE, (file) => {
            const now = file ?? NOTHING
            const signing = now.key ?? made
            return Result.succeed({ next: { ...now, key: signing }, answer: signing })
          })
          return yield* Effect.orDie(publicKeyOf(key))
        }).pipe(Effect.provideContext(services)),
        addDevice: (device) =>
          change((file) => ({
            ...file,
            devices: [
              ...Arr.filter(file.devices, ({ endpoint }) => endpoint !== device.endpoint),
              device,
            ],
          })),
        removeDevice: (endpoint) =>
          change((file) => ({
            ...file,
            devices: Arr.filter(file.devices, (device) => device.endpoint !== endpoint),
          })),
        close: (reason) => changeLog((log) => closed(log, reason)),
        queue: (facts) =>
          Effect.gen(function* () {
            const { prefs } = yield* read
            const { mode } = prefs
            if (mode === 'off') {
              return []
            }
            const said = queueOf(eventsOf(facts), { prefs, log: yield* readLog, at: facts.at })
            return Arr.map(said, (event) => messageOf(event, mode))
          }).pipe(
            Effect.catch((error) =>
              Effect.as(Effect.logWarning('the day leaves the coach out', error), [])
            )
          ),
        // Files that do not read are told by `queue`, and the advice stands
        kept: (facts) =>
          Effect.gen(function* () {
            const { prefs } = yield* read
            return keptOf(morningEvent(facts), { prefs, log: yield* readLog, at: facts.at })
          }).pipe(Effect.orElseSucceed(() => null)),
        look,
      })
    })
  ).pipe(Layer.provide(Crypto))

  // Looked at every fifteen minutes, first that long after the start: the ingest has read what came by then
  static readonly scheduler = Layer.effectDiscard(
    Effect.flatMap(Proactive, ({ look }) =>
      look.pipe(Effect.schedule(Schedule.spaced('15 minutes')), Effect.forkScoped)
    )
  )
}
