import { Array as Arr, Cache, Clock, Context, Effect, Exit, Layer, Result, Schema } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'

import { json } from '../http-body.ts'
import { jsonFiles } from '../json-files.ts'
import type { ChangeRefused, Unreadable } from '../json-files.ts'

import { AIR, ASKED_HOURS, FORECAST, HoursJson, KEPT_MS, lineOf } from './line.ts'
import type { Sky, WeatherLine } from './line.ts'
import { PlaceJson } from './place.ts'
import type { Place } from './place.ts'

// The weather of the day's run: where it is asked for (data/weather.json, a place rounded by the
// browser, or null: off), and what Open-Meteo (https://open-meteo.com, CC BY 4.0) answered for it,
// three hours in memory. The two calls carry the rounded place and nothing else of the user's.

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality'
// A generic client name: no contact details in the requests
const AGENT = 'Health/1.0'
const FILE = 'weather.json'

// Off, or a file that does not read
const NOTHING: Sky = { read_at: 0, forecast: null, air: null }

const decodeHours = Schema.decodeUnknownEffect(HoursJson)

export class Weather extends Context.Service<
  Weather,
  {
    // Where it is asked for; null: off
    readonly place: Effect.Effect<Place | null, Unreadable>
    // Kept, or forgotten with null: its file, and what was read for it
    readonly setPlace: (place: Place | null) => Effect.Effect<void, ChangeRefused | Unreadable>
    // The three hours to come; null: off, or nothing read
    readonly line: Effect.Effect<WeatherLine | null>
  }
>()('health/Weather') {
  static readonly layer = Layer.effect(
    Weather,
    Effect.gen(function* () {
      const http = yield* HttpClient.HttpClient
      const files = yield* jsonFiles(Schema.NullOr(PlaceJson))

      const asked = (url: string, fields: ReadonlyArray<string>, place: Place) =>
        http
          .execute(
            HttpClientRequest.get(url, {
              urlParams: {
                ...place,
                hourly: Arr.join(fields, ','),
                timeformat: 'unixtime',
                forecast_hours: ASKED_HOURS,
              },
            }).pipe(HttpClientRequest.setHeader('user-agent', AGENT))
          )
          .pipe(
            Effect.flatMap(HttpClientResponse.filterStatusOk),
            Effect.flatMap((response) => json(url, response)),
            Effect.flatMap(decodeHours),
            Effect.map(({ hourly }) => hourly),
            Effect.timeout('1 second'),
            // Its message alone: the request it holds names the place
            Effect.catch((error) =>
              Effect.as(Effect.logWarning(`no weather from ${url}: ${error.message}`), null)
            )
          )

      const skyOver = (place: Place) =>
        Effect.gen(function* () {
          const [forecast, air] = yield* Effect.all(
            [asked(FORECAST_URL, FORECAST, place), asked(AIR_URL, AIR, place)],
            { concurrency: 2 }
          )
          return { read_at: yield* Clock.currentTimeMillis, forecast, air }
        }).pipe(
          // No trace of ours in the headers
          Effect.provideService(HttpClient.TracerPropagationEnabled, false)
        )

      // What was read over the place on file, one read however many ask; what failed, and a place that
      // is not there, looked at again five minutes later
      const skies = yield* Cache.makeWith(
        (file: string) =>
          files.read(file).pipe(
            Effect.flatMap((place) => (place === null ? Effect.succeed(NOTHING) : skyOver(place))),
            // A day is not refused for its weather
            Effect.catch((error) =>
              Effect.as(Effect.logWarning(`no weather: ${error.message}`), NOTHING)
            )
          ),
        {
          capacity: 1,
          timeToLive: (exit: Exit.Exit<Sky>) =>
            Exit.isSuccess(exit) && exit.value.forecast !== null && exit.value.air !== null
              ? KEPT_MS
              : '5 minutes',
        }
      )

      return Weather.of({
        place: files.read(FILE),
        setPlace: (next) =>
          files
            .update(FILE, () => Result.succeed({ next, answer: undefined }))
            .pipe(
              Effect.andThen(Cache.invalidateAll(skies)),
              // Whole, the page gone meanwhile or not
              Effect.uninterruptible
            ),
        line: Effect.gen(function* () {
          const sky = yield* Cache.get(skies, FILE)
          return lineOf(sky, yield* Clock.currentTimeMillis)
        }),
      })
    })
  )
}
