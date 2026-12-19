import { Effect, Option, Schema } from 'effect'

import { Caffeine } from '../caffeine/caffeine.ts'
import { InstantSchema } from '../caffeine/intake.ts'
import { parisToday } from '../days.ts'
import { explain, GarminLogin } from '../garmin/login.ts'
import { GarminSync } from '../garmin/sync.ts'
import { STATUS_KINDS, StatusDay } from '../morning/status.ts'
import { Statuses } from '../morning/statuses.ts'
import { Nutrition } from '../nutrition/nutrition.ts'
import { type GrantView, OAuth } from '../oauth/oauth.ts'
import { SlugSchema } from '../races/race.ts'
import { Races } from '../races/races.ts'
import { Terrain } from '../races/terrain.ts'
import { boundsOf, demFor, orthoFor } from '../races/terrarium.ts'
import { Stats } from '../stats.ts'
import { StravaSession } from '../strava/session.ts'
import { type StravaStatus, stravaStatus, StravaSync } from '../strava/sync.ts'
import { moveLibrary } from '../strength/library.ts'
import { ExerciseId, LOG_SOURCES, SessionLogJson } from '../strength/log.ts'
import { Logbook } from '../strength/logbook.ts'
import { Strength } from '../strength/strength.ts'
import { projections } from '../vision/projections.ts'
import { WithingsSession } from '../withings/session.ts'
import { type WithingsStatus, withingsStatus, WithingsSync } from '../withings/sync.ts'
import { YazioSession } from '../yazio/session.ts'
import { loginYazio, yazioStatus, YazioSync } from '../yazio/sync.ts'

import { areas } from './areas.ts'
import { base, standard } from './base.ts'
import {
  ANALYSIS_PERIODS,
  INSIGHT_MIN_DAYS,
  NUTRITION_SPANS,
  RUNS_SPANS,
  SLEEP_PERIODS,
} from './periods.ts'

// sync_runs.warnings: the JSON array the sync wrote
const decodeWarnings = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Schema.String)))

// The web pages' calls (RPC only, behind the web session): their loaders and buttons, through the
// typed client (client.ts)

export interface SyncRunView {
  readonly started_at: string
  readonly finished_at: string | null
  readonly ok: boolean | null
  readonly logged_out: boolean
  readonly account: string | null
  readonly files_written: number | null
  readonly warnings: ReadonlyArray<string>
  readonly error: string | null
}

export interface GarminView {
  readonly session: {
    readonly logged_in: boolean
    readonly account: { readonly display_name: string; readonly full_name: string | null } | null
    readonly expires_at: string | null
    readonly saved_at: string | null
    readonly refreshable: boolean
  }
  readonly syncing: boolean
  // The whole history asked and not fetched yet (see sync.ts)
  readonly backfilling: boolean
  readonly runs: ReadonlyArray<SyncRunView>
}

export interface WithingsView extends WithingsStatus {
  // The callback to register in the Withings developer app, exactly
  readonly redirect_uri: string
}

export interface StravaView extends StravaStatus {
  // The « Authorization Callback Domain » to register in the Strava API application, exactly
  readonly callback_domain: string
}

export type LoginAnswer =
  | { readonly status: 'logged_in'; readonly account: string }
  | { readonly status: 'mfa'; readonly id: string; readonly method: string }
  | { readonly status: 'error'; readonly message: string }

export interface AccessView {
  // The MCP's URL, to give to a client
  readonly mcp: string
  readonly grants: ReadonlyArray<GrantView>
}

const garminView = Effect.gen(function* () {
  const login = yield* GarminLogin
  const sync = yield* GarminSync
  const runs = yield* sync.recent(8).pipe(Effect.orElseSucceed(() => []))
  return {
    session: yield* login.status,
    syncing: yield* sync.running,
    backfilling: yield* sync.backfilling,
    runs: runs.map((run) => ({
      started_at: run.started_at,
      finished_at: run.finished_at,
      ok: run.ok,
      logged_out: run.logged_out,
      account: run.account,
      files_written: run.files_written,
      warnings: run.warnings === null ? [] : decodeWarnings(run.warnings),
      error: run.error,
    })),
  } satisfies GarminView
})

const withingsView = (origin: string) =>
  Effect.map(withingsStatus, (status): WithingsView => ({
    ...status,
    redirect_uri: `${origin}/withings/callback`,
  }))

const stravaView = (origin: string) =>
  Effect.map(stravaStatus, (status): StravaView => ({
    ...status,
    callback_domain: new URL(origin).hostname,
  }))

const Text = (max: number) => Schema.String.check(Schema.isMaxLength(max))

export const web = {
  dashboard: base.handler(({ context }) =>
    context.run(
      Effect.gen(function* () {
        const stats = yield* Stats
        // The sleep analysis once: the morning and the caffeine card both read its plan
        const { plan } = yield* stats.sleepInsights(INSIGHT_MIN_DAYS)
        return {
          dashboard: yield* stats.dashboard(plan),
          garmin: yield* garminView,
          caffeine: yield* Caffeine.use((caffeine) => caffeine.todayFrom(plan)),
        }
      })
    )
  ),

  // The home page's « c'est fini »: the status period ends today (its last day)
  statusEnd: base
    .input(standard(Schema.Struct({ from: StatusDay, kind: Schema.Literals(STATUS_KINDS) })))
    .handler(({ input, context }) =>
      context.run(
        Effect.gen(function* () {
          const today = yield* parisToday
          return yield* Statuses.use((statuses) => statuses.end(input, today))
        })
      )
    ),

  garmin: base.handler(({ context }) =>
    context.run(
      Effect.all({
        garmin: garminView,
        withings: withingsView(context.origin),
        strava: stravaView(context.origin),
        yazio: yazioStatus,
      }).pipe(
        Effect.map(({ garmin, withings, strava, yazio }) => ({
          ...garmin,
          withings,
          strava,
          yazio,
        }))
      )
    )
  ),

  withingsLogout: base.handler(({ context }) =>
    context.run(WithingsSession.use((session) => session.clear))
  ),

  stravaLogout: base.handler(({ context }) =>
    context.run(StravaSession.use((session) => session.clear))
  ),

  // The email and password go to Yazio once, for its tokens: neither is kept
  yazioLogin: base
    .input(standard(Schema.Struct({ email: Text(512), password: Text(512) })))
    .handler(({ input, context }) => context.run(loginYazio(input))),

  yazioLogout: base.handler(({ context }) =>
    context.run(YazioSession.use((session) => session.clear))
  ),

  garminLogin: base
    .input(standard(Schema.Struct({ email: Text(512), password: Text(512) })))
    .handler(({ input, context }) =>
      context.run(
        GarminLogin.use((login) => login.start(input)).pipe(
          Effect.map((step): LoginAnswer =>
            step._tag === 'LoggedIn'
              ? {
                  status: 'logged_in',
                  account: step.account.full_name ?? step.account.display_name,
                }
              : { status: 'mfa', id: step.id, method: step.method }
          ),
          Effect.catch((error) =>
            Effect.succeed<LoginAnswer>({ status: 'error', message: explain(error) })
          )
        )
      )
    ),

  garminMfa: base
    .input(standard(Schema.Struct({ id: Text(64), code: Text(16) })))
    .handler(({ input, context }) =>
      context.run(
        GarminLogin.use((login) => login.mfa(input.id, input.code)).pipe(
          Effect.map((account): LoginAnswer => ({
            status: 'logged_in',
            account: account.full_name ?? account.display_name,
          })),
          Effect.catch((error) =>
            Effect.succeed<LoginAnswer>({ status: 'error', message: explain(error) })
          )
        )
      )
    ),

  garminLogout: base.handler(({ context }) =>
    context.run(GarminLogin.use((login) => login.logout))
  ),

  syncNow: base.handler(({ context }) =>
    context.run(
      Effect.all(
        [
          GarminSync.use((sync) => sync.trigger),
          WithingsSync.use((sync) => sync.trigger),
          StravaSync.use((sync) => sync.trigger),
          YazioSync.use((sync) => sync.trigger),
        ],
        { discard: true }
      )
    )
  ),

  // The whole history, from the oldest activity: in the background, resumed until it completes
  backfill: base.handler(({ context }) => context.run(GarminSync.use((sync) => sync.backfill))),

  runs: base
    .input(standard(Schema.Struct({ span: Schema.Literals(RUNS_SPANS) })))
    .handler(({ input, context }) => context.run(Stats.use((stats) => stats.runs(input.span)))),

  // Every activity, of one sport when asked (a Connect type: letters and underscores)
  activities: base
    .input(
      standard(
        Schema.Struct({
          sport: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[a-z_]{1,40}$/u))),
        })
      )
    )
    .handler(({ input, context }) =>
      context.run(Stats.use((stats) => stats.activities(input.sport)))
    ),

  // An activity, and for its 3D map (when it has a route) the elevation tiles and the aerial photos
  // of its area, as a race's
  activity: base
    .input(standard(Schema.Struct({ id: Schema.Int.check(Schema.isGreaterThan(0)) })))
    .handler(({ input, context }) =>
      context.run(
        Effect.gen(function* () {
          const activity = yield* Stats.use((stats) => stats.activity(input.id))
          if (activity === null) return null
          const { bounds } = activity
          if (bounds === null) return { ...activity, dem: null, ortho: null }
          const terrain = yield* Terrain
          return {
            ...activity,
            dem: demFor(yield* terrain.areas, bounds),
            ortho: orthoFor(yield* terrain.photos, bounds),
          }
        })
      )
    ),

  sleep: base
    .input(standard(Schema.Struct({ days: Schema.Literals(SLEEP_PERIODS) })))
    .handler(({ input, context }) => context.run(Stats.use((stats) => stats.sleep(input.days)))),

  // The weight trend over the span (days), today's target and the phase
  nutrition: base
    .input(standard(Schema.Struct({ span: Schema.Literals(NUTRITION_SPANS) })))
    .handler(({ input, context }) =>
      context.run(Nutrition.use((nutrition) => nutrition.view(input.span)))
    ),

  // The Renfo page: the programme, the week placed, the sessions done, the pains against the week
  strength: base
    .input(standard(Schema.Struct({ variant: Schema.Literals(['gym', 'maison']) })))
    .handler(({ input, context }) =>
      context.run(Strength.use((strength) => strength.view(input.variant)))
    ),

  // The session player: a session's steps, its exercises and their next loads; null when there is
  // no session of that id
  strengthRun: base
    .input(
      standard(
        Schema.Struct({
          source: Schema.Literals(LOG_SOURCES),
          id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9-]{1,40}$/u)),
          variant: Schema.Literals(['gym', 'maison']),
          // The morning's lighter version, these exercises regressed (lighter.ts); none: as planned
          light: Schema.optionalKey(Schema.Array(ExerciseId).check(Schema.isMaxLength(40))),
        })
      )
    )
    .handler(({ input, context }) =>
      context.run(
        Strength.use((strength) =>
          strength.run(input.source, input.id, input.variant, input.light ?? null)
        )
      )
    ),

  // Every exercise the app runs, with how it is shown done (the exercises' page)
  strengthLibrary: base.handler(({ context }) =>
    context.run(Strength.use((strength) => strength.library))
  ),

  // The exercise library, by muscle, equipment and words (strength/library.ts)
  moveLibrary: base
    .input(
      standard(
        Schema.Struct({
          muscle: Schema.NullOr(Text(40)),
          equipment: Schema.NullOr(Text(40)),
          text: Schema.NullOr(Text(80)),
        })
      )
    )
    .handler(({ input }) => moveLibrary(input)),

  // A session done in the player, into the logbook (its file, then its rows)
  strengthSave: base
    .input(standard(SessionLogJson))
    .handler(({ input, context }) => context.run(Logbook.use((logbook) => logbook.save(input)))),

  // A session of the logbook removed, by its time
  strengthDelete: base
    .input(standard(Schema.Struct({ time: InstantSchema })))
    .handler(({ input, context }) =>
      context.run(Logbook.use((logbook) => logbook.remove(input.time)))
    ),

  // A machine's settings (its seat, its pin; its load steps), empty to forget them
  strengthMachine: base
    .input(
      standard(
        Schema.Struct({
          exercise: ExerciseId,
          note: Schema.NullOr(Text(200)),
          step_kg: Schema.NullOr(
            Schema.Finite.check(Schema.isBetween({ minimum: 0.25, maximum: 25 }))
          ),
        })
      )
    )
    .handler(({ input, context }) =>
      context.run(
        Logbook.use((logbook) =>
          logbook.setMachine(input.exercise, {
            note: input.note === null || input.note.trim() === '' ? null : input.note.trim(),
            step_kg: input.step_kg,
          })
        )
      )
    ),

  races: base.handler(({ context }) => context.run(Races.use((races) => races.list))),

  // The /projections page: the next race's time and weight if the last weeks go on, the load where
  // the planned sessions take it
  projections: base.handler(({ context }) =>
    context.run(Races.use((races) => races.list).pipe(Effect.flatMap(projections)))
  ),

  // The /analyses page: the nights against bedtime, duration, regularity, dinner, the day's load
  // and the notes, and against the caffeine left at bedtime
  analyses: base
    .input(standard(Schema.Struct({ days: Schema.Literals(ANALYSIS_PERIODS) })))
    .handler(({ input, context }) =>
      context.run(
        Effect.all({
          sleep: Stats.use((stats) => stats.sleepInsights(input.days)),
          caffeine: Caffeine.use((caffeine) => caffeine.sleep).pipe(
            Effect.map(({ comparison }) => comparison)
          ),
        })
      )
    ),

  // The /cafe page: 30 days of caffeine and today's curve
  caffeine: base.handler(({ context }) => context.run(Caffeine.use((caffeine) => caffeine.page))),

  // A race: get_race's view, its course point by point (every 25 m: lon, lat, altitude, metres
  // from the start, predicted seconds or null) for the map and the profile, the elevation tiles
  // to draw it on and the aerial photos to drape on them (or none), and the course's box for the
  // map's first view
  race: base.input(standard(Schema.Struct({ slug: SlugSchema }))).handler(({ input, context }) =>
    context.run(
      Effect.map(
        Races.use((races) => races.get(input.slug)),
        Option.match({
          onNone: () => null,
          onSome: ({ view, course, dem, ortho, times }) => ({
            view,
            dem,
            ortho,
            bounds: boundsOf(course),
            track: course.map(
              (p, i) =>
                [
                  Math.round(p.lon * 1e6) / 1e6,
                  Math.round(p.lat * 1e6) / 1e6,
                  Math.round(p.ele * 10) / 10,
                  Math.round(p.d),
                  times === null ? null : Math.round(times.t[i] ?? 0),
                ] as const
            ),
          }),
        })
      )
    )
  ),

  // A race's or a past run's map area of IGN relief and photos: its download and its progress
  ...areas,

  // The applications allowed on the MCP through OAuth (see oauth/oauth.ts)
  access: base.handler(({ context }) =>
    context.run(
      Effect.map(
        OAuth.use((oauth) => oauth.grants),
        (grants): AccessView => ({ mcp: `${context.origin}/mcp`, grants })
      )
    )
  ),

  revokeAccess: base
    .input(standard(Schema.Struct({ id: Text(64) })))
    .handler(({ input, context }) =>
      context.run(OAuth.use((oauth) => oauth.revokeGrant(input.id)))
    ),
}
