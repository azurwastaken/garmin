import { join } from 'node:path'

import { asc, eq, gte } from 'drizzle-orm'
import {
  Clock,
  Config,
  Context,
  type Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Queue,
  Ref,
  Schema,
  Semaphore,
} from 'effect'
import { HttpClient, HttpClientRequest } from 'effect/http'

import { addDays } from '../days.ts'
import { Database, type DatabaseError } from '../db.ts'
import { writeAtomic } from '../files.ts'
import { GarminApi } from '../garmin/api.ts'
import { GarminSync } from '../garmin/sync.ts'
import { activities } from '../schema.ts'

import {
  StravaError,
  StravaLoggedOut,
  type StravaRejected,
  stravaCall,
  UPLOADS_URL,
} from './client.ts'
import { type Saved, type StravaApp, StravaSession } from './session.ts'
import {
  type Candidate,
  decodeSent,
  grantsUpload,
  KEPT_OFF,
  type Sent,
  SENT_DIR,
  sendable,
  sentOf,
  type Verdict,
  verdictOf,
} from './upload.ts'

// The watch's activities → Strava, in place of Garmin Connect's link (see upload.ts), on a loop of
// its own: every 10 minutes it asks Garmin for its newest activity, syncs Garmin when that one is
// not stored yet (so a run reaches Strava minutes after the watch synced, not at the next 3-hourly
// sync), then sends what is due, oldest first, its original FIT file as the watch wrote it, and
// writes a record per activity in data/strava/. A failure that may pass (Strava down, its rate
// limit) stops the run, tried again at the next one.

const EVERY: Duration.Input = '10 minutes'
// Strava processes an upload in about 8 seconds: asked every 2 seconds, a minute at most (then the
// next run sends it again, and Strava answers that it has it)
const POLL_EVERY: Duration.Input = '2 seconds'
const POLLS = 30

export type StravaOutcome =
  | {
      readonly _tag: 'Sent'
      readonly at: string
      readonly sent: number
      readonly duplicates: number
      readonly refused: number
    }
  | { readonly _tag: 'LoggedOut'; readonly at: string; readonly error: string }
  | { readonly _tag: 'Failed'; readonly at: string; readonly error: string }

const Newest = Schema.Struct({ activityId: Schema.Number })
const decodeNewest = Schema.decodeUnknownOption(Newest)

export class StravaSync extends Context.Service<
  StravaSync,
  {
    // One run of sends (one at a time: a second waits for the first)
    readonly run: Effect.Effect<StravaOutcome>
    // The last run's outcome since the app started
    readonly last: Effect.Effect<StravaOutcome | null>
    // The latest records, newest activity first
    readonly recent: (limit: number) => Effect.Effect<ReadonlyArray<Sent>>
    // Wakes the loop now (after connecting, or "sync now")
    readonly trigger: Effect.Effect<void>
    // Garmin's newest activity, synced when it is not stored yet
    readonly watchGarmin: Effect.Effect<void>
    // Every 10 minutes, or when triggered; without a session, or with one Strava refused, it waits
    // for a new one (checked every minute); without the API application, never runs
    readonly loop: Effect.Effect<never>
  }
>()('strava/StravaSync') {
  static readonly layer = Layer.effect(
    StravaSync,
    Effect.gen(function* () {
      const session = yield* StravaSession
      const { use } = yield* Database
      const garmin = yield* GarminApi
      const garminSync = yield* GarminSync
      const http = yield* HttpClient.HttpClient
      const fs = yield* FileSystem.FileSystem
      const dataDir = yield* Config.String('DATA_DIR')
      const lock = yield* Semaphore.make(1)
      const last = yield* Ref.make<StravaOutcome | null>(null)
      const wake = yield* Queue.sliding<void>(1)

      const now = Effect.map(Clock.currentTimeMillis, (ms) => new Date(ms).toISOString())
      const sentDir = join(dataDir, SENT_DIR)

      // The activities recorded, by Garmin id (their file names), newest first
      const recordedIds = fs.readDirectory(sentDir).pipe(
        Effect.map((files) =>
          files
            .flatMap((file) => {
              const match = /^(\d+)\.json$/u.exec(file)
              return match === null ? [] : [Number(match[1])]
            })
            .toSorted((a, b) => b - a)
        ),
        Effect.orElseSucceed((): ReadonlyArray<number> => [])
      )

      const recent = (limit: number) =>
        Effect.gen(function* () {
          const ids = (yield* recordedIds).slice(0, limit)
          const records = yield* Effect.forEach(ids, (id) =>
            fs.readFileString(join(sentDir, `${id}.json`)).pipe(
              Effect.map(decodeSent),
              Effect.orElseSucceed(() => Option.none<Sent>())
            )
          )
          return records.flatMap((record) => Option.toArray(record))
        })

      const record = (sent: Sent) =>
        writeAtomic(fs, join(sentDir, `${sent.activity_id}.json`), JSON.stringify(sent)).pipe(
          Effect.mapError(
            (error) =>
              new StravaError({
                message: `recording ${sent.activity_id}: ${error.message}`,
                refused: false,
              })
          )
        )

      // The activities due: started since the connection, sport, not recorded yet, oldest first
      const due = (saved: Saved) =>
        Effect.gen(function* () {
          const recorded = new Set(yield* recordedIds)
          const rows: ReadonlyArray<Candidate> = yield* use((db) =>
            db
              .select({
                id: activities.id,
                name: activities.name,
                sport: activities.sport,
                fit_sub_sport: activities.fit_sub_sport,
                start_time: activities.start_time,
                day: activities.day,
              })
              .from(activities)
              // A day of margin: day is local, connected_at UTC
              .where(gte(activities.day, addDays(saved.connected_at.slice(0, 10), -1)))
              .orderBy(asc(activities.start_time))
              .all()
          )
          return rows.filter(
            (activity) => sendable(activity, saved.connected_at) && !recorded.has(activity.id)
          )
        })

      // One upload, followed until Strava settles it (or a minute passes)
      const upload = Effect.fnUntraced(function* (
        call: <A>(
          send: (token: string) => Effect.Effect<A, StravaError | StravaRejected>
        ) => Effect.Effect<A, StravaError | StravaLoggedOut>,
        activity: Candidate,
        fit: Uint8Array
      ) {
        const verdict = (answer: unknown) => {
          const settled = verdictOf(answer)
          return settled === null
            ? Effect.fail(
                new StravaError({
                  message: `upload of ${activity.id}: not an upload's answer`,
                  refused: false,
                })
              )
            : Effect.succeed(settled)
        }
        const created = yield* call((token) => {
          const form = new FormData()
          form.append('file', new Blob([new Uint8Array(fit)]), `${activity.id}.fit`)
          form.append('data_type', 'fit')
          form.append('external_id', `garmin-${activity.id}`)
          if (activity.name !== null) form.append('name', activity.name)
          return stravaCall(
            http,
            `upload of ${activity.id}`,
            HttpClientRequest.post(UPLOADS_URL).pipe(
              HttpClientRequest.bearerToken(token),
              HttpClientRequest.bodyFormData(form)
            )
          )
        }).pipe(Effect.flatMap(verdict))
        let current: Verdict = created
        for (let polls = 0; current._tag === 'Processing' && polls < POLLS; polls += 1) {
          yield* Effect.sleep(POLL_EVERY)
          const id = current.upload_id
          current = yield* call((token) =>
            stravaCall(
              http,
              `upload ${id}`,
              HttpClientRequest.get(`${UPLOADS_URL}/${id}`).pipe(
                HttpClientRequest.bearerToken(token)
              )
            )
          ).pipe(Effect.flatMap(verdict))
        }
        return current
      })

      const send = Effect.fnUntraced(function* (app: StravaApp, saved: Saved) {
        const pending = yield* due(saved)
        const counts = { sent: 0, duplicates: 0, refused: 0 }
        if (pending.length === 0) return counts
        let token = yield* app.accessToken()
        // A call, once more with a refreshed token when Strava refuses this one
        const call = <A>(
          request: (token: string) => Effect.Effect<A, StravaError | StravaRejected>
        ): Effect.Effect<A, StravaError | StravaLoggedOut> =>
          request(token).pipe(
            Effect.catchTag('StravaRejected', () =>
              Effect.gen(function* () {
                token = yield* app.accessToken({ rejected: token })
                return yield* request(token)
              })
            ),
            Effect.catchTag('StravaRejected', (error) =>
              Effect.fail(
                new StravaLoggedOut({ message: `Strava refused a fresh token: ${error.message}` })
              )
            )
          )
        for (const activity of pending) {
          const fit = yield* fs
            .readFile(join(dataDir, 'fit', activity.day.slice(0, 4), `${activity.id}.fit`))
            .pipe(Effect.option)
          // A manual activity has no file to send
          if (Option.isNone(fit)) continue
          const verdict = yield* upload(call, activity, fit.value)
          if (verdict._tag === 'Processing') continue
          yield* record(sentOf(activity, verdict, yield* now))
          if (verdict._tag === 'Done') counts.sent += 1
          else if (verdict._tag === 'Duplicate') counts.duplicates += 1
          else counts.refused += 1
          yield* Effect.logInfo(
            `Strava: activity ${activity.id} (${activity.sport}) ${verdict._tag.toLowerCase()}`
          )
        }
        return counts
      })

      const failed = (error: string) =>
        Effect.map(now, (at): StravaOutcome => ({ _tag: 'Failed', at, error }))

      // Strava's own failures say why (sync_status and /garmin show it); anything else (SQLite,
      // a bug) is logged and shown without its detail
      const outcomeOf = (
        result: Effect.Effect<
          { readonly sent: number; readonly duplicates: number; readonly refused: number },
          StravaLoggedOut | StravaError | DatabaseError
        >
      ) =>
        result.pipe(
          Effect.flatMap((counts) =>
            Effect.map(now, (at): StravaOutcome => ({ _tag: 'Sent', at, ...counts }))
          ),
          Effect.catchTag('StravaLoggedOut', (error) =>
            Effect.map(now, (at): StravaOutcome => ({
              _tag: 'LoggedOut',
              at,
              error: error.message,
            }))
          ),
          Effect.catchTag('StravaError', (error) => failed(error.message)),
          Effect.catchCause((cause) =>
            Effect.andThen(
              Effect.logError('Strava sends crashed', cause),
              failed('the sends failed: see the logs')
            )
          )
        )

      const run = lock.withPermits(1)(
        Effect.gen(function* () {
          const saved = yield* session.load
          const outcome = yield* Option.match(session.app, {
            onNone: () => failed('Strava is off: set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET'),
            onSome: (app) =>
              Option.match(saved, {
                onNone: () =>
                  Effect.map(now, (at): StravaOutcome => ({
                    _tag: 'LoggedOut',
                    at,
                    error: 'no Strava session: connect Strava on the web app (/garmin)',
                  })),
                onSome: (value) => outcomeOf(send(app, value)),
              }),
          })
          yield* Ref.set(last, outcome)
          if (outcome._tag === 'Failed')
            yield* Effect.logError(`Strava sends failed: ${outcome.error}`)
          return outcome
        }).pipe(Effect.withSpan('StravaSync.run'))
      )

      const watchGarmin = Effect.gen(function* () {
        // Logged out of Garmin, or a session it refused: nothing to ask it
        if (!(yield* garminSync.usable)) return
        const page = yield* garmin
          .json('/activitylist-service/activities/search/activities', { start: 0, limit: 1 })
          .pipe(Effect.orElseSucceed(() => null))
        const newest = Array.isArray(page) ? decodeNewest(page[0]) : Option.none()
        if (Option.isNone(newest)) return
        const id = newest.value.activityId
        const stored = yield* use((db) =>
          db.select({ id: activities.id }).from(activities).where(eq(activities.id, id)).get()
        ).pipe(Effect.orElseSucceed(() => null))
        if (stored !== undefined) return
        yield* Effect.logInfo(`Strava: activity ${id} is new on Garmin, syncing it first`)
        yield* garminSync.syncNow('10 minutes')
      }).pipe(Effect.withSpan('StravaSync.watchGarmin'))

      const waitFor = (duration: Duration.Input) =>
        Effect.raceFirst(Effect.sleep(duration), Queue.take(wake))

      const loop = Option.match(session.app, {
        onNone: () => Effect.never,
        onSome: () =>
          Effect.gen(function* () {
            // The session Strava refused (its saved_at), not tried again until a new one
            let refused: string | undefined
            for (;;) {
              const saved = yield* session.load
              if (Option.isNone(saved) || saved.value.saved_at === refused) {
                yield* waitFor('1 minute')
                continue
              }
              yield* watchGarmin
              const outcome = yield* run
              // As saved after the run: a refresh during it may have saved it again
              const after = yield* session.load
              refused =
                outcome._tag === 'LoggedOut'
                  ? Option.getOrUndefined(Option.map(after, (s) => s.saved_at))
                  : undefined
              yield* waitFor(outcome._tag === 'LoggedOut' ? '1 minute' : EVERY)
            }
          }),
      })

      return StravaSync.of({
        run,
        last: Ref.get(last),
        recent,
        trigger: Queue.offer(wake, undefined).pipe(Effect.asVoid),
        watchGarmin,
        loop,
      })
    })
  )

  // The background loop, with the app
  static readonly scheduler = Layer.effectDiscard(
    StravaSync.use((sync) => Effect.forkScoped(sync.loop))
  )
}

// What Strava's redirect to the callback came to, as /garmin says it
export type ConnectResult = 'connected' | 'denied' | 'scope' | 'failed' | 'off'

// The Strava connection as sync_status and /garmin show it
export const stravaStatus = Effect.gen(function* () {
  const session = yield* StravaSession
  const sync = yield* StravaSync
  const saved = Option.getOrNull(yield* session.load)
  return {
    // The API application is set (STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET)
    configured: Option.isSome(session.app),
    athlete_id: saved?.athlete_id ?? null,
    // Activities started since then are sent
    connected_at: saved?.connected_at ?? null,
    saved_at: saved?.saved_at ?? null,
    // Connect's activity types never sent
    kept_off: [...KEPT_OFF],
    // The last run since the app started
    last: yield* sync.last,
    // The latest activities sent (or found already there, or refused), newest first
    recent: yield* sync.recent(5),
  }
})
export type StravaStatus = Effect.Success<typeof stravaStatus>

// The callback: Strava's code traded for the tokens at once, then the loop woken; the user's
// refusal, an unticked upload right or a failure (logged) as a fixed word, never Strava's text
export const connectFromCallback = Effect.fn('StravaSync.connectFromCallback')(function* (query: {
  readonly code: string | null
  readonly state: string | null
  readonly scope: string | null
  readonly error: string | null
}) {
  const session = yield* StravaSession
  const sync = yield* StravaSync
  if (Option.isNone(session.app)) return 'off' satisfies ConnectResult
  if (query.error !== null || query.code === null || query.state === null) {
    return 'denied' satisfies ConnectResult
  }
  // Strava's consent page lets the user untick the upload right: nothing to do without it
  if (!grantsUpload(query.scope)) return 'scope' satisfies ConnectResult
  return yield* session.app.value.connect({ code: query.code, state: query.state }).pipe(
    Effect.andThen(sync.trigger),
    Effect.as<ConnectResult>('connected'),
    Effect.catchTag('StravaError', (error) =>
      Effect.as(Effect.logError(`Strava connection failed: ${error.message}`), 'failed' as const)
    )
  )
})
