import { Layer } from 'effect'
import { Router } from 'effect/ui'

import { homeOf } from '../features.ts'
import type { SettingsJson } from '../features.ts'

import { GetCatalog } from './catalog.ts'
import { BoardTiles } from './day/board-tiles.ts'
import { LakeCards } from './day/home-lake.ts'
import { FollowSync, SyncNow } from './garmin/sync.ts'
import { SetGoalState } from './goals/commands.ts'
import { AreaDownloadLayer } from './map/area-download.ts'
import { GetToday } from './map/today.ts'
import { AccessPage, RevokeAccess } from './pages/access-page.ts'
import { ActivitiesPage } from './pages/activities-page.ts'
import { AnalysesPage } from './pages/analyses-page.ts'
import { BloodPage } from './pages/blood-page.ts'
import { BodyPage } from './pages/body-page.ts'
import { CaffeinePage } from './pages/caffeine-page.ts'
import { FoodPage } from './pages/food-page.ts'
import { Backfill, GarminLogout, GarminPage, WithingsLogout } from './pages/garmin-page.ts'
import { GoalsPage } from './pages/goals-page.ts'
import { HomePage } from './pages/home-page.ts'
import { MemoryPage } from './pages/memory-page.ts'
import { NutritionPage } from './pages/nutrition-page.ts'
import { ProgressionPage } from './pages/progression-page.ts'
import { ProjectionsPage } from './pages/projections-page.ts'
import { RacePage } from './pages/race-page.ts'
import { RacesPage } from './pages/races-page.ts'
import { RunsPage } from './pages/runs-page.ts'
import { SeasonPage } from './pages/season-page.ts'
import { SeasonReviewPage } from './pages/season-review-page.ts'
import { SaveSettings, SettingsPage } from './pages/settings-page.ts'
import { SleepPage } from './pages/sleep-page.ts'
import { StrengthExercisesPage } from './pages/strength-exercises-page.ts'
import { StrengthFreePage } from './pages/strength-free-page.ts'
import { ImportHevy, PreviewHevy, StrengthHevyPage } from './pages/strength-hevy-page.ts'
import { DeleteSession, StrengthLogPage, TakeBackHevy } from './pages/strength-log-page.ts'
import { StrengthMusclesPage } from './pages/strength-muscles-page.ts'
import { StrengthPage } from './pages/strength-page.ts'
import { StrengthWeeklyPage } from './pages/strength-weekly-page.ts'
import { WeekPage } from './pages/week-page.ts'
import { GetAccess } from './queries/get-access.ts'
import { GetActivities } from './queries/get-activities.ts'
import { GetActivity } from './queries/get-activity.ts'
import { GetAnalyses } from './queries/get-analyses.ts'
import { GetBlood } from './queries/get-blood.ts'
import { GetBodyHistory } from './queries/get-body-history.ts'
import { GetCaffeine } from './queries/get-caffeine.ts'
import { GetConnections } from './queries/get-connections.ts'
import { GetDashboard } from './queries/get-dashboard.ts'
import { GetDay } from './queries/get-day.ts'
import { GetFoodDay } from './queries/get-food-day.ts'
import { GetGoals } from './queries/get-goals.ts'
import { GetMemory } from './queries/get-memory.ts'
import { GetNutrition } from './queries/get-nutrition.ts'
import { GetProgression } from './queries/get-progression.ts'
import { GetProjections } from './queries/get-projections.ts'
import { GetRace } from './queries/get-race.ts'
import { GetRaces } from './queries/get-races.ts'
import { GetRuns } from './queries/get-runs.ts'
import { GetSeasonReview } from './queries/get-season-review.ts'
import { GetSeasons } from './queries/get-seasons.ts'
import { GetSettings } from './queries/get-settings.ts'
import { GetSleep } from './queries/get-sleep.ts'
import { GetStrengthChoices } from './queries/get-strength-choices.ts'
import { GetStrengthLibrary } from './queries/get-strength-library.ts'
import { GetStrengthLifts } from './queries/get-strength-lifts.ts'
import { GetStrengthMoves } from './queries/get-strength-moves.ts'
import { GetStrengthRun } from './queries/get-strength-run.ts'
import { GetStrength } from './queries/get-strength.ts'
import { GetWeek } from './queries/get-week.ts'
import { AppRoute } from './routes.ts'
import { SaveSession } from './strength/save-session.ts'
import { SaveWeekly } from './strength/save-weekly.ts'

// What a page reads, asked for as soon as the pointer is on its tab: the app waits for it a moment
// (PATIENCE of app.ts), so that it shows whole rather than empty then full. The framework finds it
// in the page's first view, before any data: a part that shows once they are there and reads more
// is named beside its page, as the board's figures are. Nothing is asked for a page opened from a
// long list (a session, a muscle's moves): the pointer going down it would ask for each.
export const prepare = (settings: SettingsJson) =>
  Router.prefetch(AppRoute, {
    Home: () => [
      Router.page(HomePage),
      ...(homeOf(settings) === 'board'
        ? [
            Router.page(settings.theme === 'refuge' ? LakeCards : BoardTiles, {
              features: settings.features,
            }),
          ]
        : []),
    ],
    Memory: () => [Router.page(MemoryPage)],
    Week: (route) => [Router.page(WeekPage, { route })],
    Activities: (route) => [Router.page(ActivitiesPage, { route })],
    Activity: () => [],
    Runs: (route) => [Router.page(RunsPage, { route })],
    Sleep: (route) => [Router.page(SleepPage, { route })],
    Races: (route) => [Router.page(RacesPage, { route })],
    Race: (route) => [Router.page(RacePage, { route })],
    Goals: (route) => [Router.page(GoalsPage, { route })],
    Progression: (route) => [Router.page(ProgressionPage, { route })],
    Season: (route) => [Router.page(SeasonPage, { route })],
    SeasonReview: (route) => [Router.page(SeasonReviewPage, { route })],
    Projections: () => [Router.page(ProjectionsPage)],
    Analyses: (route) => [Router.page(AnalysesPage, { route })],
    Body: (route) => [Router.page(BodyPage, { route })],
    Blood: (route) => [Router.page(BloodPage, { route })],
    Strength: (route) => [Router.page(StrengthPage, { route })],
    StrengthSession: () => [],
    StrengthFree: (route) => [Router.page(StrengthFreePage, { route })],
    StrengthWeekly: (route) => [Router.page(StrengthWeeklyPage, { route })],
    StrengthMuscles: () => [Router.page(StrengthMusclesPage)],
    StrengthLog: (route) => [Router.page(StrengthLogPage, { route })],
    StrengthHevy: (route) => [Router.page(StrengthHevyPage, { route })],
    StrengthExercises: () => [Router.page(StrengthExercisesPage)],
    StrengthMoves: () => [],
    Food: (route) => [Router.page(FoodPage, { route })],
    Nutrition: (route) => [Router.page(NutritionPage, { route })],
    Caffeine: () => [Router.page(CaffeinePage)],
    Garmin: (route) => [Router.page(GarminPage, { route })],
    Access: () => [Router.page(AccessPage)],
    Settings: () => [Router.page(SettingsPage)],
    Password: () => [],
    Login: () => [],
    Setup: () => [],
    NotFound: () => [],
  })

// What the pages read, and what they change themselves, given once by the app's root. A page that
// gave its own would build it as it shows: it would be drawn empty first, though its data are there
export const PagesLayer = Layer.mergeAll(
  GetAccess.layer,
  GetActivities.layer,
  GetActivity.layer,
  GetAnalyses.layer,
  GetBlood.layer,
  GetBodyHistory.layer,
  GetCaffeine.layer,
  GetCatalog.layer,
  GetConnections.layer,
  GetDashboard.layer,
  GetDay.layer,
  GetFoodDay.layer,
  GetGoals.layer,
  GetMemory.layer,
  GetNutrition.layer,
  GetProgression.layer,
  GetProjections.layer,
  GetRace.layer,
  GetRaces.layer,
  GetRuns.layer,
  GetSeasonReview.layer,
  GetSeasons.layer,
  GetSettings.layer,
  GetSleep.layer,
  GetStrength.layer,
  GetStrengthChoices.layer,
  GetStrengthLibrary.layer,
  GetStrengthLifts.layer,
  GetStrengthMoves.layer,
  GetStrengthRun.layer,
  GetToday.layer,
  GetWeek.layer,
  AreaDownloadLayer,
  Backfill.layerStarted,
  DeleteSession.layer,
  FollowSync.layer,
  GarminLogout.layer,
  ImportHevy.layer,
  PreviewHevy.layer,
  RevokeAccess.layer,
  SaveSession.layer,
  SaveSettings.layer,
  SaveWeekly.layer,
  SetGoalState.layer,
  SyncNow.layerStarted,
  TakeBackHevy.layer,
  WithingsLogout.layer
)
