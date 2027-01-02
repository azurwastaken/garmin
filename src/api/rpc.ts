import { Effect, Layer, String as Str } from 'effect'
import type { Headers } from 'effect/http'
import { RpcSerialization, RpcServer } from 'effect/rpc'

import { askClaude } from '../assistant/assistant.ts'
import { Blood } from '../blood/blood.ts'
import { reportQuestion } from '../blood/reading.ts'
import { Caffeine } from '../caffeine/caffeine.ts'
import {
  Experiments,
  experimentsView,
  proposeExperiments,
  saveExperiment,
} from '../experiments/experiments.ts'
import { FEATURE_LABELS } from '../features.ts'
import type { Feature } from '../features.ts'
import { Diary } from '../food/diary.ts'
import { Products } from '../food/products.ts'
import { foodQuestion, readHelpings } from '../food/reading.ts'
import { game } from '../game/game.ts'
import { Seasons } from '../game/seasons.ts'
import { GarminLogin } from '../garmin/login.ts'
import { GarminSync } from '../garmin/sync.ts'
import { Goals } from '../goals/goals.ts'
import { Screens } from '../goals/screens.ts'
import { Journal } from '../journal/log.ts'
import { Meals } from '../meals/meals.ts'
import { Memory } from '../memory/memory.ts'
import { Statuses } from '../morning/statuses.ts'
import { Measurements } from '../nutrition/measurements.ts'
import { Nutrition } from '../nutrition/nutrition.ts'
import { OAuth } from '../oauth/oauth.ts'
import { Proactive } from '../proactive/proactive.ts'
import type { Asker } from '../profile/about.ts'
import { Profile } from '../profile/profile.ts'
import { say } from '../say/say.ts'
import { originOf } from '../server/request.ts'
import { Settings } from '../settings.ts'
import { StravaSession } from '../strava/session.ts'
import { StravaSync } from '../strava/sync.ts'
import { bringHevy, previewHevy } from '../strength/import-hevy.ts'
import { Logbook } from '../strength/logbook.ts'
import { Strength } from '../strength/strength.ts'
import { Weather } from '../weather/weather.ts'
import { WithingsSession } from '../withings/session.ts'
import { WithingsSync } from '../withings/sync.ts'
import { YazioSession } from '../yazio/session.ts'
import { loginYazio, YazioSync } from '../yazio/sync.ts'

import { Refused, WebRpcs } from './rpcs.ts'
import { BadRequest, NotFound, refusalOf } from './tool.ts'
import * as Views from './views.ts'

// The web pages' calls, answered over the app's services: at /rpc for the browser (see layer),
// and in process for the pages rendered on the server (see server/pages.ts).

// A handler's failure as the page shows it: its message when it has one for the user, else
// logged and told without detail
const refusing = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, Refused, R> =>
  Effect.catchCause(effect, (cause) =>
    Effect.flatMap(refusalOf(cause), (refusal) => Effect.fail(new Refused(refusal)))
  )

// A call of an optional part: refused while that part is off, as its pages and its tools are,
// before anything is read, written or asked of Claude
const inPart =
  (feature: Feature) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | BadRequest, R | Settings> =>
    Effect.flatMap(
      Settings.use((settings) => settings.enabled(feature)),
      (on): Effect.Effect<A, E | BadRequest, R> =>
        on
          ? effect
          : Effect.fail(
              new BadRequest({
                message: `La partie ${FEATURE_LABELS[feature].name} est éteinte. Rallume-la dans les Réglages.`,
              })
            )
    )
const inNutrition = inPart('nutrition')
const inBlood = inPart('blood')
const inExperiments = inPart('experiments')
const inGoals = inPart('goals')
const inGame = inPart('game')
const inMemory = inPart('memory')
const inToday = inPart('today')
const inStrength = inPart('strength')

// What goes with a question of what the owner keeps about themselves: nothing its button did not say
const toldOf = (asker: Asker, said: boolean | undefined) =>
  said === true ? Profile.use((profile) => profile.told(asker)) : Effect.succeed([])

// The site as the caller names it: the request's Host, which the server's own render passes on
const siteOf = (options: { readonly headers: Headers.Headers }) => originOf(options.headers.host)

export const Handlers = WebRpcs.toLayer({
  Settings: () => Settings.use((settings) => settings.get),
  SaveSettings: (next) => Settings.use((settings) => settings.set(next)),

  Dashboard: () => refusing(Views.dashboard),
  Day: () => refusing(Views.day),
  WeatherPlace: () => refusing(Weather.use((weather) => weather.place)),
  SetWeatherPlace: ({ place }) => refusing(Weather.use((weather) => weather.setPlace(place))),
  EndStatus: (key) => refusing(Views.endStatus(key)),
  SetStatus: (status) => refusing(inToday(Views.setStatus(status))),

  Coach: () => refusing(Proactive.use((coach) => coach.view)),
  SaveCoach: (prefs) => refusing(Proactive.use((coach) => coach.save(prefs))),
  PushKey: () => refusing(Proactive.use((coach) => coach.pushKey)),
  AddDevice: (device) => refusing(Proactive.use((coach) => coach.addDevice(device))),
  RemoveDevice: ({ endpoint }) => refusing(Proactive.use((coach) => coach.removeDevice(endpoint))),
  CloseMessage: (closing) => refusing(Proactive.use((coach) => coach.close(closing))),

  Connections: (_, options) => refusing(Views.connections(siteOf(options))),
  GarminLogin: (credentials) => refusing(Views.garminLogin(credentials)),
  GarminMfa: ({ id, code }) => refusing(Views.garminMfa(id, code)),
  GarminLogout: () => refusing(GarminLogin.use((login) => login.logout)),
  WithingsLogout: () => refusing(WithingsSession.use((session) => session.clear)),
  StravaLogout: () => refusing(StravaSession.use((session) => session.clear)),
  YazioLogin: (credentials) => refusing(loginYazio(credentials)),
  YazioLogout: () => refusing(YazioSession.use((session) => session.clear)),
  SyncNow: () =>
    refusing(
      Effect.all(
        [
          GarminSync.use((sync) => sync.trigger),
          WithingsSync.use((sync) => sync.trigger),
          StravaSync.use((sync) => sync.trigger),
          YazioSync.use((sync) => sync.trigger),
        ],
        { discard: true }
      )
    ),
  Backfill: () => refusing(GarminSync.use((sync) => sync.backfill)),

  Week: ({ week }) => refusing(Views.week(week)),
  MoveWorkout: (move) => refusing(Views.moveWorkout(move)),
  Runs: ({ span }) => refusing(Views.runs(span)),
  Activities: ({ sport }) => refusing(Views.activities(sport)),
  Activity: ({ id }) => refusing(Views.activity(id)),
  Sleep: ({ days }) => refusing(Views.sleep(days)),
  LogMeal: (input) => refusing(Meals.use((meals) => meals.log(input))),
  DeleteMeal: ({ time }) => refusing(Meals.use((meals) => meals.remove(time))),

  Nutrition: ({ span }) => refusing(Views.nutrition(span)),
  SetGain: ({ gain }) =>
    refusing(inNutrition(Nutrition.use((nutrition) => nutrition.setGain(gain)))),
  Measurements: () => refusing(inNutrition(Measurements.use((service) => service.view))),
  SaveMeasurements: (sheet) =>
    refusing(inNutrition(Measurements.use((service) => service.log(sheet)))),
  EraseMeasurements: ({ was }) =>
    refusing(inNutrition(Measurements.use((service) => service.erase(was)))),
  FoodDay: ({ day }) => refusing(Views.foodDay(day)),
  ReadFood: (asked) =>
    refusing(inNutrition(Effect.map(askClaude(foodQuestion(asked)), readHelpings))),
  LogFood: (input) =>
    refusing(
      inNutrition(Diary.use((diary) => diary.log(input))).pipe(
        Effect.catchTag('FoodRemoved', ({ message }) => Effect.fail(new NotFound({ message })))
      )
    ),
  EditFood: ({ day, id, was, portion }) =>
    refusing(inNutrition(Diary.use((diary) => diary.edit({ day, id }, { was, portion })))),
  RepeatMeal: (from) => refusing(inNutrition(Diary.use((diary) => diary.repeat(from)))),
  FindProduct: ({ code }) =>
    refusing(inNutrition(Products.use((products) => products.byCode(code)))),
  DeleteFood: (key) => refusing(inNutrition(Diary.use((diary) => diary.remove(key)))),

  Strength: ({ variant }) => refusing(Views.strength(variant)),
  StrengthRun: ({ source, id, variant, light }) =>
    refusing(Views.strengthRun(source, id, variant, light ?? null)),
  StrengthLibrary: () => refusing(Views.strengthLibrary),
  StrengthMoves: (query) => refusing(Views.strengthMoves(query)),
  StrengthChoices: () => refusing(inStrength(Views.strengthChoices)),
  StrengthWeekly: ({ sessions }) =>
    refusing(inStrength(Effect.asVoid(Strength.use((strength) => strength.setWeekly(sessions))))),
  StrengthLifts: (activity) =>
    refusing(inStrength(Strength.use((strength) => strength.liftsOf(activity)))),
  HevyPreview: ({ text }) => refusing(inStrength(previewHevy(text))),
  HevyImport: (asked) => refusing(inStrength(bringHevy(asked))),
  HevyTakeBack: ({ sessions }) =>
    refusing(inStrength(Logbook.use((logbook) => logbook.takeBack(sessions)))),
  StrengthSave: (log) => refusing(Effect.asVoid(Logbook.use((logbook) => logbook.save(log)))),
  StrengthDelete: ({ time }) =>
    refusing(Effect.asVoid(Logbook.use((logbook) => logbook.remove(time)))),
  StrengthMachine: ({ exercise, note, step_kg }) =>
    refusing(
      Effect.asVoid(
        Logbook.use((logbook) =>
          logbook.setMachine(exercise, {
            note: note === null || Str.trim(note) === '' ? null : Str.trim(note),
            step_kg,
          })
        )
      )
    ),

  Races: () => refusing(Views.races),
  Race: ({ slug }) => refusing(Views.race(slug)),
  Area: ({ target }) => refusing(Views.area(target)),
  BuildArea: ({ target }) => refusing(Views.buildArea(target)),

  Goals: () => refusing(Views.goals),
  CreateGoal: (input) => refusing(inGoals(Goals.use((goals) => goals.create(input)))),
  EditGoal: ({ id, ...edit }) => refusing(inGoals(Goals.use((goals) => goals.edit(id, edit)))),
  SetGoalState: ({ id, to }) => refusing(inGoals(Goals.use((goals) => goals.setState(id, to)))),
  StartMethod: ({ id, plan }) => refusing(inGoals(Goals.use((goals) => goals.start(id, plan)))),
  AdaptAction: ({ id, action, to }) =>
    refusing(inGoals(Goals.use((goals) => goals.adapt(id, action, to)))),
  TickAction: ({ id, ...tick }) => refusing(inGoals(Goals.use((goals) => goals.tick(id, tick)))),
  NoteValue: ({ id, ...noted }) => refusing(inGoals(Goals.use((goals) => goals.note(id, noted)))),
  SetMilestone: ({ id, change }) =>
    refusing(inGoals(Goals.use((goals) => goals.setMilestone(id, change)))),
  StartChallenge: ({ id, ...asked }) =>
    refusing(inGoals(Goals.use((goals) => goals.challenge(id, asked)))),
  ProposePlans: ({ id, about }) =>
    refusing(
      inGoals(
        Effect.flatMap(toldOf('plans', about), (told) =>
          Goals.use((goals) => goals.propose(id, told))
        )
      )
    ),
  ProposeVariants: ({ id, action, about }) =>
    refusing(
      inGoals(
        Effect.flatMap(toldOf('plans', about), (told) =>
          Goals.use((goals) => goals.vary(id, action, told))
        )
      )
    ),

  ArrangeScreen: ({ goal, ...to }) =>
    refusing(inGoals(Screens.use((screens) => screens.arrange(goal, to)))),
  TickLine: ({ goal, ...tick }) =>
    refusing(inGoals(Screens.use((screens) => screens.tick(goal, tick)))),
  AnswerQuestion: ({ goal, ...given }) =>
    refusing(inGoals(Screens.use((screens) => screens.answer(goal, given)))),
  ProposeScreen: ({ goal }) => refusing(inGoals(Screens.use((screens) => screens.propose(goal)))),

  Progression: () => refusing(inGame(game)),
  Seasons: () => refusing(inGame(Seasons.use((seasons) => seasons.view))),
  SeasonReview: ({ id }) => refusing(inGame(Views.seasonReview(id))),
  SaveSeason: ({ id, season }) =>
    refusing(inGame(Seasons.use((seasons) => seasons.save(id, season)))),
  DeleteSeason: ({ id }) => refusing(inGame(Seasons.use((seasons) => seasons.remove(id)))),
  DraftSeasonReview: ({ id }) => refusing(inGame(Seasons.use((seasons) => seasons.draft(id)))),
  Experiments: () => refusing(inExperiments(experimentsView)),
  SaveExperiment: (input) => refusing(inExperiments(saveExperiment(input))),
  DecideExperiment: ({ id, ...decision }) =>
    refusing(inExperiments(Experiments.use((service) => service.decide(id, decision)))),
  ProposeExperiments: () => refusing(inExperiments(proposeExperiments)),
  Projections: () => refusing(Views.projections),
  Analyses: ({ days }) => refusing(Views.analyses(days)),

  Caffeine: () => refusing(Views.caffeine),
  LogCaffeine: (input) => refusing(Caffeine.use((caffeine) => caffeine.log(input))),
  DeleteCaffeine: ({ time }) => refusing(Caffeine.use((caffeine) => caffeine.remove(time))),

  BodyHistory: ({ days }) => refusing(Views.bodyHistoryOf(days)),
  LogNote: (note) => refusing(Journal.use((journal) => journal.log(note))),

  Blood: ({ day }) => refusing(Views.blood(day)),
  ReadBlood: ({ files }) => refusing(inBlood(askClaude(reportQuestion(files)))),
  SaveBlood: (input) => refusing(inBlood(Blood.use((blood) => blood.save(input)))),
  ExplainBlood: ({ day }) => refusing(inBlood(Blood.use((blood) => blood.explain(day)))),
  DeleteBlood: ({ day }) => refusing(inBlood(Blood.use((blood) => blood.remove(day)))),

  Memory: () => refusing(Views.memory),
  Remember: ({ text }) => refusing(inMemory(Memory.use((memory) => memory.remember(text)))),
  ChangeThing: ({ id, ...edit }) =>
    refusing(inMemory(Memory.use((memory) => memory.change(id, edit)))),
  ForgetThings: ({ ids }) => refusing(inMemory(Memory.use((memory) => memory.forget(ids)))),

  Profile: () => refusing(inMemory(Views.profile)),
  KeepFact: ({ id }) => refusing(inMemory(Profile.use((profile) => profile.accept(id)))),
  SaveFact: ({ id, ...words }) =>
    refusing(
      inMemory(
        Profile.use((profile) => (id === null ? profile.add(words) : profile.save(id, words)))
      )
    ),
  DeleteFact: ({ id }) => refusing(inMemory(Profile.use((profile) => profile.erase(id)))),

  SayBox: () => refusing(Views.sayBox),
  Say: ({ about, ...asked }) =>
    refusing(Effect.flatMap(toldOf('answers', about), (told) => say({ ...asked, told }))),
  // The two « Annuler » of what was just said: they work whatever the parts since
  DeleteStatus: (key) => refusing(Statuses.use((statuses) => statuses.remove(key))),
  DeleteNote: ({ time }) => refusing(Journal.use((journal) => journal.remove(time))),

  Access: (_, options) => refusing(Views.access(siteOf(options))),
  RevokeAccess: ({ id }) => refusing(OAuth.use((oauth) => oauth.revokeGrant(id))),
})

// POST /rpc: the calls as NDJSON
export const layer = RpcServer.layerHttp({ group: WebRpcs, path: '/rpc', protocol: 'http' }).pipe(
  Layer.provide(RpcSerialization.layerNdjson)
)
