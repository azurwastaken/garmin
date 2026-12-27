import { expect, layer } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Record as Rec, Schema } from 'effect'
import { HttpRouter } from 'effect/http'
import { TestClock } from 'effect/testing'

import { nights, planned, put, testLayer } from '../../test/fixtures.ts'
import { gpxText, syntheticCourse } from '../../test/races.ts'
import { Services } from '../app.ts'
import { instantOf } from '../caffeine/intake.ts'
import { FEATURES } from '../features.ts'
import { Ingest } from '../ingest.ts'
import type { Thing } from '../memory/thing.ts'
import { Settings } from '../settings.ts'
import { lightAt } from '../ui/light.ts'
import { keptWords } from '../ui/memory/words.ts'

import { tools } from './public.ts'
import * as Rest from './rest.ts'

// What the iPhone app (ios/) reads of /api, and what it says as the site does, over made-up data on a
// morning held still. Each answer is a file its Swift tests read: one that changes fails here, then
// there if the app no longer reads it. `pnpm test src/api/iphone.test.ts -u` writes them again.

const ANSWERS = '../../ios/Core/Tests/HealthCoreTests/Answers'

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))
const held = Effect.fnUntraced(function* (name: string, answer: unknown) {
  const text = yield* encodeJson(answer)
  yield* Effect.promise(() => expect(`${text}\n`).toMatchFileSnapshot(`${ANSWERS}/${name}.json`))
})

const TODAY = '2026-12-26'
const at = (instant: string) => TestClock.setTime(Date.parse(instant))
// 07:45 in Paris
const thisMorning = at(`${TODAY}T06:45:00Z`)

// Every part on but the strength programme, of which the app reads nothing
const settings = Layer.succeed(
  Settings,
  Settings.of({
    get: Effect.succeed({
      theme: 'refuge',
      features: Arr.filter(FEATURES, (feature) => feature !== 'strength'),
    }),
    enabled: (feature) => Effect.succeed(feature !== 'strength'),
    set: Effect.succeed,
  })
)
const App = Layer.merge(testLayer(Services), settings)

// An answer of /api, as the app asks for it
const asked = Effect.fnUntraced(function* (path: string, body?: object) {
  const services = Layer.succeedContext(yield* Effect.context<Layer.Success<typeof App>>())
  const { handler, dispose } = HttpRouter.toWebHandler(
    Rest.layer(tools).pipe(Layer.provide(services)),
    { disableLogger: true }
  )
  const headers = { 'content-type': 'application/json' }
  const asking = new Request(
    `https://health.test${path}`,
    body === undefined ? { headers } : { method: 'POST', headers, body: yield* encodeJson(body) }
  )
  const response = yield* Effect.promise(() => handler(asking))
  const answer = yield* Effect.promise((): Promise<unknown> => response.json())
  yield* Effect.promise(dispose)
  return { status: response.status, answer }
})

const Kept = Schema.Struct({ kept: Schema.Array(Schema.Struct({ id: Schema.String })) })
const decodeKept = Schema.decodeUnknownEffect(Kept)

layer(App)('What the iPhone app reads', (test) => {
  test.effect('a morning with too few nights for a bedtime, its owner injured', () =>
    Effect.gen(function* () {
      yield* at('2026-11-02T06:45:00Z')
      const injured = { from: '2026-11-02', to: '2026-11-08', kind: 'injured', note: 'Cheville' }
      yield* put('status/2026-11-02.injured.json', injured)
      const { answer } = yield* asked('/api/morning')
      expect(answer).toMatchObject({ sleep: { tonight: null }, status: injured })
      yield* held('morning-no-night', answer)
    })
  )

  test.effect('a morning after forty nights, with a session ahead and a pain', () =>
    Effect.gen(function* () {
      yield* thisMorning
      yield* nights(TODAY)
      yield* planned(TODAY)
      yield* put('journal/2026/2026-12-25T08-00-00.000Z.json', {
        time: '2026-12-25T08:00:00.000Z',
        day: '2026-12-25',
        text: 'Mollet raide',
        body: {
          structure: 'soleus_r',
          side: 'right',
          pain: 3,
          kind: 'raideur',
          when: ['descente'],
        },
      })
      yield* Ingest.use((ingest) => ingest.run())
      const { answer } = yield* asked('/api/morning')
      expect(answer).toMatchObject({
        sleep: { tonight: expect.any(String) },
        today: { sessions: [{ done: false }] },
        pains: [{ latest: 3 }],
      })
      yield* held('morning', answer)
    })
  )

  test.effect('what is to remember: kept, done, refused, then listed two days later', () =>
    Effect.gen(function* () {
      yield* at('2026-12-24T08:00:00Z')
      const text = Arr.join(
        [
          'Rappeler le garage vendredi',
          'Sortir le poulet samedi 19h',
          'Dentiste jeudi 14h',
          'Le double des clés est chez la voisine',
          'Renvoyer le colis',
        ],
        '\n'
      )
      const { answer } = yield* asked('/api/memory', { text })
      yield* held('kept', answer)
      const { kept } = yield* decodeKept(answer)
      const parcel = yield* Effect.fromOption(Arr.last(kept))
      expect((yield* asked(`/api/memory/${parcel.id}`, { done: true })).status).toBe(200)
      const refused = yield* asked('/api/memory/2026-01-01T00:00:00.000Z', { done: true })
      expect(refused.status).toBe(400)
      yield* held('refused', refused.answer)
      yield* thisMorning
      yield* held('memory', (yield* asked('/api/memory')).answer)
    })
  )

  test.effect('the races, one of them broken', () =>
    Effect.gen(function* () {
      yield* thisMorning
      const { points } = syntheticCourse([
        [3000, 0],
        [3000, 300],
        [3000, -300],
      ])
      const race = { date: TODAY, name: 'Trail du Test', gpx: gpxText(points) }
      expect((yield* asked('/api/races', race)).status).toBe(200)
      yield* asked('/api/races', { ...race, date: '2027-04-11', name: 'Marathon des Brumes' })
      yield* put('races/perdue-2027.gpx', gpxText(points))
      yield* put('races/perdue-2027.json', { name: 'X' })
      const { answer } = yield* asked('/api/races')
      expect(answer).toMatchObject({
        races: [{ _tag: 'Race' }, { _tag: 'Race' }, { _tag: 'Broken' }],
      })
      yield* held('races', answer)
    })
  )

  test.effect('the usual coffee', () =>
    Effect.gen(function* () {
      yield* thisMorning
      yield* held('coffee', (yield* asked('/api/caffeine', { kind: 'double_long' })).answer)
    })
  )

  // A winter's day, a summer's, and the two when the clocks change: each minute the light changes
  // at, and the one before, by its seconds since 1970
  test.effect('the light of the hour, as the site has it', () =>
    held(
      'sky',
      Rec.fromEntries(
        Arr.flatMap(['2026-10-25', '2026-12-26', '2027-03-28', '2027-06-21'], (day) => {
          const midnight = Date.parse(`${day}T00:00:00Z`)
          return Arr.flatMap(
            Arr.makeBy(24 * 60, (minute) => midnight + minute * 60_000),
            (now) => {
              const before = now - 60_000
              return lightAt(now) === lightAt(before)
                ? []
                : Arr.map([before, now], (instant) => [`${instant / 1000}`, lightAt(instant)])
            }
          )
        })
      )
    )
  )

  test.effect('what is said back once something is kept', () => {
    const thing = (day: string | null, clock: string | null = null): Thing => ({
      id: instantOf(Date.parse(`${TODAY}T06:45:00Z`)),
      text: 'Dentiste',
      due: day === null ? null : { day, clock },
      done: null,
    })
    return held(
      'kept-words',
      Arr.map(
        [
          [thing('2026-12-29', '14:00')],
          [thing('2026-12-31')],
          [thing('2027-01-01', '09:30')],
          [thing(null)],
          [thing(null), thing(null), thing('2026-12-31')],
        ],
        (kept) => ({ kept, today: TODAY, words: keptWords(kept, TODAY) })
      )
    )
  })
})
