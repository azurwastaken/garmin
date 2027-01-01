import { expect, layer } from '@effect/vitest'
import { Effect, Layer, String as Str } from 'effect'
import { HttpClient, HttpClientResponse } from 'effect/http'
import { RpcTest } from 'effect/rpc'
import { TestClock } from 'effect/testing'

import { rows, sql, testLayer } from '../../test/fixtures.ts'
import { over } from '../../test/over.ts'
import { Services } from '../app.ts'
import { Settings } from '../settings.ts'
import air from '../weather/answers/air.json' with { type: 'json' }
import forecast from '../weather/answers/forecast.json' with { type: 'json' }
import { roundedPlace } from '../weather/place.ts'

import { Handlers } from './rpc.ts'
import { WebRpcs } from './rpcs.ts'

// The pages' calls over the app's services, an Open-Meteo made up beside them

// Six in the morning in Paris, the last three hours of the two answers kept (weather/line.test.ts) ahead
const NOW = Date.parse('2027-01-01T05:12:00Z')
const BERLIN = roundedPlace({ latitude: 52.52, longitude: 13.41 })
const asked: Array<string> = []
const openMeteo = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.sync(() => {
      asked.push(request.url)
      const body = Str.includes('air-quality')(request.url) ? air : forecast
      return HttpClientResponse.fromWeb(request, Response.json(body))
    })
  )
)

layer(testLayer(Layer.merge(Services, Settings.layer), openMeteo))(
  'the weather in the day’s call',
  (test) => {
    test.effect('is asked for once a run is left outside, and only then', () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW)
        const api = yield* RpcTest.makeClient(WebRpcs).pipe(over(Handlers))
        yield* api.SaveSettings({ theme: 'refuge', features: ['today'] })
        expect(yield* api.WeatherPlace()).toBeNull()
        yield* api.SetWeatherPlace({ place: BERLIN })
        expect(yield* api.WeatherPlace()).toStrictEqual(BERLIN)
        expect((yield* api.Day()).outing).toBeNull()
        expect(asked).toStrictEqual([])
        yield* rows(
          sql`INSERT INTO planned_workouts (id, day, name, sport) VALUES (1, '2027-01-01', 'Sortie facile', 'running')`
        )
        expect((yield* api.Day()).outing).toStrictEqual({
          kind: 'run',
          weather: {
            parts: ['3 prochaines heures', '4 °C', 'Pluie 3 %', 'Vent 16 km/h', 'Air moyen'],
            until: NOW + 3_600_000,
          },
        })
        expect(asked).toHaveLength(2)
        yield* api.SetWeatherPlace({ place: null })
        expect((yield* api.Day()).outing).toStrictEqual({ kind: 'run', weather: null })
        // With « Aujourd’hui » off the place waits, asks nothing, and is forgotten all the same
        yield* api.SetWeatherPlace({ place: BERLIN })
        yield* api.SaveSettings({ theme: 'refuge', features: [] })
        expect((yield* api.Day()).outing).toBeNull()
        expect(yield* api.WeatherPlace()).toStrictEqual(BERLIN)
        yield* api.SetWeatherPlace({ place: null })
        expect(yield* api.WeatherPlace()).toBeNull()
        expect(asked).toHaveLength(2)
      })
    )
  }
)
