import { join } from 'node:path'

import {
  Clock,
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Schema,
  Semaphore,
} from 'effect'
import { HttpClient, HttpClientRequest } from 'effect/http'

import { writeAtomic } from '../files.ts'

import { API, CLIENT_ID, CLIENT_SECRET, YazioError, YazioLoggedOut, yazioCall } from './client.ts'
import { expiresSoon, tokensOf, type YazioTokens, YazioTokensJson } from './diary.ts'

// The Yazio account, logged in from /garmin with the user's email and password, traded at once for
// tokens: the password is never stored nor logged. The tokens are in their own file
// (YAZIO_SESSION_PATH, 0600 in a 0700 directory), never in SQLite nor in data/. Once Yazio refuses
// the refresh token, log in again. A refresh may hand a new refresh token: it is saved before the
// new access token is used, one refresh at a time.

const SavedJson = Schema.Struct({
  ...YazioTokensJson.fields,
  // ISO 8601
  connected_at: Schema.String,
  saved_at: Schema.String,
})
export type Saved = typeof SavedJson.Type

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(SavedJson))

const LOGIN_HINT = 'log in to Yazio again on the web app (/garmin)'

export const TOKEN_URL = `${API}/oauth/token`

export class YazioSession extends Context.Service<
  YazioSession,
  {
    // The saved session, none without a file (or an unreadable one)
    readonly load: Effect.Effect<Option.Option<Saved>>
    readonly clear: Effect.Effect<void, YazioError>
    // The email and password traded for tokens, saved; refused: Yazio said no to them
    readonly login: (credentials: {
      readonly email: string
      readonly password: string
    }) => Effect.Effect<Saved, YazioError>
    // A valid access token, refreshed (and saved) when it expires within 15 minutes, or when it is
    // `rejected` (a call's 401) and no other call refreshed it meanwhile
    readonly accessToken: (options?: {
      readonly rejected?: string
    }) => Effect.Effect<string, YazioLoggedOut | YazioError>
  }
>()('yazio/YazioSession') {
  static readonly layer = Layer.effect(
    YazioSession,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const http = yield* HttpClient.HttpClient
      const path = yield* Config.String('YAZIO_SESSION_PATH').pipe(
        Config.withDefault(join('.tokens', 'yazio.json'))
      )
      const lock = yield* Semaphore.make(1)

      const load = fs.readFileString(path).pipe(
        Effect.map(decode),
        Effect.orElseSucceed(() => Option.none<Saved>())
      )

      const now = Effect.map(Clock.currentTimeMillis, (ms) => new Date(ms).toISOString())

      const save = Effect.fn('YazioSession.save')(
        function* (tokens: YazioTokens, connectedAt: string) {
          const saved: Saved = { ...tokens, connected_at: connectedAt, saved_at: yield* now }
          yield* writeAtomic(fs, path, JSON.stringify(saved), { mode: 0o600, dirMode: 0o700 })
          return saved
        },
        Effect.mapError(
          (error) =>
            new YazioError({ message: `saving the session: ${error.message}`, refused: false })
        )
      )

      const clear = fs.remove(path, { force: true }).pipe(
        Effect.mapError(
          (error) =>
            new YazioError({
              message: `forgetting the session: ${error.message}`,
              refused: false,
            })
        )
      )

      // The token endpoint's answer as tokens
      const requestToken = Effect.fnUntraced(function* (
        grant: Readonly<Record<string, string>>,
        what: string
      ) {
        const answer = yield* yazioCall(
          http,
          what,
          HttpClientRequest.post(TOKEN_URL).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              client_id: CLIENT_ID,
              client_secret: CLIENT_SECRET,
              ...grant,
            })
          )
        ).pipe(
          // The token endpoint takes no bearer: its 401 is a refusal like its 400
          Effect.catchTag('YazioRejected', (error) =>
            Effect.fail(new YazioError({ message: error.message, refused: true }))
          )
        )
        const tokens = tokensOf(answer, yield* Clock.currentTimeMillis)
        if (tokens === null) {
          return yield* new YazioError({
            message: `${what}: an answer without tokens`,
            refused: false,
          })
        }
        return tokens
      })

      const login = Effect.fn('YazioSession.login')(function* (credentials: {
        readonly email: string
        readonly password: string
      }) {
        const tokens = yield* requestToken(
          { grant_type: 'password', username: credentials.email, password: credentials.password },
          'login'
        )
        const saved = yield* save(tokens, yield* now)
        yield* Effect.logInfo('Yazio: logged in')
        return saved
      }, lock.withPermits(1))

      const loggedOut = (message: string) =>
        new YazioLoggedOut({ message: `${message}: ${LOGIN_HINT}` })

      // Another process may have refreshed it first: its session is in the file
      const refreshedElsewhere = Effect.fnUntraced(function* (saved: Saved, refused: string) {
        const current = yield* load
        if (
          Option.isSome(current) &&
          current.value.refresh_token !== saved.refresh_token &&
          !expiresSoon(current.value, yield* Clock.currentTimeMillis)
        ) {
          return current.value.access_token
        }
        return yield* loggedOut(`Yazio refused the refresh (${refused})`)
      })

      const accessToken = Effect.fn('YazioSession.accessToken')(function* (options?: {
        readonly rejected?: string
      }) {
        const saved = yield* load
        if (Option.isNone(saved)) return yield* loggedOut('no Yazio session')
        const rejected = options?.rejected === saved.value.access_token
        if (!rejected && !expiresSoon(saved.value, yield* Clock.currentTimeMillis)) {
          return saved.value.access_token
        }
        return yield* requestToken(
          { grant_type: 'refresh_token', refresh_token: saved.value.refresh_token },
          'token (refresh)'
        ).pipe(
          Effect.flatMap((tokens) => save(tokens, saved.value.connected_at)),
          Effect.tap((fresh) =>
            Effect.logInfo(`Yazio session refreshed, valid until ${fresh.expires_at}`)
          ),
          Effect.map((fresh) => fresh.access_token),
          // A failure Yazio did not refuse (an outage) is not a logout
          Effect.catchTag(
            'YazioError',
            (error): Effect.Effect<string, YazioLoggedOut | YazioError> =>
              error.refused ? refreshedElsewhere(saved.value, error.message) : Effect.fail(error)
          )
        )
      }, lock.withPermits(1))

      return YazioSession.of({ load, clear, login, accessToken })
    })
  )
}
