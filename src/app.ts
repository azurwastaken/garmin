import { Layer } from 'effect'

import { Anatomy } from './anatomy/anatomy.ts'
import { Assistant } from './assistant/assistant.ts'
import { Auth } from './auth.ts'
import { Blood } from './blood/blood.ts'
import { Caffeine } from './caffeine/caffeine.ts'
import { Experiments } from './experiments/experiments.ts'
import { Diary } from './food/diary.ts'
import { Products } from './food/products.ts'
import { Seasons } from './game/seasons.ts'
import { GarminApi } from './garmin/api.ts'
import { GarminCourses } from './garmin/courses.ts'
import { GarminLogin } from './garmin/login.ts'
import { GarminSession } from './garmin/session.ts'
import { GarminSync } from './garmin/sync.ts'
import { GarminWorkouts } from './garmin/workouts.ts'
import { Goals } from './goals/goals.ts'
import { Screens } from './goals/screens.ts'
import { Ingest, Storage } from './ingest.ts'
import { Journal } from './journal/log.ts'
import { Platform } from './main.ts'
import { Meals } from './meals/meals.ts'
import { Memory } from './memory/memory.ts'
import { Statuses } from './morning/statuses.ts'
import { Measurements } from './nutrition/measurements.ts'
import { Nutrition } from './nutrition/nutrition.ts'
import { OAuth } from './oauth/oauth.ts'
import { Proactive } from './proactive/proactive.ts'
import { Profile } from './profile/profile.ts'
import { Areas } from './races/areas.ts'
import { Races } from './races/races.ts'
import { Terrain } from './races/terrain.ts'
import { Reader } from './reader.ts'
import { Settings } from './settings.ts'
import { Stats } from './stats.ts'
import { StravaSession } from './strava/session.ts'
import { StravaSync } from './strava/sync.ts'
import { DemoMedia } from './strength/demo-media.ts'
import { Logbook } from './strength/logbook.ts'
import { Strength } from './strength/strength.ts'
import { Tools } from './tools.ts'
import { Weather } from './weather/weather.ts'
import { WithingsSession } from './withings/session.ts'
import { WithingsSync } from './withings/sync.ts'
import { YazioSession } from './yazio/session.ts'
import { YazioSync } from './yazio/sync.ts'

// The app's layers, composed once: the server, the CLIs, scripts and tests pick the part they need.
// Each part leaves the platform (files, child processes, HTTP) and the config open, so a test gives
// it a stubbed HTTP client and a temporary directory; `App` and main.ts's `runMain` give it Node's.

// SQLite and the ingest of data/ into it, defined beside the ingest's CLI (see ingest.ts)

// The Garmin account: its session (a file of its own), the API, the sync into data/ and SQLite,
// the login (web and CLI), the workouts written to its calendar and the courses sent to the watch
// (the MCP's)
export const Garmin = Layer.mergeAll(
  GarminLogin.layer,
  GarminWorkouts.layer,
  GarminCourses.layer
).pipe(
  Layer.provideMerge(GarminSync.layer),
  Layer.provideMerge(GarminApi.layer),
  Layer.provideMerge(GarminSession.layer),
  Layer.provideMerge(Storage)
)

// The Withings account (a scale's weigh-ins): its session (a file of its own), its sync into data/
// and SQLite, on a loop of its own
export const Withings = WithingsSync.layer.pipe(
  Layer.provideMerge(WithingsSession.layer),
  Layer.provideMerge(Storage)
)

// The Strava account the watch's activities are sent to: its session (a file of its own), its
// sends on a loop of their own, which syncs Garmin when it has a new activity
export const Strava = StravaSync.layer.pipe(
  Layer.provideMerge(StravaSession.layer),
  Layer.provideMerge(Garmin)
)

// The Yazio account (a food diary): its session (a file of its own), its sync, as Withings'
export const Yazio = YazioSync.layer.pipe(
  Layer.provideMerge(YazioSession.layer),
  Layer.provideMerge(Storage)
)

// All the server runs: Garmin, Withings, Strava, Yazio, the MCP's and the web pages' queries, the
// journal, the memory, the caffeine tracker, the meal log, the races (their files, the elevation tiles, and the
// map areas downloaded from IGN), the life goals (their metrics follow the parts on, Claude
// proposes their plans), the seasons over them, the trials on oneself, the coach that speaks first, the
// nutrition plan and the weight trend, the strength programme, its sessions and logbook, the status
// periods, the anatomy model of the body map, the password and the MCP's OAuth server, and Claude, asked
// through Claude Code on the owner's subscription (off without its token). A layer is built once however
// many parts use it: Storage is one SQLite connection, the only writer.
export const Services = Layer.mergeAll(Seasons.layer, Proactive.layer, Screens.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Reader.layer,
      Tools.layer,
      Journal.layer,
      // The blood tests, which Claude explains when asked: its layer is built once, the one below
      Blood.layer.pipe(Layer.provide(Assistant.layer)),
      Memory.layer,
      Experiments.layer,
      // What the app knows of its owner, told while the memory part is on
      Profile.layer.pipe(Layer.provide(Settings.layer)),
      Caffeine.layer,
      Meals.layer,
      Races.layer.pipe(Layer.provideMerge(Areas.layer), Layer.provideMerge(Terrain.layer)),
      Goals.layer.pipe(Layer.provide(Layer.mergeAll(Settings.layer, Assistant.layer))),
      Auth.layer,
      OAuth.layer,
      Assistant.layer,
      // The theme and the optional features
      Settings.layer,
      // The exercises' animations, fetched from Garmin's catalog once and kept in data/demos
      DemoMedia.layer,
      // The products of the bar codes, asked of Open Food Facts
      Products.layer,
      // The body's measurements, noted by hand
      Measurements.layer,
      // The weather of the day's run, asked of Open-Meteo once it is turned on
      Weather.layer
    )
  ),
  Layer.provideMerge(Garmin),
  Layer.provideMerge(Withings),
  Layer.provideMerge(Strava),
  Layer.provideMerge(Yazio),
  // The caffeine tracker's bedtime is the sleep analysis's
  Layer.provideMerge(Stats.layer),
  Layer.provideMerge(Strength.layer),
  // The status periods (ill, injured, away): the morning's decision and the strength placement
  // read them
  Layer.provideMerge(Statuses.layer),
  // The session player's logbook, beside the programme
  Layer.provideMerge(Logbook.layer),
  Layer.provideMerge(Nutrition.layer),
  // The app's own food diary (/repas), beside the plan it is read against
  Layer.provideMerge(Diary.layer),
  Layer.provideMerge(Anatomy.layer),
  Layer.provideMerge(Storage)
)

// The server's layer, on Node
export const App = Services.pipe(Layer.provideMerge(Platform))

// The background jobs: the Garmin and Withings syncs every hour, Yazio's every 30 minutes (each
// ingests what it wrote), the sends to Strava every 10 minutes, the ingest of data/ every 5
// minutes for what lands there otherwise (an export's backfill), and the coach's look every 15
export const Jobs = Layer.mergeAll(
  GarminSync.scheduler,
  WithingsSync.scheduler,
  StravaSync.scheduler,
  YazioSync.scheduler,
  Ingest.scheduler,
  Proactive.scheduler
)
