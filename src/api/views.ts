import { Clock, Effect, Option, Order, Schema, Array as Arr, Number as Num, pipe } from 'effect'

import { Anatomy, readableCatalog } from '../anatomy/anatomy.ts'
import { Assistant } from '../assistant/assistant.ts'
import { Blood } from '../blood/blood.ts'
import { Caffeine } from '../caffeine/caffeine.ts'
import type { Instant } from '../caffeine/intake.ts'
import { plannedOn, readWeek } from '../coach/read.ts'
import { moveRefusal, weekOf } from '../coach/week.ts'
import type { WeekInputs } from '../coach/week.ts'
import type { DayGarmin } from '../day/day.ts'
import { dayViewOf, eveningOf, strengthToday } from '../day/view.ts'
import { addDays, daysBetween, mondayOf, parisToday, parisWall } from '../days.ts'
import { Database } from '../db.ts'
import type { Feature } from '../features.ts'
import { Diary } from '../food/diary.ts'
import { mealAt } from '../food/food.ts'
import { longDay, shortDate, spanWords, withYear } from '../format.ts'
import { lantern } from '../game/lantern.ts'
import { Seasons } from '../game/seasons.ts'
import { explain, GarminLogin } from '../garmin/login.ts'
import { GarminSync } from '../garmin/sync.ts'
import { GarminWorkouts } from '../garmin/workouts.ts'
import { sumOf } from '../goals/adherence.ts'
import type { ActionAdherence, ShownWeek } from '../goals/adherence.ts'
import { metricsOf } from '../goals/facts.ts'
import { Goals } from '../goals/goals.ts'
import type { GoalView } from '../goals/plans.ts'
import { Screens } from '../goals/screens.ts'
import { bodyHistory } from '../journal/history.ts'
import { Memory } from '../memory/memory.ts'
import { PAIN_CAP } from '../morning/decision.ts'
import { overlapping, STATUS_WORDS } from '../morning/status.ts'
import type { StatusKey, StatusPeriod } from '../morning/status.ts'
import { Statuses } from '../morning/statuses.ts'
import { Nutrition } from '../nutrition/nutrition.ts'
import { OAuth } from '../oauth/oauth.ts'
import type { GrantView } from '../oauth/oauth.ts'
import { Proactive } from '../proactive/proactive.ts'
import { Profile } from '../profile/profile.ts'
import { runArea } from '../races/area.ts'
import { Areas } from '../races/areas.ts'
import { totals } from '../races/course.ts'
import { Races } from '../races/races.ts'
import type { Slug } from '../races/slug.ts'
import { Terrain } from '../races/terrain.ts'
import { boundsOf, demFor, orthoFor } from '../races/terrarium.ts'
import { Settings } from '../settings.ts'
import { Stats } from '../stats.ts'
import { stravaStatus } from '../strava/sync.ts'
import { moveLibrary } from '../strength/library.ts'
import type { LibraryQuery } from '../strength/library.ts'
import type { RunSource } from '../strength/log.ts'
import { daysApart } from '../strength/program.ts'
import { Strength } from '../strength/strength.ts'
import { Tools } from '../tools.ts'
import { projections as projectionsTo } from '../vision/projections.ts'
import { Weather } from '../weather/weather.ts'
import { withingsStatus } from '../withings/sync.ts'
import { yazioStatus } from '../yazio/sync.ts'

import { INSIGHT_MIN_DAYS } from './periods.ts'
import type { ANALYSIS_PERIODS, NUTRITION_SPANS, RUNS_SPANS, SLEEP_PERIODS } from './periods.ts'
import { BadRequest } from './tool.ts'

// What the web pages read, built over the app's services: each view is one call of the pages'
// RPC group (rpcs.ts names them and types their answers from here, rpc.ts answers them). Plain
// JSON data only.

// sync_runs.warnings: the JSON array the sync wrote
const decodeWarnings = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)))
const warningsOf = (warnings: string | null) =>
  warnings === null ? Effect.succeed([]) : Effect.orDie(decodeWarnings(warnings))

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

const garminView = Effect.gen(function* () {
  const login = yield* GarminLogin
  const sync = yield* GarminSync
  const runs = yield* sync.recent(8).pipe(Effect.orElseSucceed(() => []))
  return {
    session: yield* login.status,
    syncing: yield* sync.running,
    // The whole history asked and not fetched yet (see sync.ts)
    backfilling: yield* sync.backfilling,
    runs: yield* Effect.forEach(runs, (run) =>
      Effect.map(warningsOf(run.warnings), (warnings): SyncRunView => ({
        started_at: run.started_at,
        finished_at: run.finished_at,
        ok: run.ok,
        logged_out: run.logged_out,
        account: run.account,
        files_written: run.files_written,
        warnings,
        error: run.error,
      }))
    ),
  }
})

// The home page: the dashboard, the Garmin session and its syncs, today's caffeine. The sleep
// analysis runs once: « Ce matin » and the caffeine card's bedtime both read its plan
export const dashboard = Effect.gen(function* () {
  const stats = yield* Stats
  const { plan } = yield* stats.sleepInsights(INSIGHT_MIN_DAYS)
  const strength = yield* Settings.use((settings) => settings.enabled('strength'))
  return {
    dashboard: yield* stats.dashboard({ sleepPlan: plan, strength }),
    garmin: yield* garminView,
    caffeine: yield* Caffeine.use((caffeine) => caffeine.todayFrom(plan)),
  }
})
export type DashboardView = Effect.Success<typeof dashboard>

// The connection as the day says it: what it needs the owner for (no session, or one Garmin
// refused; a failed run is retried by the next one), and its last good sync (read on its own: the
// runs shown are the last eight, all failed after a long outage)
export const dayGarminOf = (
  garmin: Effect.Success<typeof garminView>,
  lastOk: string | null
): DayGarmin => {
  const last = Arr.findFirst(garmin.runs, (run) => run.finished_at !== null).pipe(Option.getOrNull)
  const connected = garmin.session.logged_in
  const trouble = () => {
    if (!connected) {
      return 'Garmin non connecté'
    }
    return last?.logged_out === true ? 'Session Garmin refusée' : null
  }
  return {
    connected,
    trouble: trouble(),
    syncing: garmin.syncing,
    last_ok: lastOk,
  }
}

const lastGoodSync = Effect.gen(function* () {
  const { sql } = yield* Database
  const [run] = yield* sql<{ readonly finished_at: string | null }>`
    SELECT finished_at FROM sync_runs WHERE ok = 1 ORDER BY id DESC LIMIT 1`
  return run?.finished_at ?? null
})

const left = (feature: Feature, error: unknown) =>
  Effect.as(Effect.logWarning(`the day leaves ${feature} out`, error), null)

// The new home page: the whole day in one call (see day/view.ts). The sleep analysis runs once;
// a part of the app that is off is not read
export const day = Effect.gen(function* () {
  const at = yield* Clock.currentTimeMillis
  const wall = parisWall(at)
  const today = wall.day
  const { features } = yield* Settings.use((settings) => settings.get)
  const on = (feature: Feature) => Arr.contains(features, feature)
  // A part that is off is not read; one that fails (a broken plan or file) is left out, so the
  // rest of the day stays up: its own page says why
  const when = <A, E, R>(feature: Feature, read: Effect.Effect<A, E, R>) =>
    on(feature) ? read.pipe(Effect.catch((error) => left(feature, error))) : Effect.succeed(null)
  const stats = yield* Stats
  // The sleep page's read: its usual night, and its analysis for the plan
  const sleep = yield* stats.sleep(INSIGHT_MIN_DAYS)
  const { plan } = sleep.insights
  const board = yield* stats.dashboard({ sleepPlan: plan, strength: on('strength') })
  const withings = yield* withingsStatus
  const goals = yield* when(
    'goals',
    Goals.use((service) => service.seen)
  )
  const views = goals === null ? null : Arr.map(goals.goals, (one) => one.view)
  const reads = goals === null ? null : Arr.map(goals.goals, ({ read }) => read)
  const races = yield* when(
    'races',
    Races.use((service) => service.list)
  )
  const today_on = on('today')
  const evening = eveningOf(at, today_on ? plan : null)
  const { morning } = board
  const view = dayViewOf({
    at,
    today_on,
    morning,
    sleep_plan: plan,
    night: board.night,
    sleep_usual_s: sleep.usual.sleep_s,
    facts: yield* stats.week(today),
    load: { last7: board.last7.training_load, before7: board.previous7.training_load },
    notes: on('journal') ? board.day.notes : [],
    pain_notes: on('body') ? board.day.notes : null,
    garmin: dayGarminOf(yield* garminView, yield* lastGoodSync),
    scale: withings.user_id !== null,
    weighed: board.day.weighed,
    food: yield* when(
      'nutrition',
      Effect.map(
        Nutrition.use((service) => service.view(90)),
        ({ target, eaten }) => ({
          target,
          eaten,
        })
      )
    ),
    caffeine: yield* when(
      'caffeine',
      Caffeine.use((caffeine) => caffeine.todayFrom(plan))
    ),
    things: yield* when(
      'memory',
      Memory.use((memory) => memory.list)
    ),
    goals: views,
    evening: {
      day: evening,
      goals:
        evening === today
          ? views
          : yield* when(
              'goals',
              Goals.use((service) => service.viewsOn(evening))
            ),
    },
    // Goals that do not read: no lantern, rather than one that forgets them
    lantern:
      on('goals') && goals === null
        ? null
        : yield* when('game', lantern({ wall, goals: reads, meals: on('nutrition') })),
    races,
    coach: yield* Proactive.use((coach) =>
      coach.queue({ at, today_on, morning, goals: views, races })
    ),
    kept: yield* Proactive.use((coach) => coach.kept(at)),
  })
  // Open-Meteo is asked only for a run or a walk left outside
  return view.outing === null
    ? view
    : {
        ...view,
        outing: { ...view.outing, weather: yield* Weather.use((service) => service.line) },
      }
})

// Why a period overlapping another of its kind is refused, said for the page (the store's words
// are the MCP's)
const overlapSaid = (other: StatusPeriod | undefined, today: string) => {
  if (other === undefined) {
    return 'Rien n’est gardé. Cette période en chevauche une autre de son genre.'
  }
  const span =
    other.to === undefined
      ? `depuis le ${withYear(longDay, other.from, today)}`
      : spanWords(longDay, other.from, other.to, today)
  return `Rien n’est gardé. Une période « ${STATUS_WORDS[other.kind]} » est déjà notée ${span}.`
}

// « Je ne me sens pas bien » and the like: set_status's period, its refusal said in French
export const setStatus = (status: StatusPeriod) =>
  Statuses.use((statuses) =>
    statuses
      .set(status)
      .pipe(
        Effect.catchTag('StatusRefused', () =>
          Effect.flatMap(Effect.all([statuses.list, parisToday]), ([list, today]) =>
            Effect.fail(
              new BadRequest({ message: overlapSaid(overlapping(list, status)[0], today) })
            )
          )
        )
      )
  )

// « C'est fini » on « Ce matin »: the period ends today (Paris)
export const endStatus = (key: StatusKey) =>
  Effect.flatMap(parisToday, (today) => Statuses.use((statuses) => statuses.end(key, today)))

// The connection page: Garmin's session and syncs, Withings with the callback to register in its
// developer app, exactly, Strava with the domain its API application asks for, and Yazio (null: not
// shown)
export const connections = (origin: string) =>
  Effect.all({
    garmin: garminView,
    withings: withingsStatus,
    strava: stravaStatus,
    yazio: yazioStatus,
  }).pipe(
    Effect.map(({ garmin, withings, strava, yazio }) => ({
      ...garmin,
      withings: { ...withings, redirect_uri: `${origin}/withings/callback` },
      strava: { ...strava, callback_domain: new URL(origin).hostname },
      yazio,
    }))
  )
export type ConnectionsView = Effect.Success<ReturnType<typeof connections>>
export type WithingsView = ConnectionsView['withings']
export type StravaView = ConnectionsView['strava']

// A login's step as the form shows it: in, a code asked, or why not
export type LoginAnswer =
  | { readonly status: 'logged_in'; readonly account: string }
  | { readonly status: 'mfa'; readonly id: string; readonly method: string }
  | { readonly status: 'error'; readonly message: string }

export const garminLogin = (credentials: { readonly email: string; readonly password: string }) =>
  GarminLogin.use((login) => login.start(credentials)).pipe(
    Effect.map((step): LoginAnswer =>
      step._tag === 'LoggedIn'
        ? { status: 'logged_in', account: step.account.full_name ?? step.account.display_name }
        : { status: 'mfa', id: step.id, method: step.method }
    ),
    Effect.catch((error) =>
      Effect.succeed<LoginAnswer>({ status: 'error', message: explain(error) })
    )
  )

export const garminMfa = (id: string, code: string) =>
  GarminLogin.use((login) => login.mfa(id, code)).pipe(
    Effect.map((account): LoginAnswer => ({
      status: 'logged_in',
      account: account.full_name ?? account.display_name,
    })),
    Effect.catch((error) =>
      Effect.succeed<LoginAnswer>({ status: 'error', message: explain(error) })
    )
  )

export const runs = (span: (typeof RUNS_SPANS)[number]) => Stats.use((stats) => stats.runs(span))
export type RunsView = Effect.Success<ReturnType<typeof runs>>

// Every activity, of one sport when asked
export const activities = (sport: string | null) => Stats.use((stats) => stats.activities(sport))
export type ActivitiesView = Effect.Success<ReturnType<typeof activities>>

// An activity, and for its 3D map (when it has a route) the elevation tiles and the aerial photos
// of its area, as a race's; null when there is none of that id
export const activity = (id: number) =>
  Effect.gen(function* () {
    const found = yield* Stats.use((stats) => stats.activity(id))
    if (found === null) {
      return null
    }
    const { bounds } = found
    if (bounds === null) {
      return { ...found, dem: null, ortho: null }
    }
    const terrain = yield* Terrain
    return {
      ...found,
      dem: demFor(yield* terrain.areas, bounds),
      ortho: orthoFor(yield* terrain.photos, bounds),
    }
  })
export type ActivityView = Effect.Success<ReturnType<typeof activity>>

export const sleep = (days: (typeof SLEEP_PERIODS)[number]) =>
  Stats.use((stats) => stats.sleep(days))
export type SleepView = Effect.Success<ReturnType<typeof sleep>>

// The weight trend over the span (days), today's target and the phase
export const nutrition = (span: (typeof NUTRITION_SPANS)[number]) =>
  Nutrition.use((service) => service.view(span))
export type NutritionView = Effect.Success<ReturnType<typeof nutrition>>

// The /repas page: a day's foods by meal against its target and its type (today by default, and
// for a day to come), the week up to it, the foods eaten often, the last day before today each meal was
// noted, whether Claude can read here; and today's alone, its supplements to take and a day of meal
// ideas
export const foodDay = (asked: string | undefined) =>
  Effect.gen(function* () {
    const now = parisWall(yield* Clock.currentTimeMillis)
    const today = now.day
    const day = asked === undefined || asked > today ? today : asked
    const view = yield* Nutrition.use((service) => service.view(90, day))
    return {
      today,
      day,
      // Today's meal by the clock, where a food goes by default; another day asks for it
      meal: day === today ? mealAt(now.clock) : null,
      target: view.target,
      type: view.day.type,
      eaten: view.eaten,
      days: view.eaten_days,
      recents: yield* Diary.use((diary) => diary.recents),
      again: yield* Diary.use((diary) => diary.lastDays),
      assistant: Option.isSome(yield* Assistant),
      supplements: day === today ? view.supplements : null,
      ideas: day === today ? view.ideas : null,
    }
  })
export type FoodDayView = Effect.Success<ReturnType<typeof foodDay>>

// The Renfo page: the programme, the week placed, the sessions done, the pains against the week
export const strength = (variant: 'gym' | 'maison') =>
  Strength.use((service) => service.view(variant))
export type StrengthView = Effect.Success<ReturnType<typeof strength>>

// The session player: a session's steps, its exercises and their next loads; null when there is
// no session of that id
// light: the exercises the morning's lighter version regresses (lighter.ts), else the session as
// prescribed
export const strengthRun = (
  source: RunSource,
  id: string,
  variant: 'gym' | 'maison',
  light: ReadonlyArray<string> | null
) => Strength.use((service) => service.run(source, id, variant, light))
export type StrengthRunView = Effect.Success<ReturnType<typeof strengthRun>>

// Every exercise the app runs, with how it is shown done (the exercises' page)
export const strengthLibrary = Strength.use((service) => service.library)
export type StrengthLibraryView = Effect.Success<typeof strengthLibrary>

// Every exercise a free session can note, with its last time
export const strengthChoices = Strength.use((service) => service.choices)
export type StrengthChoicesView = Effect.Success<typeof strengthChoices>

// The exercise library, by muscle, equipment and words
export const strengthMoves = (query: LibraryQuery) => Effect.sync(() => moveLibrary(query))
export type StrengthMovesView = Effect.Success<ReturnType<typeof strengthMoves>>

// A race: get_race's view, its course point by point (every 25 m: lon, lat, altitude, metres
// from the start, predicted seconds or null) for the map and the profile, the elevation tiles
// to draw it on and the aerial photos to drape on them (or none), and the course's box for the
// map's first view; null when there is no race of that slug
export const race = (slug: Slug) =>
  Effect.map(
    Races.use((service) => service.get(slug)),
    Option.match({
      onNone: () => null,
      onSome: ({ view, course, dem, ortho, times }) => ({
        view,
        dem,
        ortho,
        bounds: boundsOf(course),
        track: Arr.map(
          course,
          (p, i) =>
            [
              Num.round(p.lon, 6),
              Num.round(p.lat, 6),
              Num.round(p.ele, 1),
              Math.round(p.d),
              times === null ? null : Math.round(times.t[i] ?? 0),
            ] as const
        ),
      }),
    })
  )
export type RaceView = Effect.Success<ReturnType<typeof race>>

// The /races page: the races by date, and the next one in full, its profile drawn over the others
export const races = Effect.gen(function* () {
  const listed = yield* Races.use((service) => service.list)
  const today = yield* parisToday
  const next = Arr.findFirst(listed, (one) => one._tag === 'Race' && one.date >= today)
  return { races: listed, next: Option.isNone(next) ? null : yield* race(next.value.slug) }
})
export type RacesView = Effect.Success<typeof races>

// The /objectifs page and the home page's actions: each goal as of today, now (epoch ms), today, the
// metrics a plan may use (those of the parts on), whether the levels are on, the season under way, and
// whether Claude can propose plans (the server's sign-in)
export const goals = Effect.gen(function* () {
  const { features } = yield* Settings.use((settings) => settings.get)
  const seen = yield* Goals.use((service) => service.seen)
  return {
    today: parisWall(seen.at).day,
    goals: Arr.map(seen.goals, ({ view }) => view),
    metrics: metricsOf(features),
    progression: features.includes('game'),
    season: yield* Seasons.use((service) => service.tag),
    // What a goal shows over its card, and when all this was read, for the ids a page gives
    screens: yield* Screens.use((service) => service.views(seen)),
    at: seen.at,
    assistant: Option.isSome(yield* Assistant),
    // Whether these questions carry what the owner keeps about themselves
    about: Arr.isReadonlyArrayNonEmpty(yield* Profile.use((profile) => profile.told('plans'))),
  }
})
export type GoalsView = Effect.Success<typeof goals>

// The /progression/bilan page: a season that is over, null before its end or for none of that id, and
// whether Claude can draft what one keeps of it (the server's sign-in)
export const seasonReview = (id: Instant) =>
  Effect.gen(function* () {
    return {
      today: yield* parisToday,
      report: yield* Seasons.use((service) => service.report(id)),
      assistant: Option.isSome(yield* Assistant),
    }
  })
export type SeasonReviewView = Effect.Success<ReturnType<typeof seasonReview>>

// The /cafe page: 30 days of caffeine, today's curve, the nights compared
export const caffeine = Caffeine.use((service) => service.page)
export type CaffeineView = Effect.Success<typeof caffeine>

// The /projections page: the next race's time and the weight if the last weeks go on, the load
// where the planned sessions take it. The races are read while their part is on only: off, the
// time is the marathon's, carried nowhere.
export const projections = Effect.gen(function* () {
  const races = (yield* Settings.use((settings) => settings.enabled('races')))
    ? yield* Races.use((service) => service.list)
    : []
  return yield* projectionsTo(races)
})
export type ProjectionsView = Effect.Success<typeof projections>

// The /analyses page: the nights against bedtime, duration, regularity, the training load of the
// day before, dinner and the notes, and against the caffeine left at bedtime
export const analyses = (days: (typeof ANALYSIS_PERIODS)[number]) =>
  Effect.all({
    sleep: Stats.use((stats) => stats.sleepInsights(days)),
    caffeine: Caffeine.use((service) => Effect.map(service.sleep, (sleep) => sleep.comparison)),
  })
export type AnalysesView = Effect.Success<ReturnType<typeof analyses>>

// A map area of IGN relief and photos (races/areas.ts): a race's course or a past run's track,
// named by the server and boxed from its own course or track, never from anything the page sends
export type AreaTarget = { readonly race: Slug } | { readonly activity: number }

const nameOf = (areas: Areas['Service'], target: AreaTarget) =>
  'race' in target ? areas.raceArea(target.race) : Effect.succeed(runArea(target.activity))

// The box of the course or the track; none without one
const boxOf = (target: AreaTarget) =>
  'race' in target
    ? Effect.map(
        Races.use((service) => service.get(target.race)),
        Option.match({ onNone: () => null, onSome: ({ course }) => totals(course).bbox })
      )
    : Effect.map(
        Stats.use((stats) => stats.activity(target.activity)),
        (found) => found?.bounds ?? null
      )

// How the area's download goes: none before one since the server started
export const area = (target: AreaTarget) =>
  Areas.use((areas) => Effect.flatMap(nameOf(areas, target), (name) => areas.progress(name)))

// The area downloaded, in the background (only what no local area holds yet): its progress,
// none for a race or an activity without a course or a route
export const buildArea = (target: AreaTarget) =>
  Effect.gen(function* () {
    const bbox = yield* boxOf(target)
    if (bbox === null) {
      return null
    }
    return yield* Areas.use((areas) =>
      Effect.flatMap(nameOf(areas, target), (name) => areas.build(name, bbox))
    )
  })
export type AreaView = Effect.Success<ReturnType<typeof buildArea>>

// The applications allowed on the MCP through OAuth (see oauth/oauth.ts), and the MCP's URL to
// give to a client
export interface AccessView {
  readonly mcp: string
  readonly grants: ReadonlyArray<GrantView>
}

export const access = (origin: string) =>
  Effect.map(
    OAuth.use((oauth) => oauth.grants),
    (grants): AccessView => ({ mcp: `${origin}/mcp`, grants })
  )

// The pains pinned on the body map over the last `days` days, by day and by structure
export const bodyHistoryOf = (days: number) =>
  Effect.gen(function* () {
    const { from, to, notes } = yield* Tools.use((tools) => tools.bodyNotes(days))
    const catalog = yield* Anatomy.use(readableCatalog)
    return bodyHistory({ from, to }, notes, catalog)
  })
export type BodyHistoryView = Effect.Success<ReturnType<typeof bodyHistoryOf>>

// The /bilans page: the test of the day asked, else the latest (null: none yet), the server's day,
// and whether Claude can read here
export const blood = (asked: string | undefined) =>
  Effect.gen(function* () {
    return {
      today: parisWall(yield* Clock.currentTimeMillis).day,
      test: yield* Blood.use((service) => service.view(asked ?? null)),
      assistant: Option.isSome(yield* Assistant),
    }
  })
export type BloodView = Effect.Success<ReturnType<typeof blood>>

// The /memoire page and its box on the home page: every thing, and the server's clock, by which
// the page makes its lists (what is late, due today, to come)
export const memory = Effect.gen(function* () {
  return {
    at: yield* Clock.currentTimeMillis,
    things: yield* Memory.use((service) => service.list),
  }
})
export type MemoryView = Effect.Success<typeof memory>

// The /memoire/profil page: what is kept of the owner and what Claude proposes, today, by which a date of
// another year says it, and the parts on, which say what the coach uses it for
export const profile = Effect.gen(function* () {
  return {
    today: yield* parisToday,
    facts: yield* Profile.use((service) => service.all),
    features: (yield* Settings.use((settings) => settings.get)).features,
  }
})
export type ProfileView = Effect.Success<typeof profile>

type WeekGoals = NonNullable<WeekInputs['goals']>

// Those in front, then those nothing was said of
const frontFirst = Order.mapInput(Order.Number, ({ priority }: GoalView) =>
  ['focus', null, 'maintain'].indexOf(priority)
)

// What a goal needs now, to change next week: the short version is for the days of a trip
const leverShown = ({ followed }: GoalView) =>
  (followed?.nudge?.kind === 'lever' || followed?.nudge?.kind === 'ask') &&
  followed.lever?.kind !== 'use_short'
    ? followed.lever
    : null

// That of the first of these goals that has one: one only kept going never has (goals/nudge.ts)
const leverIn = (goals: ReadonlyArray<GoalView>): WeekGoals['lever'] =>
  pipe(
    Arr.flatMap(goals, (goal) => {
      const lever = leverShown(goal)
      return lever === null
        ? []
        : [{ goal: goal.id, title: goal.title, fact: lever.fact, idea: lever.idea }]
    }),
    Arr.head,
    Option.getOrNull
  )

// How much of an action was done; nothing without a dose at the week's end, or when it was asked nothing
const doneOver = (name: string, { days, rate }: ShownWeek): WeekGoals['figures'] => {
  const dose = Option.getOrNull(Arr.last(days))?.dose ?? null
  const amount = Num.sumAll(
    Arr.map(days, (day) => (day.dose?.unit === dose?.unit ? (day.amount ?? 0) : 0))
  )
  return dose === null || rate.due === 0 ? [] : [{ name, amount, dose, rate }]
}

const GOAL_FIGURES = 2

// The open goals over a week: their actions, each against its times a week, how much was done of two
// with a dose, and what one of them needs this week. Of a week older than the last one, or to come,
// nothing is said
export const goalsOver = (
  goals: ReadonlyArray<GoalView>,
  week: string,
  today: string
): WeekGoals => {
  const monday = mondayOf(today)
  const weekOfAction = ({ this_week, series }: ActionAdherence): ShownWeek | null => {
    if (week === monday) {
      return this_week
    }
    return week === addDays(monday, -7) ? series.last : null
  }
  const open = Arr.sort(
    Arr.filter(goals, (goal) => goal.state.kind === 'open'),
    frontFirst
  )
  const over = pipe(
    open,
    Arr.flatMap((goal) => goal.followed?.adherence.actions ?? []),
    Arr.flatMap((row) => {
      const shown = weekOfAction(row)
      return shown === null ? [] : [{ name: row.action.text, shown }]
    })
  )
  return {
    ...sumOf(Arr.map(over, ({ shown }) => shown.rate)),
    lever: week === monday ? leverIn(open) : null,
    figures: Arr.take(
      Arr.flatMap(over, ({ name, shown }) => doneOver(name, shown)),
      GOAL_FIGURES
    ),
  }
}

// The week's page (/semaine): the week of the Monday asked (this one by default) as the coach reads
// it (coach/week.ts), each optional part read only while it is on. Today's decision is the
// morning's, as on the home page, and is said with « Aujourd'hui » on.
export const week = (asked: string | undefined) =>
  Effect.gen(function* () {
    const today = yield* parisToday
    const monday = asked ?? mondayOf(today)
    const { features } = yield* Settings.use((settings) => settings.get)
    const on = (feature: Feature) => Arr.contains(features, feature)
    const read = yield* readWeek(monday)
    const current = monday === mondayOf(today)
    const morning = current
      ? yield* Stats.use((stats) => stats.morning(today, { strength: on('strength') }))
      : null
    // A part's broken file leaves its line out: its own page says why
    const nutrition = on('nutrition')
      ? yield* Nutrition.use((service) => service.view(90)).pipe(
          Effect.catchTag('NutritionError', () => Effect.succeed(null))
        )
      : null
    // The strength history's weeks run up to today's: back to the week asked, none for one to come
    const back = Math.max(daysBetween(monday, mondayOf(today)) / 7, 0)
    const target = on('strength')
      ? yield* Strength.use((service) =>
          Effect.all([service.history(back + 1), service.program])
        ).pipe(
          Effect.map(([history, { program }]) => ({
            target: history.target,
            days_apart: daysApart(program),
            done: Arr.findFirst(history.weeks, (count) => count.week === monday).pipe(
              Option.map((count) => count.sessions),
              Option.getOrElse(() => 0)
            ),
          })),
          Effect.catchTag('StrengthError', () => Effect.succeed(null))
        )
      : null
    const catalog = on('body') && read.pains.length > 0 ? yield* Anatomy.use(readableCatalog) : null
    return weekOf({
      week: monday,
      today,
      first_day: read.first_day,
      last_planned: read.last_planned,
      planned: read.planned,
      activities: read.activities,
      nights: read.nights,
      statuses: on('today') ? yield* Statuses.use((statuses) => statuses.list) : [],
      decision: on('today') ? (morning?.decision.text ?? null) : null,
      player: on('strength') && morning !== null ? strengthToday(morning) : null,
      strength: target,
      pains: on('body')
        ? Arr.map(
            Arr.filter(
              bodyHistory({ from: monday, to: addDays(monday, 6) }, read.pains, catalog).structures,
              (trend) => trend.max_pain >= PAIN_CAP
            ),
            (trend) => ({ label: trend.names?.label ?? trend.structure, worst: trend.max_pain })
          )
        : null,
      goals: on('goals')
        ? goalsOver(yield* Goals.use((service) => service.views), monday, today)
        : null,
      // Its trend is today's: nothing to say of another week
      weight:
        current && nutrition?.trend.kind === 'measured'
          ? { kg_per_week: nutrition.trend.kg_per_week }
          : null,
      protein:
        nutrition === null ? null : { target_g: nutrition.plan.protein_g, days: read.protein },
      races: on('races')
        ? Arr.flatMap(yield* Races.use((service) => service.list), (race) =>
            race._tag === 'Race' ? [{ slug: race.slug, name: race.name, date: race.date }] : []
          )
        : null,
    })
  })
export type WeekView = Effect.Success<ReturnType<typeof week>>

// « Déplacer » on the week's page: a session still to come to another day of its week or the next,
// refused in French before anything leaves (coach/week.ts's moveRefusal), then moved on Garmin's
// calendar as the MCP's move_workout moves it
export const moveWorkout = (move: {
  readonly schedule_id: number
  readonly name: string
  readonly from: string
  readonly to: string
}) =>
  Effect.gen(function* () {
    const refusal = moveRefusal({
      today: yield* parisToday,
      from: move.from,
      to: move.to,
      taken: yield* plannedOn(move.to),
    })
    if (refusal !== null) {
      return yield* new BadRequest({ message: refusal })
    }
    // Garmin's own words go to the log; the athlete reads what happened, in French
    yield* GarminWorkouts.use((workouts) => workouts.move(move)).pipe(
      Effect.tapError((error) => Effect.logWarning('Garmin refused a move', error.message)),
      Effect.mapError(
        ({ both_days }) =>
          new BadRequest({
            message:
              both_days === true
                ? `La séance est bien au ${shortDate(move.to)}, mais Garmin n’a pas retiré celle du ${shortDate(move.from)}. Supprime-la dans Garmin Connect.`
                : 'Garmin n’a pas déplacé la séance. Regarde ton calendrier Garmin avant de réessayer.',
          })
      )
    )
  })

// « Dis-moi »: whether Claude reads here (the server's sign-in), and the parts on, which say what
// the field keeps and which shortcuts it shows
export const sayBox = Effect.gen(function* () {
  return {
    assistant: Option.isSome(yield* Assistant),
    features: (yield* Settings.use((settings) => settings.get)).features,
    // Whether a question carries what the owner keeps about themselves
    about: Arr.isReadonlyArrayNonEmpty(yield* Profile.use((service) => service.told('answers'))),
  }
})
export type SayBoxView = Effect.Success<typeof sayBox>
