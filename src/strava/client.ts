import { Effect, Option, Schema } from 'effect'
import type { HttpClient, HttpClientRequest } from 'effect/http'

import { json } from '../http-body.ts'

// One call to Strava (its OAuth token endpoint, its uploads): the JSON answer, its HTTP status
// checked. Strava's own reason for a refusal is kept (a short JSON of codes); messages never hold
// a token.

export const TOKEN_URL = 'https://www.strava.com/oauth/token'
export const UPLOADS_URL = 'https://www.strava.com/api/v3/uploads'

// The access token refused (HTTP 401): refreshed, the call can be made again
export class StravaRejected extends Schema.TaggedError<StravaRejected>()('StravaRejected', {
  message: Schema.String,
}) {}

// No session, or Strava refused its refresh: connect again on /garmin
export class StravaLoggedOut extends Schema.TaggedError<StravaLoggedOut>()('StravaLoggedOut', {
  message: Schema.String,
}) {}

// Anything else. `refused`: Strava said no (an HTTP 4xx but 429), the same call would fail the
// same; else it may pass later (a timeout, the network, an HTTP 5xx, the rate limit)
export class StravaError extends Schema.TaggedError<StravaError>()('StravaError', {
  message: Schema.String,
  refused: Schema.Boolean,
}) {}

const Refusal = Schema.Struct({
  message: Schema.optional(Schema.String),
  errors: Schema.optional(
    Schema.Array(
      Schema.Struct({
        resource: Schema.optional(Schema.String),
        field: Schema.optional(Schema.String),
        code: Schema.optional(Schema.String),
      })
    )
  ),
})
const decodeRefusal = Schema.decodeUnknownOption(Refusal)

// Strava's reason, as « Bad Request (RefreshToken refresh_token invalid) », or nothing
const reasonOf = (body: unknown) =>
  Option.match(decodeRefusal(body), {
    onNone: () => '',
    onSome: ({ message, errors }) => {
      const codes = (errors ?? [])
        .map((error) => [error.resource, error.field, error.code].filter(Boolean).join(' '))
        .join(', ')
      const reason = [message, codes === '' ? undefined : `(${codes})`].filter(Boolean).join(' ')
      return reason === '' ? '' : `: ${reason.slice(0, 200)}`
    },
  })

export const stravaCall = (
  http: HttpClient.HttpClient,
  what: string,
  request: HttpClientRequest.HttpClientRequest
): Effect.Effect<unknown, StravaError | StravaRejected> =>
  http.execute(request).pipe(
    Effect.mapError(
      (error) => new StravaError({ message: `${what}: ${error.message}`, refused: false })
    ),
    // A stalled call would hold the refresh's lock, and the sends', for good
    Effect.timeoutOrElse({
      duration: '60 seconds',
      orElse: () =>
        Effect.fail(new StravaError({ message: `${what}: no answer in 60 s`, refused: false })),
    }),
    Effect.flatMap((response): Effect.Effect<unknown, StravaError | StravaRejected> => {
      if (response.status === 401) {
        return Effect.fail(new StravaRejected({ message: `${what}: HTTP 401` }))
      }
      const answer = json(what, response).pipe(
        Effect.mapError((error) => new StravaError({ message: error.message, refused: false }))
      )
      if (response.status < 400) return answer
      return answer.pipe(
        Effect.orElseSucceed(() => null),
        Effect.flatMap((body) =>
          Effect.fail(
            new StravaError({
              message: `${what}: HTTP ${response.status}${reasonOf(body)}`,
              refused: response.status < 500 && response.status !== 429,
            })
          )
        )
      )
    })
  )
