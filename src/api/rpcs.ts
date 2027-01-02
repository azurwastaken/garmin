import { Schema, Tuple } from 'effect'
import { Rpc, RpcGroup } from 'effect/rpc'

import { FilesJson, MAX_BYTES, PhotoJson } from '../assistant/attachment.ts'
import { BloodTestJson } from '../blood/analysis.ts'
import type { BloodTest } from '../blood/analysis.ts'
import type { ReportAnswer } from '../blood/reading.ts'
import { CaffeineIntakeJson, ClockSchema, InstantSchema, Mg } from '../caffeine/intake.ts'
import type { CaffeineIntake } from '../caffeine/intake.ts'
import type { DayView } from '../day/day.ts'
import { DecidedJson, ExperimentInputJson, NoteJson } from '../experiments/experiment.ts'
import type { Experiment } from '../experiments/experiment.ts'
import type { ExperimentsView } from '../experiments/experiments.ts'
import type { Idea as ExperimentIdea } from '../experiments/ideas.ts'
import { SettingsJson } from '../features.ts'
import { CodeSchema } from '../food/code.ts'
import { HeldJson, HelpingJson, MAX_FOODS, PortionJson } from '../food/food.ts'
import type { Corrected, Helping } from '../food/food.ts'
import type { Product } from '../food/product.ts'
import type { GameView } from '../game/game.ts'
import { SeasonEditJson } from '../game/season.ts'
import type { Season } from '../game/season.ts'
import type { SeasonsView } from '../game/seasons.ts'
import {
  AdaptedActionJson,
  AmountJson,
  GoalInputJson,
  MilestoneChangeJson,
  PlanJson,
  SkipReasonJson,
  StateKindJson,
} from '../goals/goal.ts'
import type { DayNote, Goal, Plan } from '../goals/goal.ts'
import type { Replaced } from '../goals/goals.ts'
import type { ActionVariant } from '../goals/plans.ts'
import { AnsweringJson, BlocksJson, LineTickJson } from '../goals/screen.ts'
import type { Blocks, Idea as BlockIdea } from '../goals/screen.ts'
import { JournalNoteJson, NoteBodyJson } from '../journal/note.ts'
import type { JournalNote } from '../journal/note.ts'
import { MealJson } from '../meals/meal.ts'
import type { Meal } from '../meals/meal.ts'
import { DueJson } from '../memory/due.ts'
import { BOX_LENGTH, MAX_TEXT } from '../memory/thing.ts'
import type { Thing } from '../memory/thing.ts'
import { Monday, StatusDay, StatusJson, StatusKindSchema } from '../morning/status.ts'
import type { Rewritten, StatusPeriod } from '../morning/status.ts'
import { ChangeJson, EntryJson } from '../nutrition/measure.ts'
import type { Entry, Erased, MeasurementsView } from '../nutrition/measure.ts'
import { GainJson } from '../nutrition/plan.ts'
import type { NutritionPlan } from '../nutrition/plan.ts'
import { ClosingJson } from '../proactive/log.ts'
import { CoachPrefsJson, DeviceJson } from '../proactive/prefs.ts'
import type { CoachView } from '../proactive/proactive.ts'
import { FactCategoryJson, MAX_FACT } from '../profile/fact.ts'
import type { Fact } from '../profile/fact.ts'
import type { AreaProgress } from '../races/areas.ts'
import { SlugSchema } from '../races/slug.ts'
import type { Said } from '../say/said.ts'
import type { Brought, HevyPreview } from '../strength/import-hevy.ts'
import { ChosenJson, ExerciseId, RUN_SOURCES, SavedLogJson } from '../strength/log.ts'
import type { ActivityLifts } from '../strength/strength.ts'
import { PlaceJson } from '../weather/place.ts'
import type { FoodItem } from '../yazio/diary.ts'
import type { YazioLoginResult } from '../yazio/sync.ts'

import { ANALYSIS_PERIODS, NUTRITION_SPANS, RUNS_SPANS, SLEEP_PERIODS } from './periods.ts'
import type {
  AccessView,
  ActivitiesView,
  ActivityView,
  AnalysesView,
  AreaView,
  BloodView,
  BodyHistoryView,
  CaffeineView,
  ConnectionsView,
  DashboardView,
  FoodDayView,
  GoalsView,
  LoginAnswer,
  MemoryView,
  NutritionView,
  ProfileView,
  ProjectionsView,
  RacesView,
  RaceView,
  RunsView,
  SayBoxView,
  SeasonReviewView,
  SleepView,
  StrengthChoicesView,
  StrengthLibraryView,
  StrengthMovesView,
  StrengthRunView,
  StrengthView,
  WeekView,
} from './views.ts'

// The web pages' calls (behind the web session): what their queries read and their buttons do,
// as an RPC group the browser and the server share. This module reaches the browser: it imports
// values only from modules that run there (schemas, constants), and types from anywhere.

// A call's answer as its handler built it: typed for the pages, sent as JSON without a schema of
// its own. Plain data only (no Date, no Map, no undefined in a list).
export const Json = <A>() => Schema.Unknown.pipe(Schema.refine((_answer): _answer is A => true))

// What a call refuses with: a message for the user (see tool.ts's refusalOf)
export class Refused extends Schema.TaggedError<Refused>()('Refused', {
  status: Schema.Literals([400, 404, 500]),
  message: Schema.String,
}) {}

const Text = (max: number) => Schema.String.check(Schema.isMaxLength(max))
const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))
const Variant = Schema.Literals(['gym', 'maison'])
const opt = Schema.optionalKey

// What Claude is asked to read for the food diary, or to sort (« Dis-moi »): a sentence, a photo,
// or both
const FoodSaid = Text(4000).check(Schema.isMinLength(1))
const FoodAsked = Schema.Union([
  Schema.Struct({ text: FoodSaid, photo: Schema.NullOr(PhotoJson) }),
  Schema.Struct({ text: Schema.Null, photo: PhotoJson }),
])

// What the sentence beside a button said of what the owner keeps about themselves: true, it goes with the
// question; left out, as by a page opened before it could be said, none of it does
const About = { about: opt(Schema.Boolean) }

// A race's course or a past run's track, whose map area is downloaded
const AreaTarget = Schema.Union([
  Schema.Struct({ race: SlugSchema }),
  Schema.Struct({ activity: Schema.Int.check(Schema.isGreaterThan(0)) }),
])

export class WebRpcs extends RpcGroup.make(
  Rpc.make('Settings', { success: SettingsJson }),
  Rpc.make('SaveSettings', { payload: SettingsJson, success: SettingsJson }),

  // The home page: the dashboard, the Garmin session and its syncs, today's caffeine
  Rpc.make('Dashboard', { success: Json<DashboardView>(), error: Refused }),
  // The new home page: the whole day, its words, its moments, its week
  Rpc.make('Day', { success: Json<DayView>(), error: Refused }),
  // Where the run's weather is asked for, rounded by the browser (weather/place.ts); null: off, and
  // set to null, forgotten
  Rpc.make('WeatherPlace', { success: Schema.NullOr(PlaceJson), error: Refused }),
  Rpc.make('SetWeatherPlace', {
    payload: { place: Schema.NullOr(PlaceJson) },
    error: Refused,
  }),
  // « Je ne me sens pas bien » and the like: a status period, as the MCP's set_status writes it,
  // with the period of its key it rewrote (« Annuler » puts that one back)
  Rpc.make('SetStatus', {
    payload: {
      from: StatusDay,
      to: opt(StatusDay),
      kind: StatusKindSchema,
      note: StatusJson.fields.note,
    },
    success: Json<Rewritten>(),
    error: Refused,
  }),
  // « C'est fini »: the status period on « Ce matin » ends today
  Rpc.make('EndStatus', {
    payload: { from: StatusDay, kind: StatusKindSchema },
    success: Json<StatusPeriod>(),
    error: Refused,
  }),

  // The coach that speaks first: its choices, the browsers that take its messages, and one of its messages closed
  Rpc.make('Coach', { success: Json<CoachView>(), error: Refused }),
  Rpc.make('SaveCoach', { payload: CoachPrefsJson, error: Refused }),
  Rpc.make('PushKey', { success: Schema.String, error: Refused }),
  Rpc.make('AddDevice', { payload: DeviceJson, error: Refused }),
  Rpc.make('RemoveDevice', { payload: { endpoint: Text(2000) }, error: Refused }),
  Rpc.make('CloseMessage', { payload: ClosingJson, error: Refused }),

  // The connection page: Garmin's session and its syncs, Withings, Strava, Yazio
  Rpc.make('Connections', { success: Json<ConnectionsView>(), error: Refused }),
  Rpc.make('GarminLogin', {
    payload: { email: Text(512), password: Text(512) },
    success: Json<LoginAnswer>(),
    error: Refused,
  }),
  Rpc.make('GarminMfa', {
    payload: { id: Text(64), code: Text(16) },
    success: Json<LoginAnswer>(),
    error: Refused,
  }),
  Rpc.make('GarminLogout', { error: Refused }),
  Rpc.make('WithingsLogout', { error: Refused }),
  Rpc.make('StravaLogout', { error: Refused }),
  Rpc.make('YazioLogin', {
    payload: { email: Text(512), password: Text(512) },
    success: Json<YazioLoginResult>(),
    error: Refused,
  }),
  Rpc.make('YazioLogout', { error: Refused }),
  // Garmin, Withings and Yazio synced now, then the sends to Strava, in the background
  Rpc.make('SyncNow', { error: Refused }),
  // The whole history, from the oldest activity: in the background, resumed until it completes
  Rpc.make('Backfill', { error: Refused }),

  // The week's page: the week of a Monday (this one by default) as the coach reads it
  Rpc.make('Week', {
    payload: { week: opt(Monday) },
    success: Json<WeekView>(),
    error: Refused,
  }),
  // A session still to come moved to another day of its week or the next, on Garmin's calendar:
  // the entry named as the week's page shows it
  Rpc.make('MoveWorkout', {
    payload: {
      schedule_id: Schema.Int.check(Schema.isGreaterThan(0)),
      name: Text(200),
      from: StatusDay,
      to: StatusDay,
    },
    error: Refused,
  }),

  Rpc.make('Runs', {
    payload: { span: Schema.Literals(RUNS_SPANS) },
    success: Json<RunsView>(),
    error: Refused,
  }),
  // Every activity, of one sport when asked (a Connect type: letters and underscores)
  Rpc.make('Activities', {
    payload: { sport: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[a-z_]{1,40}$/u))) },
    success: Json<ActivitiesView>(),
    error: Refused,
  }),
  // An activity with its map's tiles; null when there is none of that id
  Rpc.make('Activity', {
    payload: { id: Schema.Int.check(Schema.isGreaterThan(0)) },
    success: Json<ActivityView>(),
    error: Refused,
  }),
  Rpc.make('Sleep', {
    payload: { days: Schema.Literals(SLEEP_PERIODS) },
    success: Json<SleepView>(),
    error: Refused,
  }),
  // When the user ate (the sleep page's card): the meal as saved
  Rpc.make('LogMeal', {
    payload: {
      kind: MealJson.fields.kind,
      day: opt(Day),
      time: opt(ClockSchema),
      note: opt(MealJson.fields.note),
    },
    success: Json<Meal>(),
    error: Refused,
  }),
  Rpc.make('DeleteMeal', {
    payload: { time: InstantSchema },
    success: Json<Meal>(),
    error: Refused,
  }),

  // The weight trend over the span (days), today's target and the phase
  Rpc.make('Nutrition', {
    payload: { span: Schema.Literals(NUTRITION_SPANS) },
    success: Json<NutritionView>(),
    error: Refused,
  }),
  // The two bounds of the gain under way, in kg a week: the plan as it is then
  Rpc.make('SetGain', {
    payload: { gain: GainJson },
    success: Json<NutritionPlan>(),
    error: Refused,
  }),
  // The body's measurements: the days noted, and each part against the last time it was taken
  Rpc.make('Measurements', { success: Json<MeasurementsView>(), error: Refused }),
  // What changes of a day's sheet, the rest as it was: the sheet as written; null: nothing is left of it
  Rpc.make('SaveMeasurements', {
    payload: { day: StatusDay, change: ChangeJson },
    success: Json<Entry | null>(),
    error: Refused,
  }),
  // The sheet that was shown, erased. Changed elsewhere since, it is given back as it is now, and
  // nothing is erased
  Rpc.make('EraseMeasurements', {
    payload: { was: EntryJson },
    success: Json<Erased>(),
    error: Refused,
  }),
  // The /repas page: a day's foods (today by default, and for a day to come), the week, the recents
  Rpc.make('FoodDay', {
    payload: { day: opt(StatusDay) },
    success: Json<FoodDayView>(),
    error: Refused,
  }),
  // What Claude reads in a photo or a sentence, as helpings for the page to check: nothing saved
  Rpc.make('ReadFood', {
    payload: FoodAsked,
    success: Json<ReadonlyArray<{ readonly helping: Helping; readonly guessed: boolean }>>(),
    error: Refused,
  }),
  // A meal's foods into the app's own diary: the foods as written, and their day. id: one food's, drawn
  // by the form that sends it: sent again, it is that food put right, and a 404 once it was removed
  Rpc.make('LogFood', {
    payload: Schema.Struct({
      day: opt(StatusDay),
      meal: opt(MealJson.fields.kind),
      id: opt(InstantSchema),
      foods: Schema.NonEmptyArray(HelpingJson).check(Schema.isMaxLength(MAX_FOODS)),
    }).check(
      Schema.makeFilter(
        ({ id, foods }) => id === undefined || foods.length === 1 || 'an id is one food’s'
      )
    ),
    success: Json<{ readonly day: string; readonly foods: ReadonlyArray<FoodItem> }>(),
    error: Refused,
  }),
  // A food of the app's own diary put right: its amount and its figures, from what the page had of it.
  // Changed elsewhere since, it is given back as it is now, and nothing is written
  Rpc.make('EditFood', {
    payload: { day: StatusDay, id: InstantSchema, was: HeldJson, portion: PortionJson },
    success: Json<Corrected>(),
    error: Refused,
  }),
  // The foods of a past meal copied into today's: the foods as written, and their day
  Rpc.make('RepeatMeal', {
    payload: { day: StatusDay, meal: MealJson.fields.kind },
    success: Json<{ readonly day: string; readonly foods: ReadonlyArray<FoodItem> }>(),
    error: Refused,
  }),
  // The product of a bar code, asked of Open Food Facts by its digits alone: nothing is kept; null: they
  // have none
  Rpc.make('FindProduct', {
    payload: { code: CodeSchema },
    success: Json<Product | null>(),
    error: Refused,
  }),
  // A food of the app's own diary removed (one of Yazio's has no instant for its id)
  Rpc.make('DeleteFood', {
    payload: { day: StatusDay, id: InstantSchema },
    success: Json<FoodItem>(),
    error: Refused,
  }),

  // The Renfo page: the programme, the week placed, the sessions done, the pains against the week
  Rpc.make('Strength', {
    payload: { variant: Variant },
    success: Json<StrengthView>(),
    error: Refused,
  }),
  // The session player: a session's steps, its exercises and their next loads; null when there
  // is no session of that id
  Rpc.make('StrengthRun', {
    payload: {
      source: Schema.Literals(RUN_SOURCES),
      id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9-]{1,40}$/u)),
      variant: Variant,
      // The exercises the morning's lighter version regresses (lighter.ts); none, as prescribed
      light: opt(Schema.Array(ExerciseId).check(Schema.isMaxLength(40))),
    },
    success: Json<StrengthRunView>(),
    error: Refused,
  }),
  // Every exercise the app runs, with how it is shown done (the exercises' page)
  Rpc.make('StrengthLibrary', { success: Json<StrengthLibraryView>(), error: Refused }),
  // The exercise library, by muscle, equipment and words; null for any
  Rpc.make('StrengthMoves', {
    payload: {
      muscle: Schema.NullOr(Text(40)),
      equipment: Schema.NullOr(Text(40)),
      text: Schema.NullOr(Text(80)),
    },
    success: Json<StrengthMovesView>(),
    error: Refused,
  }),
  // Every exercise a free session can note, those done before first
  Rpc.make('StrengthChoices', { success: Json<StrengthChoicesView>(), error: Refused }),
  // The strength sessions asked a week, the rest of the programme as it is
  Rpc.make('StrengthWeekly', {
    payload: { sessions: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 6 })) },
    error: Refused,
  }),
  // An activity's exercises, each with its sets in words, and who noted them
  Rpc.make('StrengthLifts', {
    payload: { id: Schema.Int.check(Schema.isGreaterThan(0)), day: Day },
    success: Json<ActivityLifts>(),
    error: Refused,
  }),
  // What a Hevy export would bring to the logbook: nothing saved
  Rpc.make('HevyPreview', {
    payload: { text: Text(MAX_BYTES) },
    success: Json<HevyPreview>(),
    error: Refused,
  }),
  // The same export brought in, with what was said of its names; or nothing written, and the names
  // to answer again
  Rpc.make('HevyImport', {
    payload: { text: Text(MAX_BYTES), chosen: ChosenJson },
    success: Json<Brought>(),
    error: Refused,
  }),
  // Every session of Hevy out of the logbook, as many as the page shows, else refused
  Rpc.make('HevyTakeBack', {
    payload: { sessions: Schema.Int.check(Schema.isGreaterThan(0)) },
    success: Schema.Int,
    error: Refused,
  }),
  // A session done here, into the logbook (its file, then its rows)
  Rpc.make('StrengthSave', { payload: SavedLogJson, error: Refused }),
  // A session of the logbook removed, by its time
  Rpc.make('StrengthDelete', { payload: { time: InstantSchema }, error: Refused }),
  // A machine's settings (its seat, its pin; its load steps), empty to forget them
  Rpc.make('StrengthMachine', {
    payload: {
      exercise: ExerciseId,
      note: Schema.NullOr(Text(200)),
      step_kg: Schema.NullOr(Schema.Finite.check(Schema.isBetween({ minimum: 0.25, maximum: 25 }))),
    },
    error: Refused,
  }),

  // The races, and the next one with its course
  Rpc.make('Races', { success: Json<RacesView>(), error: Refused }),
  // A race with its course for the map and the profile; null when there is none of that slug
  Rpc.make('Race', {
    payload: { slug: SlugSchema },
    success: Json<RaceView>(),
    error: Refused,
  }),
  // A map area of IGN relief and photos: how its download goes (none before one since the
  // server started), and the download started in the background
  Rpc.make('Area', {
    payload: { target: AreaTarget },
    success: Json<AreaProgress | null>(),
    error: Refused,
  }),
  Rpc.make('BuildArea', {
    payload: { target: AreaTarget },
    success: Json<AreaView>(),
    error: Refused,
  }),

  // The /objectifs page and the day's actions on the home page: each goal as of today, the metrics
  // of the parts on, whether Claude can propose; then each change, the goal as saved
  Rpc.make('Goals', { success: Json<GoalsView>(), error: Refused }),
  Rpc.make('CreateGoal', { payload: GoalInputJson, success: Json<Goal>(), error: Refused }),
  Rpc.make('EditGoal', {
    // Each only when it is said: the others stay, or what the page shows in their place is worked out
    payload: {
      id: InstantSchema,
      title: opt(GoalInputJson.fields.title),
      why: opt(GoalInputJson.fields.why),
      obstacle: GoalInputJson.fields.obstacle,
      by: opt(GoalInputJson.fields.by),
      needs_body: GoalInputJson.fields.needs_body,
      priority: GoalInputJson.fields.priority,
      result_after_days: GoalInputJson.fields.result_after_days,
      next_step: GoalInputJson.fields.next_step,
    },
    success: Json<Goal>(),
    error: Refused,
  }),
  Rpc.make('SetGoalState', {
    payload: { id: InstantSchema, to: StateKindJson },
    success: Json<Goal>(),
    error: Refused,
  }),
  Rpc.make('StartMethod', {
    payload: { id: InstantSchema, plan: PlanJson },
    success: Json<Goal>(),
    error: Refused,
  }),
  Rpc.make('AdaptAction', {
    payload: { id: InstantSchema, action: InstantSchema, to: AdaptedActionJson },
    success: Json<Goal>(),
    error: Refused,
  }),
  // A day of an action by hand: done, or not, and why (null: the question was let go by); what it held
  // before comes back with the goal, to undo it
  Rpc.make('TickAction', {
    payload: {
      id: InstantSchema,
      action: InstantSchema,
      day: StatusDay,
      done: Schema.Boolean,
      amount: opt(AmountJson),
      why: opt(Schema.NullOr(SkipReasonJson)),
    },
    success: Json<Replaced<DayNote>>(),
    error: Refused,
  }),
  // The measure's value of a day, null to take it away; the one before it comes back too
  Rpc.make('NoteValue', {
    payload: { id: InstantSchema, day: StatusDay, value: Schema.NullOr(Schema.Finite) },
    success: Json<Replaced<number>>(),
    error: Refused,
  }),
  Rpc.make('SetMilestone', {
    payload: { id: InstantSchema, change: MilestoneChangeJson },
    success: Json<Goal>(),
    error: Refused,
  }),
  // The proposal of a goal's card, taken up as it was read: refused once it is another one
  Rpc.make('StartChallenge', {
    payload: { id: InstantSchema, action: InstantSchema, lever: Text(40), idea: Text(300) },
    success: Json<Goal>(),
    error: Refused,
  }),
  // Three plans asked of Claude, nothing saved
  Rpc.make('ProposePlans', {
    payload: { id: InstantSchema, ...About },
    success: Json<ReadonlyArray<Plan>>(),
    error: Refused,
  }),
  // Three variants of one action asked of Claude, nothing saved
  Rpc.make('ProposeVariants', {
    payload: { id: InstantSchema, action: InstantSchema, ...About },
    success: Json<ReadonlyArray<ActionVariant>>(),
    error: Refused,
  }),

  // The screen of a goal in place of the one the page began from, null for the app's own card. Null: done;
  // blocks: they came meanwhile, and nothing is written
  Rpc.make('ArrangeScreen', {
    payload: {
      goal: InstantSchema,
      was: Schema.NullOr(BlocksJson),
      to: Schema.NullOr(BlocksJson),
    },
    success: Json<Blocks | null>(),
    error: Refused,
  }),
  Rpc.make('TickLine', {
    payload: { goal: InstantSchema, ...LineTickJson.fields },
    success: Schema.Null,
    error: Refused,
  }),
  Rpc.make('AnswerQuestion', {
    payload: { goal: InstantSchema, ...AnsweringJson.fields },
    success: Schema.Null,
    error: Refused,
  }),
  // What it could hold, asked of Claude, nothing saved
  Rpc.make('ProposeScreen', {
    payload: { goal: InstantSchema },
    success: Json<ReadonlyArray<BlockIdea>>(),
    error: Refused,
  }),

  // The /progression page: the levels, the records and the feats, worked out from the days
  Rpc.make('Progression', { success: Json<GameView>(), error: Refused }),
  // Its seasons: the one at the head as it stands, the others, what a season may take
  Rpc.make('Seasons', { success: Json<SeasonsView>(), error: Refused }),
  // The /progression/bilan page: a season that is over
  Rpc.make('SeasonReview', {
    payload: { id: InstantSchema },
    success: Json<SeasonReviewView>(),
    error: Refused,
  }),
  // A new season for no id, else what is given of that one: the form's fields, or its review alone
  Rpc.make('SaveSeason', {
    payload: { id: Schema.NullOr(InstantSchema), season: SeasonEditJson },
    success: Json<Season>(),
    error: Refused,
  }),
  Rpc.make('DeleteSeason', {
    payload: { id: InstantSchema },
    success: Json<Season>(),
    error: Refused,
  }),
  // The text of a review asked of Claude, nothing saved
  Rpc.make('DraftSeasonReview', {
    payload: { id: InstantSchema },
    success: Schema.String,
    error: Refused,
  }),

  // The /essais page: the trials, what their days say; one saved, decided, or three asked of Claude
  Rpc.make('Experiments', { success: Json<ExperimentsView>(), error: Refused }),
  Rpc.make('SaveExperiment', {
    payload: ExperimentInputJson,
    success: Json<Experiment>(),
    error: Refused,
  }),
  Rpc.make('DecideExperiment', {
    payload: { id: InstantSchema, to: DecidedJson, note: NoteJson },
    success: Json<Experiment>(),
    error: Refused,
  }),
  // Nothing saved
  Rpc.make('ProposeExperiments', {
    success: Json<ReadonlyArray<ExperimentIdea>>(),
    error: Refused,
  }),

  // The /projections page: where the last weeks lead by the next race, and the load where the
  // planned sessions take it
  Rpc.make('Projections', { success: Json<ProjectionsView>(), error: Refused }),
  // The /analyses page: what the nights say against bedtime, duration, the day before's load,
  // dinner, the notes and the caffeine left at bedtime
  Rpc.make('Analyses', {
    payload: { days: Schema.Literals(ANALYSIS_PERIODS) },
    success: Json<AnalysesView>(),
    error: Refused,
  }),

  // The /cafe page: 30 days of caffeine, today's curve, the nights compared
  Rpc.make('Caffeine', { success: Json<CaffeineView>(), error: Refused }),
  // A drink with caffeine (the Café card): the intake as saved
  Rpc.make('LogCaffeine', {
    payload: {
      kind: CaffeineIntakeJson.fields.kind,
      mg: opt(Mg),
      day: opt(Day),
      time: opt(ClockSchema),
      note: opt(CaffeineIntakeJson.fields.note),
    },
    success: Json<CaffeineIntake>(),
    error: Refused,
  }),
  Rpc.make('DeleteCaffeine', {
    payload: { time: InstantSchema },
    success: Json<CaffeineIntake>(),
    error: Refused,
  }),

  // The body map: the pains pinned over the last days, and one more
  Rpc.make('BodyHistory', {
    payload: { days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3650 })) },
    success: Json<BodyHistoryView>(),
    error: Refused,
  }),
  Rpc.make('LogNote', {
    payload: {
      day: opt(JournalNoteJson.fields.day),
      text: JournalNoteJson.fields.text,
      body: opt(NoteBodyJson),
    },
    success: Json<JournalNote>(),
    error: Refused,
  }),

  // The blood tests (/bilans): a test and its rows, a report read by Claude (nothing saved), the
  // lines checked and saved, Claude's reading of a test, a test removed
  Rpc.make('Blood', {
    payload: { day: opt(StatusDay) },
    success: Json<BloodView>(),
    error: Refused,
  }),
  Rpc.make('ReadBlood', {
    payload: { files: FilesJson },
    success: Json<ReportAnswer>(),
    error: Refused,
  }),
  Rpc.make('SaveBlood', {
    payload: { day: StatusDay, markers: BloodTestJson.fields.markers },
    success: Json<BloodTest>(),
    error: Refused,
  }),
  Rpc.make('ExplainBlood', {
    payload: { day: StatusDay },
    success: Json<BloodTest>(),
    error: Refused,
  }),
  Rpc.make('DeleteBlood', {
    payload: { day: StatusDay },
    success: Json<BloodTest>(),
    error: Refused,
  }),

  // The /memoire page and its box on the home page: the things and the server's clock (the lists
  // are made in the browser), then each change, what was kept, changed or forgotten
  Rpc.make('Memory', { success: Json<MemoryView>(), error: Refused }),
  // The box as typed, a line a thing (thing.ts says what it refuses)
  Rpc.make('Remember', {
    payload: { text: Text(BOX_LENGTH) },
    success: Json<ReadonlyArray<Thing>>(),
    error: Refused,
  }),
  Rpc.make('ChangeThing', {
    payload: {
      id: InstantSchema,
      // A maximum only: emptied, the core says why (« Écris la chose, ou oublie-la. »)
      text: opt(Text(MAX_TEXT)),
      due: opt(Schema.NullOr(DueJson)),
      done: opt(Schema.Boolean),
    },
    success: Json<Thing>(),
    error: Refused,
  }),
  Rpc.make('ForgetThings', {
    payload: { ids: Schema.NonEmptyArray(InstantSchema) },
    success: Json<ReadonlyArray<Thing>>(),
    error: Refused,
  }),

  // The /memoire/profil page: what the coach may use of its owner, and what Claude proposes, kept as it was
  // read, written (a new one without an id) or erased
  Rpc.make('Profile', { success: Json<ProfileView>(), error: Refused }),
  Rpc.make('KeepFact', {
    payload: { id: InstantSchema },
    success: Json<Fact>(),
    error: Refused,
  }),
  Rpc.make('SaveFact', {
    // A maximum only: emptied, the core says why
    payload: { id: Schema.NullOr(InstantSchema), category: FactCategoryJson, text: Text(MAX_FACT) },
    success: Json<Fact>(),
    error: Refused,
  }),
  Rpc.make('DeleteFact', {
    payload: { id: InstantSchema },
    success: Json<Fact>(),
    error: Refused,
  }),

  // « Dis-moi », the field for anything: whether Claude reads and which parts are on, then what was
  // said or photographed sorted in drafts (nothing saved), and the undo its drafts need beside the
  // others': a note's and a status period's (SetStatus writes the period)
  Rpc.make('SayBox', { success: Json<SayBoxView>(), error: Refused }),
  Rpc.make('Say', {
    payload: FoodAsked.mapMembers(Tuple.map(Schema.fieldsAssign(About))),
    success: Json<Said>(),
    error: Refused,
  }),
  Rpc.make('DeleteStatus', {
    payload: { from: StatusDay, kind: StatusKindSchema },
    success: Json<StatusPeriod>(),
    error: Refused,
  }),
  Rpc.make('DeleteNote', {
    payload: { time: InstantSchema },
    success: Json<JournalNote>(),
    error: Refused,
  }),

  // The applications allowed on the MCP through OAuth, and the MCP's URL
  Rpc.make('Access', { success: Json<AccessView>(), error: Refused }),
  Rpc.make('RevokeAccess', { payload: { id: Text(64) }, error: Refused })
) {}
