import { Layer } from 'effect'
import { Router } from 'effect/ui'

import { GetCatalog } from './catalog.ts'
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
import { ProjectionsPage } from './pages/projections-page.ts'
import { RacesPage } from './pages/races-page.ts'
import { RunsPage } from './pages/runs-page.ts'
import { SaveSettings } from './pages/settings-page.ts'
import { SleepPage } from './pages/sleep-page.ts'
import { DeleteSession, StrengthPage } from './pages/strength-page.ts'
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
import { GetProjections } from './queries/get-projections.ts'
import { GetRace } from './queries/get-race.ts'
import { GetRaces } from './queries/get-races.ts'
import { GetRuns } from './queries/get-runs.ts'
import { GetSettings } from './queries/get-settings.ts'
import { GetSleep } from './queries/get-sleep.ts'
import { GetStrengthLibrary } from './queries/get-strength-library.ts'
import { GetStrengthMoves } from './queries/get-strength-moves.ts'
import { GetStrengthRun } from './queries/get-strength-run.ts'
import { GetStrength } from './queries/get-strength.ts'
import { GetWeek } from './queries/get-week.ts'
import { AppRoute } from './routes.ts'

// What the pages of the navigation read, asked for as soon as the pointer is on their tab: the app
// waits for it a moment (PATIENCE of app.ts), so that a page shows whole rather than empty then
// full. The pages opened from a list (a session, a race) are left out: running the pointer down
// the list would ask for each of them, its track with it.

export const Prepare = Router.prefetch(
  AppRoute.subset([
    'Home',
    'Memory',
    'Week',
    'Activities',
    'Runs',
    'Strength',
    'Food',
    'Nutrition',
    'Caffeine',
    'Sleep',
    'Body',
    'Blood',
    'Analyses',
    'Goals',
    'Races',
    'Projections',
    'Garmin',
    'Access',
  ]),
  {
    Home: () => [Router.page(HomePage)],
    Memory: () => [Router.page(MemoryPage)],
    Week: (route) => [Router.page(WeekPage, { route })],
    Activities: (route) => [Router.page(ActivitiesPage, { route })],
    Runs: (route) => [Router.page(RunsPage, { route })],
    Strength: (route) => [Router.page(StrengthPage, { route })],
    Food: (route) => [Router.page(FoodPage, { route })],
    Nutrition: (route) => [Router.page(NutritionPage, { route })],
    Caffeine: () => [Router.page(CaffeinePage)],
    Sleep: (route) => [Router.page(SleepPage, { route })],
    Body: (route) => [Router.page(BodyPage, { route })],
    Blood: (route) => [Router.page(BloodPage, { route })],
    Analyses: (route) => [Router.page(AnalysesPage, { route })],
    Goals: () => [Router.page(GoalsPage)],
    Races: (route) => [Router.page(RacesPage, { route })],
    Projections: () => [Router.page(ProjectionsPage)],
    Garmin: (route) => [Router.page(GarminPage, { route })],
    Access: () => [Router.page(AccessPage)],
  }
)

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
  GetProjections.layer,
  GetRace.layer,
  GetRaces.layer,
  GetRuns.layer,
  GetSettings.layer,
  GetSleep.layer,
  GetStrength.layer,
  GetStrengthLibrary.layer,
  GetStrengthMoves.layer,
  GetStrengthRun.layer,
  GetToday.layer,
  GetWeek.layer,
  AreaDownloadLayer,
  Backfill.layerStarted,
  DeleteSession.layer,
  FollowSync.layer,
  GarminLogout.layer,
  RevokeAccess.layer,
  SaveSettings.layer,
  SetGoalState.layer,
  SyncNow.layerStarted,
  WithingsLogout.layer
)
