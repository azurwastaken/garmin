import { join } from 'node:path'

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

import { addDays, parisToday } from '../days.ts'
import type { DatabaseError } from '../db.ts'
import { writeAtomic } from '../files.ts'
import { Ingest } from '../ingest.ts'

import { API, YazioError, YazioLoggedOut, type YazioRejected, yazioCall } from './client.ts'
import {
  dailyTotalsOf,
  daysToFetch,
  decodeConsumedItems,
  decodeProduct,
  decodeRecipe,
  type FoodDay,
  FoodDayJson,
  foodPath,
  itemsOf,
  NO_TOTALS,
  type Product,
  type Recipe,
  referencesOf,
  type Totals,
} from './diary.ts'
import { YazioSession } from './session.ts'

// The Yazio diary → data/yazio/YYYY/YYYY-MM-DD.json → SQLite (the food table), on a loop of its
// own: every 30 minutes it asks Yazio for its totals of each day of the last three months (one
// call), then fetches again only the days whose totals no longer match their file's (their
// entries, and the products and recipes they name, kept in memory), each day's file written whole:
// the first run takes the three months, a run stopped midway is taken up by the next. A failure
// that may pass (Yazio down) stops the run, tried again at the next one.

const EVERY: Duration.Input = '30 minutes'
// The days each run looks at, today included: an entry changed later than that stays as it was
const WINDOW_DAYS = 90

const decodeFile = Schema.decodeUnknownOption(Schema.fromJsonString(FoodDayJson))

export type YazioOutcome =
  | { readonly _tag: 'Synced'; readonly at: string; readonly days_written: number }
  | { readonly _tag: 'LoggedOut'; readonly at: string; readonly error: string }
  | { readonly _tag: 'Failed'; readonly at: string; readonly error: string }

export class YazioSync extends Context.Service<
  YazioSync,
  {
    // One sync (one at a time: a second waits for the first)
    readonly run: Effect.Effect<YazioOutcome>
    // The last run's outcome since the app started
    readonly last: Effect.Effect<YazioOutcome | null>
    // Wakes the loop now (after logging in, or "sync now")
    readonly trigger: Effect.Effect<void>
    // Every 30 minutes, or when triggered; without a session, or with one Yazio refused, it waits
    // for a new one (checked every minute)
    readonly loop: Effect.Effect<never>
  }
>()('yazio/YazioSync') {
  static readonly layer = Layer.effect(
    YazioSync,
    Effect.gen(function* () {
      const session = yield* YazioSession
      const ingest = yield* Ingest
      const http = yield* HttpClient.HttpClient
      const fs = yield* FileSystem.FileSystem
      const dataDir = yield* Config.String('DATA_DIR')
      const lock = yield* Semaphore.make(1)
      const last = yield* Ref.make<YazioOutcome | null>(null)
      const wake = yield* Queue.sliding<void>(1)
      // What Yazio answered for a product or a recipe (none: it no longer knows it), for good: a
      // product's nutrients do not change under a logged entry
      const products = new Map<string, Option.Option<Product>>()
      const recipes = new Map<string, Option.Option<Recipe>>()

      const now = Effect.map(Clock.currentTimeMillis, (ms) => new Date(ms).toISOString())

      // A day's file, none without one (or an unreadable one: fetched again)
      const stored = (day: string) =>
        fs.readFileString(join(dataDir, foodPath(day))).pipe(
          Effect.map(decodeFile),
          Effect.orElseSucceed(() => Option.none<FoodDay>())
        )

      const write = (day: FoodDay) =>
        writeAtomic(fs, join(dataDir, foodPath(day.day)), JSON.stringify(day)).pipe(
          Effect.mapError(
            (error) =>
              new YazioError({ message: `writing ${day.day}: ${error.message}`, refused: false })
          )
        )

      // On disk, it is done: the ingest every 5 minutes files it if this one fails
      const reingest = ingest.run().pipe(
        Effect.asVoid,
        Effect.catchTag('DatabaseError', (error) =>
          Effect.logWarning('yazio: files written, their ingest deferred', error)
        )
      )

      const sync = Effect.fnUntraced(function* () {
        let token = yield* session.accessToken()
        // A call, once more with a refreshed token when Yazio refuses this one
        const get = (what: string, path: string, query: Readonly<Record<string, string>> = {}) => {
          const request = (bearer: string) =>
            yazioCall(
              http,
              what,
              HttpClientRequest.get(`${API}${path}`).pipe(
                HttpClientRequest.setUrlParams(query),
                HttpClientRequest.bearerToken(bearer)
              )
            )
          return request(token).pipe(
            Effect.catchTag('YazioRejected', () =>
              Effect.gen(function* () {
                token = yield* session.accessToken({ rejected: token })
                return yield* request(token)
              })
            ),
            Effect.catchTag('YazioRejected', (error: YazioRejected) =>
              Effect.fail(
                new YazioLoggedOut({ message: `Yazio refused a fresh token: ${error.message}` })
              )
            )
          )
        }
        // A product or a recipe, from memory, else Yazio; one it refuses (deleted) is none
        const lookup = <A>(
          cache: Map<string, Option.Option<A>>,
          what: string,
          path: string,
          decode: (answer: unknown) => Option.Option<A>
        ) =>
          Effect.gen(function* () {
            const known = cache.get(path)
            if (known !== undefined) return known
            const found = yield* get(what, path).pipe(
              Effect.map(decode),
              Effect.catchTag('YazioError', (error) =>
                error.refused ? Effect.succeed(Option.none<A>()) : Effect.fail(error)
              )
            )
            cache.set(path, found)
            return found
          })

        const today = yield* parisToday
        const from = addDays(today, -(WINDOW_DAYS - 1))
        const days = Array.from({ length: WINDOW_DAYS }, (_, index) => addDays(from, index))

        const remote = dailyTotalsOf(
          yield* get('daily totals', '/user/consumed-items/nutrients-daily', {
            start: from,
            end: today,
          })
        )
        if (remote === null) {
          return yield* new YazioError({ message: 'daily totals: not an answer', refused: false })
        }
        const saved = new Map<string, Totals>()
        for (const day of days) {
          const file = yield* stored(day)
          if (Option.isSome(file)) saved.set(day, file.value.totals)
        }

        let written = 0
        for (const day of daysToFetch(days, remote, saved)) {
          const consumed = decodeConsumedItems(
            yield* get(`diary of ${day}`, '/user/consumed-items', { date: day })
          )
          if (Option.isNone(consumed)) {
            return yield* new YazioError({
              message: `diary of ${day}: not a diary`,
              refused: false,
            })
          }
          const references = referencesOf(consumed.value)
          const known = {
            products: new Map<string, Product>(),
            recipes: new Map<string, Recipe>(),
          }
          for (const id of references.products) {
            const product = yield* lookup(
              products,
              `product ${id}`,
              `/products/${encodeURIComponent(id)}`,
              decodeProduct
            )
            if (Option.isSome(product)) known.products.set(id, product.value)
          }
          for (const id of references.recipes) {
            const recipe = yield* lookup(
              recipes,
              `recipe ${id}`,
              `/recipes/${encodeURIComponent(id)}`,
              decodeRecipe
            )
            if (Option.isSome(recipe)) known.recipes.set(id, recipe.value)
          }
          yield* write({
            day,
            totals: remote.get(day) ?? NO_TOTALS,
            items: itemsOf(consumed.value, known.products, known.recipes),
            fetched_at: yield* now,
          })
          written += 1
        }
        if (written > 0) {
          yield* reingest
          yield* Effect.logInfo(`Yazio: ${written} day(s) written`)
        }
        return written
      })

      const failed = (error: string) =>
        Effect.map(now, (at): YazioOutcome => ({ _tag: 'Failed', at, error }))

      // Yazio's own failures say why (sync_status and /garmin show it); anything else (a bug) is
      // logged and shown without its detail
      const outcomeOf = (
        result: Effect.Effect<number, YazioLoggedOut | YazioError | DatabaseError>
      ) =>
        result.pipe(
          Effect.flatMap((written) =>
            Effect.map(now, (at): YazioOutcome => ({ _tag: 'Synced', at, days_written: written }))
          ),
          Effect.catchTag('YazioLoggedOut', (error) =>
            Effect.map(now, (at): YazioOutcome => ({ _tag: 'LoggedOut', at, error: error.message }))
          ),
          Effect.catchTag('YazioError', (error) => failed(error.message)),
          Effect.catchCause((cause) =>
            Effect.andThen(
              Effect.logError('Yazio sync crashed', cause),
              failed('the sync failed: see the logs')
            )
          )
        )

      const run = lock.withPermits(1)(
        Effect.gen(function* () {
          const outcome = Option.isNone(yield* session.load)
            ? yield* Effect.map(now, (at): YazioOutcome => ({
                _tag: 'LoggedOut',
                at,
                error: 'no Yazio session: log in to Yazio on the web app (/garmin)',
              }))
            : yield* outcomeOf(sync())
          yield* Ref.set(last, outcome)
          if (outcome._tag === 'Failed')
            yield* Effect.logError(`Yazio sync failed: ${outcome.error}`)
          return outcome
        }).pipe(Effect.withSpan('YazioSync.run'))
      )

      const waitFor = (duration: Duration.Input) =>
        Effect.raceFirst(Effect.sleep(duration), Queue.take(wake))

      const loop = Effect.gen(function* () {
        // The session Yazio refused (its saved_at), not tried again until a new one
        let refused: string | undefined
        for (;;) {
          const saved = yield* session.load
          if (Option.isNone(saved) || saved.value.saved_at === refused) {
            yield* waitFor('1 minute')
            continue
          }
          const outcome = yield* run
          // As saved after the run: a refresh during it may have saved it again
          const after = yield* session.load
          refused =
            outcome._tag === 'LoggedOut'
              ? Option.getOrUndefined(Option.map(after, (s) => s.saved_at))
              : undefined
          yield* waitFor(outcome._tag === 'LoggedOut' ? '1 minute' : EVERY)
        }
      })

      return YazioSync.of({
        run,
        last: Ref.get(last),
        trigger: Queue.offer(wake, undefined).pipe(Effect.asVoid),
        loop,
      })
    })
  )

  // The background loop, with the app
  static readonly scheduler = Layer.effectDiscard(
    YazioSync.use((sync) => Effect.forkScoped(sync.loop))
  )
}

// The Yazio account as sync_status and /garmin show it
export const yazioStatus = Effect.gen(function* () {
  const session = yield* YazioSession
  const sync = yield* YazioSync
  const saved = Option.getOrNull(yield* session.load)
  return {
    logged_in: saved !== null,
    connected_at: saved?.connected_at ?? null,
    saved_at: saved?.saved_at ?? null,
    // The last run since the app started
    last: yield* sync.last,
  }
})
export type YazioStatus = Effect.Success<typeof yazioStatus>

// What logging in from /garmin came to: Yazio refused the email or the password, or it failed
// (logged; never Yazio's text, which may echo the email)
export type YazioLoginResult = 'connected' | 'refused' | 'failed'

// The email and password traded for tokens at once, then the loop woken
export const loginYazio = Effect.fn('YazioSync.login')(function* (credentials: {
  readonly email: string
  readonly password: string
}) {
  const session = yield* YazioSession
  const sync = yield* YazioSync
  return yield* session.login(credentials).pipe(
    Effect.andThen(sync.trigger),
    Effect.as<YazioLoginResult>('connected'),
    Effect.catchTag('YazioError', (error) =>
      error.refused
        ? Effect.succeed<YazioLoginResult>('refused')
        : Effect.as(Effect.logError(`Yazio login failed: ${error.message}`), 'failed' as const)
    )
  )
})
