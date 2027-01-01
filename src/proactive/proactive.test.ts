import * as NodeServices from '@effect/platform-node/NodeServices'
import { describe, expect, it as test } from '@effect/vitest'
import {
  Array as Arr,
  Cause,
  Config,
  ConfigProvider,
  Effect,
  Fiber,
  FileSystem,
  Latch,
  Layer,
  Logger,
  Option,
  Path,
  Result,
  Schema,
  String as Str,
} from 'effect'
import { Aead, Kdf, KeyAgreement, SecureRandom } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientResponse } from 'effect/http'
import type { HttpClientRequest } from 'effect/http'
import { TestClock } from 'effect/testing'

import { over } from '../../test/over.ts'
import { at, DAY, dayInput, raceOn, readings, session } from '../day/testing.ts'
import { addDays } from '../days.ts'
import type { Feature } from '../features.ts'
import { Goals } from '../goals/goals.ts'
import { goalViews } from '../goals/plans.ts'
import { knownOn, pianoGoal } from '../goals/testing.ts'
import { Unreadable } from '../json-files.ts'
import type { Morning } from '../morning/morning.ts'
import { Races } from '../races/races.ts'
import type { ListedRace } from '../races/races.ts'
import { Settings } from '../settings.ts'
import { Stats } from '../stats.ts'

import { CoachLogJson } from './log.ts'
import { DEFAULT_PREFS } from './prefs.ts'
import type { CoachPrefs, Device, Way } from './prefs.ts'
import { Proactive } from './proactive.ts'

// The coach over a fake server and a folder of its own, « Jouer » left to tick on Monday the 7th of
// December 2026. Nothing here ever leaves the machine

const FACTS = {
  ...dayInput({ clock: '20:04' }),
  goals: goalViews([pianoGoal()], () => knownOn(DAY)),
}
// Red, and tomorrow is free for its hard session
const RED = dayInput({
  clock: '08:00',
  readings: readings({ hrv: 31, resting_hr: 62 }),
  planned: [session('Seuil', { kind: 'quality', minutes: 50 })],
}).morning

type Answer = (
  request: HttpClientRequest.HttpClientRequest
) => Effect.Effect<number, HttpClientError.HttpClientError>
const status =
  (code: number): Answer =>
  () =>
    Effect.succeed(code)
const silent: Answer = () => Effect.never
const down: Answer = (request) =>
  Effect.fail(
    new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request }) })
  )

interface Sent {
  readonly url: string
  readonly method: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array
  readonly redirect: string | undefined
}

interface Day {
  readonly features?: ReadonlyArray<Feature>
  readonly morning?: Morning
  // Null: goals.json does not read
  readonly goals?: typeof FACTS.goals | null
  readonly races?: ReadonlyArray<ListedRace>
}

// asked: what the server was sent, `reached` open from its first call on; mornings: each one read; logged:
// what this app's own log says
const coachOver = (
  answer: Answer,
  {
    features = ['today', 'goals', 'races'],
    goals = FACTS.goals,
    morning = FACTS.morning,
    races = [],
  }: Day = {}
) => {
  const asked: Array<Sent> = []
  const logged: Array<string> = []
  const logger = Logger.make(({ cause, message }) => {
    logged.push(`${String(message)} ${Cause.pretty(cause)}`)
  })
  const reached = Latch.makeUnsafe()
  const mornings: Array<{ readonly day: string; readonly strength: boolean | undefined }> = []
  // A part that is off is never read
  const inPart = <A, E>(feature: Feature, read: Effect.Effect<A, E>) =>
    Arr.contains(features, feature) ? read : Effect.die(`${feature} is off`)
  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const init = yield* Effect.serviceOption(FetchHttpClient.RequestInit)
      const redirect = Option.getOrUndefined(init)?.redirect
      const { body, headers, method } = request
      asked.push({
        url: url.href,
        method,
        headers: { ...headers },
        body: body._tag === 'Uint8Array' ? Uint8Array.from(body.body) : new Uint8Array(),
        redirect,
      })
      yield* reached.open
      const code = yield* answer(request)
      // As fetch does: told to refuse a redirect, it throws and its status is lost
      if (redirect === 'error' && code >= 300 && code < 400) {
        yield* down(request)
      }
      return HttpClientResponse.fromWeb(request, new Response(null, { status: code }))
    })
  )
  const config = Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* Effect.orDie(fs.makeTempDirectoryScoped({ prefix: 'coach-' }))
      return ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          DATA_DIR: path.join(directory, 'data'),
          PASSWORD_PATH: path.join(directory, 'session', 'password'),
        })
      )
    })
  )
  const layer = Proactive.layer.pipe(
    Layer.provide([
      Layer.mock(Stats, {
        morning: (day, options) =>
          Effect.sync(() => {
            mornings.push({ day, strength: options?.strength })
            return morning
          }),
      }),
      Layer.mock(Goals, {
        viewsOn: () =>
          inPart(
            'goals',
            goals === null
              ? Effect.fail(new Unreadable({ message: 'Le fichier goals.json ne se lit pas.' }))
              : Effect.succeed(goals)
          ),
      }),
      Layer.mock(Races, { list: inPart('races', Effect.succeed(races)) }),
      Layer.mock(Settings, { get: Effect.succeed({ theme: 'refuge' as const, features }) }),
      Layer.succeed(HttpClient.HttpClient, client),
    ]),
    Layer.provideMerge(config),
    Layer.provideMerge(
      Layer.mergeAll(Aead.layerWebCrypto, Kdf.layerWebCrypto, KeyAgreement.layerWebCrypto)
    ),
    Layer.provideMerge(SecureRandom.layerWebCrypto),
    Layer.provideMerge(NodeServices.layer),
    Layer.provideMerge(Logger.layer([logger]))
  )
  return { asked, logged, reached, mornings, layer }
}

const APP: Way = { kind: 'app' }
const PUSH: Way = { kind: 'push' }
const NTFY: Way = { kind: 'ntfy', address: 'https://ntfy.example/mon-coach' }
const chosen = (way: Way, extra: Partial<CoachPrefs> = {}): CoachPrefs => ({
  ...DEFAULT_PREFS,
  mode: 'nudge',
  way,
  ...extra,
})

// Its two files: the choices beside the password, the log in data/
const fileOf = (which: 'choices' | 'log') =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    return which === 'log'
      ? path.join(yield* Config.String('DATA_DIR'), 'proactive-log.json')
      : path.join(path.dirname(yield* Config.String('PASSWORD_PATH')), 'coach.json')
  })
const written = (which: 'choices' | 'log', text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const file = yield* fileOf(which)
    yield* fs.makeDirectory(path.dirname(file), { recursive: true })
    yield* fs.writeFileString(file, text)
  })
const textOf = (which: 'choices' | 'log') =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const file = yield* fileOf(which)
    return (yield* fs.exists(file)) ? yield* fs.readFileString(file) : null
  })
const decodeLog = Schema.decodeEffect(Schema.fromJsonString(CoachLogJson))
const wentOf = Effect.gen(function* () {
  const log = yield* decodeLog((yield* textOf('log')) ?? '[]')
  return Arr.map(log, ({ reason, went }) => ({ reason, ...went }))
})

const setAt = (clock: string) => TestClock.setTime(at(clock))
const looksAt = (clock: string) =>
  Effect.gen(function* () {
    yield* setAt(clock)
    yield* Proactive.use((coach) => coach.look)
  })
// The way chosen, a look at 20:04 and the next one a quarter of an hour later
const lookedBy = (way: Way) =>
  Effect.gen(function* () {
    const coach = yield* Proactive
    yield* coach.save(chosen(way))
    yield* looksAt('20:04')
    yield* looksAt('20:19')
    return coach
  })
const TEXT = 'Il te reste «\u00A0Jouer\u00A0» à cocher aujourd’hui.'

describe('in the app alone', () => {
  test.effect('it is said on the home page, and nothing leaves', () => {
    const { asked, layer } = coachOver(status(200))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.save(chosen(APP))
      expect(yield* coach.queue(FACTS)).toStrictEqual([])
      yield* looksAt('20:04')
      expect(yield* coach.queue(FACTS)).toMatchObject([{ reason: 'evening', text: TEXT }])
      expect(yield* wentOf).toStrictEqual([{ reason: 'evening', kind: 'app' }])
      yield* coach.close({ reason: 'evening' })
      expect(yield* coach.queue(FACTS)).toStrictEqual([])
      yield* looksAt('20:19')
      expect(yield* wentOf).toHaveLength(1)
      expect(asked).toStrictEqual([])
    }).pipe(over(layer))
  })

  test.effect('as are notifications no browser takes', () => {
    const { asked, layer } = coachOver(status(201))
    return Effect.gen(function* () {
      // One asked for the key, and was taken off since
      yield* Proactive.use((coach) => coach.pushKey)
      yield* lookedBy(PUSH)
      expect(yield* wentOf).toStrictEqual([{ reason: 'evening', kind: 'app' }])
      expect(asked).toStrictEqual([])
    }).pipe(over(layer))
  })

  test.effect('the day is read only while it may speak, and its own log too', () => {
    const { logged, mornings, layer } = coachOver(status(200))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      // Which would say that it does not read
      yield* written('log', 'cut sho')
      yield* looksAt('20:04')
      yield* coach.save(chosen(APP, { max_per_day: 0 }))
      yield* looksAt('20:19')
      yield* coach.save(chosen(APP))
      yield* looksAt('22:00')
      expect(mornings).toStrictEqual([])
      expect(logged).toStrictEqual([])
      yield* looksAt('21:59')
      expect(mornings).toHaveLength(1)
    }).pipe(over(layer))
  })

  test.effect.each([
    { features: ['today', 'strength'] as const, clock: '08:00', reasons: ['morning'] },
    { features: ['today', 'races'] as const, clock: '08:00', reasons: [] },
    { features: ['goals'] as const, clock: '08:00', reasons: [] },
    { features: ['goals'] as const, clock: '20:04', reasons: ['evening'] },
  ])('a part that is off is not read: $features at $clock', ({ features, clock, reasons }) => {
    // Red, and the day of a race: only the part « Courses » knows it
    const { mornings, layer } = coachOver(status(200), {
      features,
      morning: RED,
      races: [raceOn(DAY)],
    })
    return Effect.gen(function* () {
      yield* Proactive.use((coach) => coach.save(chosen(APP)))
      yield* looksAt(clock)
      expect(Arr.map(yield* wentOf, ({ reason }) => reason)).toStrictEqual(reasons)
      expect(mornings).toStrictEqual([{ day: DAY, strength: Arr.contains(features, 'strength') }])
    }).pipe(over(layer))
  })

  test.effect('goals that do not read leave the morning its message', () => {
    const { logged, layer } = coachOver(status(200), { morning: RED, goals: null })
    return Effect.gen(function* () {
      yield* Proactive.use((coach) => coach.save(chosen(APP)))
      yield* looksAt('08:00')
      expect(yield* wentOf).toStrictEqual([{ reason: 'morning', kind: 'app' }])
      expect(logged).toStrictEqual([expect.stringContaining('goals.json ne se lit pas')])
    }).pipe(over(layer))
  })
})

describe('to an ntfy server', () => {
  test.effect('go its words once, and nothing else', () => {
    const { asked, layer } = coachOver(status(200))
    return Effect.gen(function* () {
      const { view } = yield* lookedBy(NTFY)
      const body = `{"topic":"mon-coach","title":"Bilan du soir","message":"${TEXT}"}`
      const bytes = new TextEncoder().encode(body)
      expect(asked).toStrictEqual([
        {
          url: 'https://ntfy.example/',
          method: 'POST',
          headers: { 'content-type': 'application/json', 'content-length': `${bytes.length}` },
          body: bytes,
          redirect: 'manual',
        },
      ])
      // Never a word of it, nor where it went
      expect(yield* textOf('log')).toBe(
        '[{"at":"2026-12-07T19:04:00.000Z","reason":"evening","went":{"kind":"accepted"},"closed":false}]\n'
      )
      expect(yield* view).toMatchObject({ failed: null })
    }).pipe(over(layer))
  })

  test.effect.each([
    { name: 'refused', answer: status(403), code: 403 },
    { name: 'sent elsewhere', answer: status(302), code: 302 },
    { name: 'without an answer', answer: down, code: null },
  ])('$name, it is not tried again, and the settings say so', ({ answer, code }) => {
    const { asked, logged, layer } = coachOver(answer)
    return Effect.gen(function* () {
      const coach = yield* lookedBy(NTFY)
      expect(asked).toHaveLength(1)
      expect(yield* wentOf).toStrictEqual([{ reason: 'evening', kind: 'failed', status: code }])
      const failed = { at: '2026-12-07T19:04:00.000Z', status: code }
      expect(yield* coach.view).toMatchObject({ failed })
      expect(yield* coach.queue(FACTS)).toHaveLength(1)
      // The app has no server to blame
      yield* coach.save(chosen(APP))
      expect(yield* coach.view).toMatchObject({ failed: null })
      // And nothing of it is in the app's own log: an address there could hold a login
      expect(logged).toStrictEqual([])
    }).pipe(over(layer))
  })

  test.effect('ten seconds are waited for, no more', () => {
    const { reached, layer } = coachOver(silent)
    return Effect.gen(function* () {
      yield* Proactive.use((coach) => coach.save(chosen(NTFY)))
      const look = yield* Effect.forkChild(looksAt('20:04'))
      yield* reached.await
      yield* TestClock.adjust('9 seconds')
      expect(yield* wentOf).toStrictEqual([{ reason: 'evening', kind: 'sending' }])
      yield* TestClock.adjust('1 second')
      yield* Fiber.join(look)
      expect(yield* wentOf).toStrictEqual([{ reason: 'evening', kind: 'failed', status: null }])
    }).pipe(over(layer))
  })

  test.effect('stopped before the answer, it is never sent twice', () => {
    const { asked, reached, layer } = coachOver(silent)
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.save(chosen(NTFY))
      const look = yield* Effect.forkChild(looksAt('20:04'))
      yield* reached.await
      yield* Fiber.interrupt(look)
      yield* looksAt('20:19')
      expect(asked).toHaveLength(1)
      expect(yield* wentOf).toStrictEqual([{ reason: 'evening', kind: 'sending' }])
      // Its fate is unknown: nothing is said of it
      expect(yield* coach.view).toMatchObject({ failed: null })
    }).pipe(over(layer))
  })
})

const AUTH = Uint8Array.from({ length: 16 }, (_, index) => index)

// A browser that takes the notifications, and what it reads of one: RFC 8291 from its own side
const browserAt = Effect.fnUntraced(function* (endpoint: string) {
  const agreement = yield* KeyAgreement.KeyAgreement
  const kdf = yield* Kdf.Kdf
  const aead = yield* Aead.Aead
  const { privateKey, publicKey } = yield* agreement.generateKeyPair(KeyAgreement.ecdhP256)
  const p256dh = yield* KeyAgreement.toBytes(publicKey)
  const device: Device = { endpoint, keys: { p256dh, auth: AUTH } }
  const named = (text: string) => new TextEncoder().encode(`${text}\0`)
  const opened = Effect.fnUntraced(function* ({ body }: Sent) {
    const salt = body.slice(0, 16)
    const theirs = body.slice(21, 86)
    const shared = yield* agreement.deriveSharedSecret(
      privateKey,
      yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, theirs)
    )
    const secret = yield* kdf.derive(Kdf.hkdfSha256, shared, {
      salt: AUTH,
      info: Uint8Array.from([...named('WebPush: info'), ...p256dh, ...theirs]),
      length: 32,
    })
    const key = yield* kdf.derive(Kdf.hkdfSha256, secret, {
      salt,
      info: named('Content-Encoding: aes128gcm'),
      length: 16,
    })
    const nonce = yield* kdf.derive(Kdf.hkdfSha256, secret, {
      salt,
      info: named('Content-Encoding: nonce'),
      length: 12,
    })
    const plain = yield* aead.decrypt(yield* Aead.key(Aead.aes128Gcm, key), body.slice(86), {
      nonce,
    })
    // The last octet says that it is the last record
    return Str.trimEnd(new TextDecoder().decode(plain.slice(0, -1)))
  })
  return { device, opened }
})

// What a relay reads of the one who sends: RFC 8292's token, its header and its claims, and the key that
// signed it
const signedOf = ({ headers }: Sent) => {
  const [, header = '', claims = '', key = ''] =
    /^vapid t=([^.]+)\.([^.]+)\.[^,]+, k=(.+)$/u.exec(headers.authorization ?? '') ?? []
  const read = (part: string) => Result.getOrThrow(Base64Url.decodeString(part))
  return { header: read(header), claims: read(claims), key }
}

describe('by a browser’s notifications', () => {
  test.effect('each browser has its own, sealed, one length for all', () => {
    const { asked, layer } = coachOver(status(201))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      const phone = yield* browserAt('https://relay.example/phone')
      const tablet = yield* browserAt('https://other.example/tablet')
      const key = yield* coach.pushKey
      yield* coach.addDevice(phone.device)
      yield* coach.addDevice(tablet.device)
      yield* lookedBy(PUSH)
      const sent = {
        method: 'POST',
        headers: {
          'content-encoding': 'aes128gcm',
          'content-length': '1127',
          'content-type': 'application/octet-stream',
          // From 20:04 to 22:00, the quiet hours
          ttl: '6960',
        },
        redirect: 'manual',
      }
      expect(
        Arr.map(asked, ({ body: _, headers: { authorization: __, ...headers }, ...rest }) => ({
          ...rest,
          headers,
        }))
      ).toStrictEqual([
        { ...sent, url: phone.device.endpoint },
        { ...sent, url: tablet.device.endpoint },
      ])
      // The software's public page, twelve hours: nothing of who runs it, nor where
      const rest = `"exp":${at('20:04') / 1000 + 43_200},"sub":"https://github.com/vafanassieff/health"}`
      const header = '{"alg":"ES256","typ":"JWT"}'
      expect(Arr.map(asked, signedOf)).toStrictEqual([
        { header, claims: `{"aud":"https://relay.example",${rest}`, key },
        { header, claims: `{"aud":"https://other.example",${rest}`, key },
      ])
      const words = `{"title":"Bilan du soir","text":"${TEXT}","href":"/?bilan=${DAY}#bilan"}`
      const read = yield* Effect.forEach(Arr.zip([phone, tablet], asked), ([browser, one]) =>
        browser.opened(one)
      )
      expect(read).toStrictEqual([words, words])
      expect(yield* wentOf).toStrictEqual([{ reason: 'evening', kind: 'accepted' }])
    }).pipe(over(layer))
  })

  test.effect.each([404, 410])('one that is gone (%i) is forgotten, the others served', (gone) => {
    const { asked, layer } = coachOver(({ url }) =>
      Effect.succeed(Str.endsWith('gone')(url) ? gone : 201)
    )
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.pushKey
      yield* coach.addDevice((yield* browserAt('https://relay.example/gone')).device)
      yield* coach.addDevice((yield* browserAt('https://relay.example/phone')).device)
      yield* lookedBy(PUSH)
      expect(asked).toHaveLength(2)
      expect(yield* coach.view).toMatchObject({
        devices: ['https://relay.example/phone'],
        failed: null,
      })
    }).pipe(over(layer))
  })

  test.effect('keys that do not read stop no other, and a refusal forgets no browser', () => {
    const { asked, layer } = coachOver(status(403))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.pushKey
      const broken = 'https://relay.example/broken'
      const phone = 'https://relay.example/phone'
      yield* coach.addDevice({ endpoint: broken, keys: { p256dh: AUTH, auth: AUTH } })
      yield* coach.addDevice((yield* browserAt(phone)).device)
      yield* lookedBy(PUSH)
      expect(Arr.map(asked, ({ url }) => url)).toStrictEqual([phone])
      expect(yield* coach.view).toMatchObject({ devices: [broken, phone] })
    }).pipe(over(layer))
  })

  test.effect('it is signed once an hour for a relay', () => {
    const { asked, layer } = coachOver(status(201))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.pushKey
      yield* coach.addDevice((yield* browserAt('https://relay.example/phone')).device)
      yield* coach.save(chosen(PUSH))
      yield* Effect.forEach(['20:04', '21:03', '21:05'], (clock) =>
        // As if nothing had been said yet
        Effect.andThen(written('log', '[]'), looksAt(clock))
      )
      const [first, again, later] = Arr.map(asked, ({ headers }) => headers.authorization)
      expect(asked).toHaveLength(3)
      expect(again).toBe(first)
      expect(later).not.toBe(first)
    }).pipe(over(layer))
  })

  // One allowed once is on file until it is taken off, or the coach turned off
  test.effect.each([
    { way: APP, urls: [] },
    { way: NTFY, urls: ['https://ntfy.example/'] },
  ])('one still on file is sent nothing by another way: $way.kind', ({ way, urls }) => {
    const { asked, layer } = coachOver(status(201))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.pushKey
      yield* coach.addDevice((yield* browserAt('https://relay.example/phone')).device)
      yield* lookedBy(way)
      expect(Arr.map(asked, ({ url }) => url)).toStrictEqual(urls)
    }).pipe(over(layer))
  })

  // Confirmed in the app alone: its message leads to the home
  test.effect.each([
    {
      mode: 'drafts',
      title: 'Brouillon du coach',
      href: '/',
      act: { kind: 'draft', move: { from: DAY, to: addDays(DAY, 1) } },
    },
    { mode: 'nudge', title: 'Séance du jour', href: '/semaine', act: { kind: 'link' } },
  ] as const)('a draft leaves for who asked for them: $mode', ({ act, href, mode, title }) => {
    const { asked, layer } = coachOver(status(201), { morning: RED })
    return Effect.gen(function* () {
      const coach = yield* Proactive
      const phone = yield* browserAt('https://relay.example/phone')
      yield* coach.pushKey
      yield* coach.addDevice(phone.device)
      yield* coach.save(chosen(PUSH, { mode }))
      yield* looksAt('08:00')
      const [message] = yield* coach.queue({ ...FACTS, at: at('08:00'), morning: RED })
      expect(message).toMatchObject({ title, act })
      expect(yield* Effect.forEach(asked, phone.opened)).toStrictEqual([
        `{"title":"${title}","text":"${message?.text ?? ''}","href":"${href}"}`,
      ])
    }).pipe(over(layer))
  })
})

describe('a session kept today against its draft', () => {
  const TWO = dayInput({
    clock: '08:00',
    readings: readings({ hrv: 31, resting_hr: 62 }),
    planned: [
      session('Sortie longue', { minutes: 75 }),
      session('Renfo B', { sport: 'strength_training', minutes: 35 }),
    ],
  }).morning

  test.effect(
    'is so by its own id until midnight, the coach off too, and nothing more leaves',
    () => {
      const { asked, layer } = coachOver(status(200), { morning: TWO })
      return Effect.gen(function* () {
        const coach = yield* Proactive
        const facts = { ...FACTS, at: at('08:00'), morning: TWO }
        yield* coach.save(chosen(NTFY, { mode: 'drafts' }))
        yield* looksAt('08:00')
        expect(yield* textOf('log')).toBe(
          '[{"at":"2026-12-07T07:00:00.000Z","reason":"morning","session":1,"went":{"kind":"accepted"},"closed":false}]\n'
        )
        expect(yield* coach.queue(facts)).toHaveLength(1)
        expect(yield* coach.kept(at('08:00'))).toBeNull()
        yield* coach.close({ reason: 'morning', keeps: 1 })
        expect(yield* textOf('log')).toContain('"closed":"kept"}]')
        expect(yield* coach.queue(facts)).toStrictEqual([])
        yield* looksAt('08:15')
        expect(asked).toHaveLength(1)
        yield* coach.save(chosen(NTFY, { mode: 'off' }))
        expect(yield* coach.kept(at('23:59'))).toBe(1)
        expect(yield* coach.kept(at('00:00', addDays(DAY, 1)))).toBeNull()
      }).pipe(over(layer))
    }
  )
})

describe('what it keeps', () => {
  const PHONE = 'https://relay.example/phone'

  test.effect('is beside the password: one key, each browser once', () => {
    const { layer } = coachOver(status(201))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      expect(yield* coach.view).toMatchObject({ prefs: DEFAULT_PREFS, devices: [], failed: null })
      const key = yield* coach.pushKey
      expect(yield* coach.pushKey).toBe(key)
      expect(yield* textOf('choices')).toContain('"key":{')
      const { device } = yield* browserAt(PHONE)
      yield* coach.addDevice(device)
      yield* coach.addDevice(device)
      expect(yield* coach.view).toMatchObject({ devices: [PHONE] })
      yield* coach.removeDevice(PHONE)
      expect(yield* coach.view).toMatchObject({ devices: [] })
    }).pipe(over(layer))
  })

  test.effect('says whether the quiet hours are on', () => {
    const { layer } = coachOver(status(200))
    return Effect.gen(function* () {
      const { view } = yield* Proactive
      yield* setAt('22:00')
      expect(yield* view).toMatchObject({ quiet: true })
      yield* setAt('21:59')
      expect(yield* view).toMatchObject({ quiet: false })
    }).pipe(over(layer))
  })

  test.effect('is never what cannot be kept, and the reason is given', () => {
    const { layer } = coachOver(status(200))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      const refused = yield* Effect.flip(coach.save(chosen(NTFY, { quiet_to: '22:00' })))
      expect(refused).toMatchObject({
        _tag: 'ChangeRefused',
        message: 'Choisis deux horaires différents.',
      })
      expect(yield* textOf('choices')).toBeNull()
    }).pipe(over(layer))
  })

  test.effect('has no browser once off: a phone that was lost is never spoken to again', () => {
    const { asked, layer } = coachOver(status(201))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.pushKey
      yield* coach.addDevice((yield* browserAt('https://relay.example/lost')).device)
      yield* coach.save(chosen(PUSH, { mode: 'off' }))
      expect(yield* coach.view).toMatchObject({ devices: [] })
      yield* coach.addDevice((yield* browserAt(PHONE)).device)
      yield* lookedBy(PUSH)
      expect(Arr.map(asked, ({ url }) => url)).toStrictEqual([PHONE])
    }).pipe(over(layer))
  })

  test.effect.each([
    { which: 'choices' as const, file: 'coach.json', text: 'cut sho' },
    { which: 'log' as const, file: 'proactive-log.json', text: '[{"reason":"evening"}]' },
  ])('silences it when it does not read, and stays as it was: $file', ({ file, which, text }) => {
    const { asked, logged, layer } = coachOver(status(200))
    return Effect.gen(function* () {
      const coach = yield* Proactive
      yield* coach.save(chosen(NTFY))
      yield* written(which, text)
      yield* looksAt('20:04')
      expect(asked).toStrictEqual([])
      expect(yield* coach.queue(FACTS)).toStrictEqual([])
      expect(yield* coach.kept(FACTS.at)).toBeNull()
      // The look, then the home
      const unread = expect.stringContaining(`${file} ne se lit pas`)
      expect(logged).toStrictEqual([unread, unread])
      expect(yield* Effect.flip(coach.view)).toMatchObject({ _tag: 'Unreadable' })
      expect(yield* textOf(which)).toBe(text)
    }).pipe(over(layer))
  })
})

test.effect('it looks every fifteen minutes, first that long after the start', () => {
  let looks = 0
  const look = Effect.sync(() => {
    looks += 1
  })
  const scheduled = Proactive.scheduler.pipe(Layer.provide(Layer.mock(Proactive, { look })))
  return Effect.gen(function* () {
    yield* TestClock.adjust('14 minutes')
    expect(looks).toBe(0)
    yield* TestClock.adjust('1 minute')
    expect(looks).toBe(1)
    yield* TestClock.adjust('15 minutes')
    expect(looks).toBe(2)
  }).pipe(over(scheduled))
})
