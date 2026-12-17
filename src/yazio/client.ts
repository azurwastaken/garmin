import { Effect, Option, Schema } from 'effect'
import type { HttpClient, HttpClientRequest } from 'effect/http'

import { json } from '../http-body.ts'

// One call to Yazio's API: the JSON answer, its HTTP status checked. Yazio has no API for other
// apps: this is the one its mobile app calls (v15, reverse-engineered by github.com/juriadams/yazio
// and the projects after it), with the app's own client id and secret, public since then. Yazio's
// own reason for a refusal is kept, cut short; messages never hold a token nor a password.

export const API = 'https://yzapi.yazio.com/v15'
export const CLIENT_ID = '1_4hiybetvfksgw40o0sog4s884kwc840wwso8go4k8c04goo4c'
export const CLIENT_SECRET = '6rok2m65xuskgkgogw40wkkk8sw0osg84s8cggsc4woos4s8o'

// The access token refused (HTTP 401): refreshed, the call can be made again
export class YazioRejected extends Schema.TaggedError<YazioRejected>()('YazioRejected', {
  message: Schema.String,
}) {}

// No session, or Yazio refused its refresh: log in again on /garmin
export class YazioLoggedOut extends Schema.TaggedError<YazioLoggedOut>()('YazioLoggedOut', {
  message: Schema.String,
}) {}

// Anything else. `refused`: Yazio said no (an HTTP 4xx but 429), the same call would fail the
// same; else it may pass later (a timeout, the network, an HTTP 5xx, the rate limit)
export class YazioError extends Schema.TaggedError<YazioError>()('YazioError', {
  message: Schema.String,
  refused: Schema.Boolean,
}) {}

// OAuth's { error, error_description }, or the API's { message }
const Refusal = Schema.Struct({
  error: Schema.optional(Schema.Unknown),
  error_description: Schema.optional(Schema.Unknown),
  message: Schema.optional(Schema.Unknown),
})
const decodeRefusal = Schema.decodeUnknownOption(Refusal)

// Yazio's reason, as « : invalid_grant (Invalid username and password combination) », or nothing
const reasonOf = (body: unknown) =>
  Option.match(decodeRefusal(body), {
    onNone: () => '',
    onSome: (refusal) => {
      const [first, ...rest] = [refusal.error, refusal.error_description, refusal.message].filter(
        (part): part is string => typeof part === 'string' && part !== ''
      )
      if (first === undefined) return ''
      const reason = rest.length === 0 ? first : `${first} (${rest.join(', ')})`
      return `: ${reason.slice(0, 200)}`
    },
  })

export const yazioCall = (
  http: HttpClient.HttpClient,
  what: string,
  request: HttpClientRequest.HttpClientRequest
): Effect.Effect<unknown, YazioError | YazioRejected> =>
  http.execute(request).pipe(
    Effect.mapError(
      (error) => new YazioError({ message: `${what}: ${error.message}`, refused: false })
    ),
    // A stalled call would hold the refresh's lock, and the sync's, for good
    Effect.timeoutOrElse({
      duration: '60 seconds',
      orElse: () =>
        Effect.fail(new YazioError({ message: `${what}: no answer in 60 s`, refused: false })),
    }),
    Effect.flatMap((response): Effect.Effect<unknown, YazioError | YazioRejected> => {
      if (response.status === 401) {
        return Effect.fail(new YazioRejected({ message: `${what}: HTTP 401` }))
      }
      const answer = json(what, response).pipe(
        Effect.mapError((error) => new YazioError({ message: error.message, refused: false }))
      )
      if (response.status < 400) return answer
      return answer.pipe(
        Effect.orElseSucceed(() => null),
        Effect.flatMap((body) =>
          Effect.fail(
            new YazioError({
              message: `${what}: HTTP ${response.status}${reasonOf(body)}`,
              refused: response.status < 500 && response.status !== 429,
            })
          )
        )
      )
    })
  )
