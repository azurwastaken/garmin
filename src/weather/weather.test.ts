import * as NodeServices from '@effect/platform-node/NodeServices'
import { assert, describe, it as test } from '@effect/vitest'
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Logger,
  Path,
  Queue,
  String as Str,
} from 'effect'
import type { Duration } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'
import { TestClock } from 'effect/testing'

import { over } from '../../test/over.ts'

import air from './answers/air.json' with { type: 'json' }
import forecast from './answers/forecast.json' with { type: 'json' }
import { KEPT_MS } from './line.ts'
import { roundedPlace } from './place.ts'
import { Weather } from './weather.ts'

// When and where the two answers were kept (line.test.ts)
const READ_AT = Date.parse('2027-01-01T02:13:24Z')
const BERLIN = roundedPlace({ latitude: 52.52, longitude: 13.41 })
const WHOLE = ['3 prochaines heures', '5 °C', 'Pluie 5 %', 'Vent 17 km/h', 'Air bon']
const LAST = ['3 prochaines heures', '4 °C', 'Pluie 3 %', 'Vent 16 km/h', 'Air moyen']
// The place, its figures or their names, in no line of the log
const PLACED = /52[.,]5|13[.,]4|latitude|longitude/u

interface Answer {
  readonly status: number
  // Null: one that never comes to its end
  readonly body: unknown
  // On its way until then; left out: there at once
  readonly after?: Duration.Input
}
const isAir = Str.includes('air-quality')
const good = (url: string): Answer => ({ status: 200, body: isAir(url) ? air : forecast })
const slow = (url: string): Answer => ({ ...good(url), after: '500 millis' })

const read = Effect.map(
  Weather.use((weather) => weather.line),
  (line) => line?.parts ?? null
)

// The service over a folder of its own, and Open-Meteo as a test tells it: `started` is the server
// that starts, and starts again
const world = Effect.gen(function* () {
  yield* TestClock.setTime(READ_AT)
  const fs = yield* FileSystem.FileSystem
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: 'weather-' })
  const asked: Array<{ readonly url: string; readonly headers: object }> = []
  const said: Array<string> = []
  const told = { answer: good }
  const calls = yield* Queue.unbounded<string>()
  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.gen(function* () {
        const url = yield* Effect.fromOption(HttpClientRequest.toUrl(request))
        asked.push({ url: decodeURIComponent(url.href), headers: { ...request.headers } })
        yield* Queue.offer(calls, request.url)
        const { status, body, after } = told.answer(request.url)
        yield* Effect.sleep(after ?? '0 millis')
        return HttpClientResponse.fromWeb(
          request,
          body === null ? new Response(new ReadableStream()) : Response.json(body, { status })
        )
      }).pipe(Effect.orDie)
    )
  )
  const started = Weather.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        NodeServices.layer,
        http,
        ConfigProvider.layer(ConfigProvider.fromUnknown({ DATA_DIR: dir }))
      )
    ),
    Layer.provideMerge(
      Logger.layer([Logger.map(Logger.formatLogFmt, (text) => void said.push(text))])
    )
  )
  // A reader whose two calls have left
  const reading = Effect.gen(function* () {
    const reader = yield* Effect.forkChild(read)
    yield* Queue.take(calls)
    yield* Queue.take(calls)
    return reader
  })
  return { asked, said, told, started, reading, dir, file: `${dir}/weather.json`, fs }
})

const set = (place: typeof BERLIN | null) => Weather.use((weather) => weather.setPlace(place))
const kept = Weather.use((weather) => weather.place)

describe('the weather asked of Open-Meteo', () => {
  test.effect('sends the rounded place, the fields and a generic name, nothing else', () =>
    Effect.gen(function* () {
      const { asked, started } = yield* world
      yield* Effect.andThen(set(BERLIN), read).pipe(Effect.withSpan('a page'), over(started))
      const place = 'latitude=52.5&longitude=13.4'
      const rest = 'timeformat=unixtime&forecast_hours=7'
      const headers = { 'user-agent': 'Health/1.0' }
      assert.deepStrictEqual(asked, [
        {
          url: `https://api.open-meteo.com/v1/forecast?${place}&hourly=temperature_2m,precipitation_probability,wind_speed_10m&${rest}`,
          headers,
        },
        {
          url: `https://air-quality-api.open-meteo.com/v1/air-quality?${place}&hourly=european_aqi,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen&${rest}`,
          headers,
        },
      ])
    }).pipe(over(NodeServices.layer))
  )

  test.effect('asks nothing while it is off', () =>
    Effect.gen(function* () {
      const { asked, started } = yield* world
      assert.isNull(yield* read.pipe(over(started)))
      assert.deepStrictEqual(asked, [])
    }).pipe(over(NodeServices.layer))
  )

  test.effect('asks once for three hours, however many read, one of them gone meanwhile', () =>
    Effect.gen(function* () {
      const { asked, reading, started, told } = yield* world
      yield* Effect.gen(function* () {
        yield* set(BERLIN)
        told.answer = slow
        yield* Fiber.interrupt(yield* reading)
        told.answer = good
        assert.deepStrictEqual(yield* Effect.all([read, read], { concurrency: 2 }), [WHOLE, WHOLE])
        assert.strictEqual(asked.length, 4)
        yield* TestClock.adjust('179 minutes')
        // The same answer, over the three hours that follow now, until its own three are over
        const line = yield* Weather.use((weather) => weather.line)
        assert.deepStrictEqual(line, { parts: LAST, until: READ_AT + KEPT_MS })
        yield* TestClock.adjust('2 minutes')
        // Too old by now: asked again by who reads the day, not by a timer, nor with the place
        assert.deepStrictEqual(yield* kept, BERLIN)
        assert.strictEqual(asked.length, 4)
        yield* read
        assert.strictEqual(asked.length, 6)
      }).pipe(over(started))
    }).pipe(over(NodeServices.layer))
  )

  for (const [what, fails, left] of [
    ['the air fails', 'air-quality', Arr.take(WHOLE, 4)],
    ['the forecast fails', 'forecast', ['3 prochaines heures', 'Air bon']],
    ['both fail', '', null],
  ] as const) {
    test.effect(`says what it has when ${what}, and asks again in five minutes`, () =>
      Effect.gen(function* () {
        const { asked, said, told, started } = yield* world
        yield* Effect.gen(function* () {
          yield* set(BERLIN)
          told.answer = (url) => ({ ...good(url), status: Str.endsWith(fails)(url) ? 503 : 200 })
          assert.deepStrictEqual(yield* read, left)
          told.answer = good
          yield* TestClock.adjust('4 minutes')
          assert.deepStrictEqual(yield* read, left)
          assert.strictEqual(asked.length, 2)
          yield* TestClock.adjust('2 minutes')
          assert.deepStrictEqual(yield* read, WHOLE)
        }).pipe(over(started))
        assert.match(
          Arr.join(said, '\n'),
          new RegExp(`no weather from https://\\S+${fails}: .*503`, 'u')
        )
        assert.notMatch(Arr.join(said, '\n'), PLACED)
      }).pipe(over(NodeServices.layer))
    )
  }

  // In its head, then in its body: a second for the two
  const late: Answer = { status: 200, body: null, after: '600 millis' }
  for (const [what, fails, answer, left] of [
    ['an air too slow', 'air-quality', late, Arr.take(WHOLE, 4)],
    ['a forecast too slow', 'forecast', late, ['3 prochaines heures', 'Air bon']],
    [
      'an air not in its shape',
      'air-quality',
      { status: 200, body: { latitude: 52.5, hourly: 'soon' } },
      Arr.take(WHOLE, 4),
    ],
  ] as const) {
    test.effect(`leaves out ${what} alone, a second waited at most`, () =>
      Effect.gen(function* () {
        const { reading, said, told, started } = yield* world
        yield* Effect.gen(function* () {
          yield* set(BERLIN)
          // The other takes nearly all of its second
          told.answer = (url) =>
            Str.endsWith(fails)(url) ? answer : { ...good(url), after: '900 millis' }
          const reader = yield* reading
          yield* TestClock.adjust('1 second')
          assert.deepStrictEqual(yield* Fiber.join(reader), left)
        }).pipe(over(started))
        assert.notMatch(Arr.join(said, '\n'), PLACED)
      }).pipe(over(NodeServices.layer))
    )
  }
})

describe('the place on the server', () => {
  test.effect('is found again by a server that starts again, then forgotten whole', () =>
    Effect.gen(function* () {
      const { asked, dir, file, fs, reading, started, told } = yield* world
      yield* set(BERLIN).pipe(over(started))
      assert.strictEqual(yield* fs.readFileString(file), '{"latitude":52.5,"longitude":13.4}\n')
      yield* Effect.gen(function* () {
        assert.deepStrictEqual(yield* kept, BERLIN)
        // Nobody has read the day yet
        assert.deepStrictEqual(asked, [])
        // Turned off while it is asked: what was on its way stays nowhere
        told.answer = slow
        const reader = yield* reading
        yield* set(null)
        yield* TestClock.adjust('500 millis')
        yield* Fiber.join(reader)
        told.answer = good
        assert.isNull(yield* read)
        assert.strictEqual(asked.length, 2)
        yield* set(BERLIN)
        assert.deepStrictEqual(yield* read, WHOLE)
        assert.strictEqual(asked.length, 4)
        // Another place over it, as a second tab does: nothing is left of the first
        yield* set(roundedPlace({ latitude: 48.8566, longitude: 2.3522 }))
        yield* read
        assert.strictEqual(asked.length, 6)
        // Read while it is forgotten, the place is not kept by that reader either
        yield* Effect.all([set(null), read], { concurrency: 2 })
        assert.isNull(yield* read)
      }).pipe(over(started))
      assert.strictEqual(yield* fs.readFileString(file), 'null\n')
      assert.deepStrictEqual(yield* fs.readDirectory(dir), ['weather.json'])
      assert.isNull(yield* kept.pipe(over(started)))
    }).pipe(over(NodeServices.layer))
  )

  test.effect('is refused when its file does not read, and the day is said without it', () =>
    Effect.gen(function* () {
      const { asked, file, fs, said, started } = yield* world
      const exact = '{"latitude":52.52,"longitude":13.41}'
      yield* fs.writeFileString(file, exact)
      yield* Effect.gen(function* () {
        const refused = yield* Effect.flip(kept)
        assert.match(refused.message, /weather\.json/u)
        assert.isNull(yield* read)
        yield* Effect.flip(set(null))
      }).pipe(over(started))
      assert.strictEqual(yield* fs.readFileString(file), exact)
      assert.deepStrictEqual(asked, [])
      assert.match(Arr.join(said, '\n'), /weather\.json/u)
      assert.notMatch(Arr.join(said, '\n'), PLACED)
    }).pipe(over(NodeServices.layer))
  )

  test.effect('goes to its end though who asked is gone', () =>
    Effect.gen(function* () {
      const { file, fs, started } = yield* world
      yield* Effect.gen(function* () {
        yield* set(BERLIN)
        assert.deepStrictEqual(yield* read, WHOLE)
        const leaving = yield* Effect.forkChild(set(null), { startImmediately: true })
        yield* Fiber.interrupt(leaving)
        assert.isNull(yield* read)
        assert.isNull(yield* kept)
        assert.strictEqual(yield* fs.readFileString(file), 'null\n')
      }).pipe(over(started))
    }).pipe(over(NodeServices.layer))
  )

  test.effect('stays out of the nightly backup, and may be asked for by the site and the app', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const textOf = (file: string) =>
        path
          .fromFileUrl(new URL(`../../${file}`, import.meta.url))
          .pipe(Effect.flatMap((name) => fs.readFileString(name)))
      assert.include(yield* textOf('deploy/backup.sh'), '--exclude data/weather.json')
      // Closed there, or unsaid here, the position is refused before anybody is asked
      assert.notInclude(yield* textOf('deploy/Caddyfile'), 'geolocation=()')
      assert.match(
        yield* textOf('ios/project.yml'),
        /^ +NSLocationWhenInUseUsageDescription: Pour afficher la météo de tes sorties, Health envoie ta position approximative à Open-Meteo\.$/mu
      )
    }).pipe(over(NodeServices.layer))
  )
})
