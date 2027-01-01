import { Effect, Schema } from 'effect'
import { Route } from 'effect/ui'

import {
  ANALYSIS_PERIODS,
  BODY_PERIODS,
  NUTRITION_SPANS,
  RUNS_SPANS,
  SLEEP_PERIODS,
} from '../api/periods.ts'
import { InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import type { Feature } from '../features.ts'
import { KindJson } from '../goals/screen.ts'
import { Monday, StatusDay } from '../morning/status.ts'
import { EXERCISE_IDS } from '../strength/lighter.ts'

// What was just done of a season, for the page one is sent to
export const SaidJson = Schema.Literals(['created', 'changed', 'deleted'])
export type Said = typeof SaidJson.Type

// The app's pages: one route a page, its params and search decoded here. A search value that
// does not decode is dropped from the URL; a default is never printed.

const withDefault = <S extends Schema.Top>(schema: S, value: S['Encoded']) =>
  schema.pipe(Schema.withDecodingDefaultKey(Effect.succeed(value)))

// What was just done to a goal's own screen, said on its page: another one was there when one went to leave it
export const ScreenSaidJson = Schema.Literals(['applied', 'replaced', 'changed'])
export type ScreenSaid = typeof ScreenSaidJson.Type

// Which part of arranging a goal's screen: what to do, the order, a new block, one block, how it looks, and
// back to the app's own card
export const SCREEN_VIEWS = ['choix', 'ordre', 'ajout', 'bloc', 'apercu', 'standard'] as const
export type ScreenViewName = (typeof SCREEN_VIEWS)[number]

const LibraryChoice = Schema.String.check(Schema.isPattern(/^[a-z-]{1,40}$/u))

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const AppRoute = Route.union({
  Home: Route.make('/'),
  Memory: Route.make('/memoire'),
  // The coach's week, of a Monday (this one when left out)
  Week: Route.make('/semaine', { search: { week: Schema.optional(Monday) } }),
  Activities: Route.make('/activities', {
    search: { sport: Schema.optional(Schema.String.check(Schema.isPattern(/^[a-z_]{1,40}$/u))) },
  }),
  Activity: Route.make('/activities/:id', {
    params: { id: Schema.String.check(Schema.isPattern(/^\d{1,20}$/u)) },
  }),
  Runs: Route.make('/runs', { search: { span: withDefault(Schema.Literals(RUNS_SPANS), 26) } }),
  Sleep: Route.make('/sleep', {
    search: { days: withDefault(Schema.Literals(SLEEP_PERIODS), 30) },
  }),
  Races: Route.make('/races', {
    // What an upload was refused for (see server/upload.ts)
    search: { error: Schema.optional(Schema.String), detail: Schema.optional(Schema.String) },
  }),
  Race: Route.make('/races/:slug', { params: { slug: Schema.String } }),
  // The goal shown beside the list, by its own name or by its milestones', then open
  Goals: Route.make('/objectifs', {
    search: {
      goal: Schema.optional(InstantSchema),
      milestones: Schema.optional(InstantSchema),
      said: Schema.optional(ScreenSaidJson),
    },
  }),
  // The screen of a goal, arranged: a path a stage, so that Back and the focus are the router's.
  // block, kind: what is being set, one there is or a new one
  Screen: Route.make('/objectifs/:goal/ecran/:view', {
    params: { goal: InstantSchema, view: Schema.Literals(SCREEN_VIEWS) },
    search: { block: Schema.optional(InstantSchema), kind: Schema.optional(KindJson) },
  }),
  // The season a list opens on, and what was just done of one
  Progression: Route.make('/progression', {
    search: { season: Schema.optional(InstantSchema), said: Schema.optional(SaidJson) },
  }),
  // One season's form, a new one's without an id. boss: its tests' list open; from: where it goes back to
  Season: Route.make('/progression/saison', {
    search: {
      id: Schema.optional(InstantSchema),
      boss: Schema.optional(Schema.Boolean),
      from: Schema.optional(Schema.Literal('review')),
    },
  }),
  SeasonReview: Route.make('/progression/bilan', {
    search: {
      id: Schema.optional(InstantSchema),
      said: Schema.optional(Schema.Literal('changed')),
    },
  }),
  Projections: Route.make('/projections'),
  Analyses: Route.make('/analyses', {
    search: { days: withDefault(Schema.Literals(ANALYSIS_PERIODS), 90) },
  }),
  Body: Route.make('/body', { search: { days: withDefault(Schema.Literals(BODY_PERIODS), 30) } }),
  Blood: Route.make('/bilans', { search: { day: Schema.optional(StatusDay) } }),
  Strength: Route.make('/renfo', {
    search: { variant: withDefault(Schema.Literals(['gym', 'maison']), 'gym') },
  }),
  StrengthSession: Route.make('/renfo/seance', {
    search: {
      source: withDefault(Schema.Literals(['program', 'home']), 'program'),
      id: withDefault(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9-]{1,40}$/u)), 'A'),
      variant: withDefault(Schema.Literals(['gym', 'maison']), 'gym'),
      // The morning's lighter version (lighter.ts): the exercises it regresses besides the heavy ones
      light: Schema.optional(Schema.Boolean),
      regress: Schema.optional(Schema.String.check(Schema.isPattern(EXERCISE_IDS))),
    },
  }),
  StrengthExercises: Route.make('/renfo/exercices'),
  // What the exercise library is asked (see strength/library.ts)
  StrengthMoves: Route.make('/renfo/bibliotheque', {
    search: {
      muscle: Schema.optional(LibraryChoice),
      equipment: Schema.optional(LibraryChoice),
      q: Schema.optional(Schema.Trim.check(Schema.isBetweenLength(1, 80))),
    },
  }),
  Food: Route.make('/repas', { search: { day: Schema.optional(StatusDay) } }),
  Nutrition: Route.make('/nutrition', {
    search: { days: withDefault(Schema.Literals(NUTRITION_SPANS), 90) },
  }),
  Caffeine: Route.make('/cafe'),
  Garmin: Route.make('/garmin', {
    // What the Withings or Strava callback came to (see server/withings.ts, server/strava.ts)
    search: {
      withings: Schema.optional(Schema.Literals(['connected', 'denied', 'failed', 'off'])),
      strava: Schema.optional(Schema.Literals(['connected', 'denied', 'scope', 'failed', 'off'])),
    },
  }),
  Access: Route.make('/access'),
  Settings: Route.make('/settings'),
  Password: Route.make('/password', {
    search: { error: Schema.optional(Schema.String), changed: Schema.optional(Schema.String) },
  }),
  Login: Route.make('/login', {
    search: { next: Schema.optional(Schema.String), error: Schema.optional(Schema.String) },
  }),
  Setup: Route.make('/setup', { search: { error: Schema.optional(Schema.String) } }),
  NotFound: Route.make('/*'),
})

export type AppRoute = typeof AppRoute.Type

// A goal's card, then its milestones: their place on the goals' page, and the way there
export const goalId = (goal: Instant) => `objectif-${goal}`
export const goalHref = (goal: Instant, said?: ScreenSaid) =>
  `${AppRoute.Goals.href({ search: { goal, said } })}#${goalId(goal)}`
type ScreenSearch = (typeof AppRoute.cases.Screen.Type)['search']
export const screenHref = (goal: Instant, view: ScreenViewName, search: ScreenSearch = {}) =>
  AppRoute.Screen.href({ params: { goal, view }, search })
export const milestonesId = (goal: Instant) => `jalons-${goal}`
export const milestonesHref = (goal: Instant) =>
  `${AppRoute.Goals.href({ search: { milestones: goal } })}#${milestonesId(goal)}`
// A season's line in the lists of its page
export const seasonId = (season: Instant) => `saison-${season}`
export const seasonHref = (season: Instant, said?: Said) =>
  `${AppRoute.Progression.href({ search: { season, said } })}#${seasonId(season)}`
// The tests a season's form offers, their list open
export const BOSSES_ID = 'boss'
export const bossesHref = (season: Instant) =>
  `${AppRoute.Season.href({ search: { id: season, boss: true } })}#${BOSSES_ID}`

// The page that stands for one under it, in its place's list
export const UNDER: Partial<Record<AppRoute['_tag'], AppRoute['_tag']>> = {
  Screen: 'Goals',
  Season: 'Progression',
  SeasonReview: 'Progression',
}

// The optional part of the app a page belongs to (see features.ts): not found while it is off
export const FEATURE_OF: Partial<Record<AppRoute['_tag'], Feature>> = {
  Races: 'races',
  Race: 'races',
  Goals: 'goals',
  Screen: 'goals',
  Progression: 'game',
  Season: 'game',
  SeasonReview: 'game',
  Memory: 'memory',
  // The nights' analysis, the sleep part's; its café section with the caffeine part too
  Analyses: 'sleep',
  Body: 'body',
  Blood: 'blood',
  Strength: 'strength',
  StrengthSession: 'strength',
  StrengthExercises: 'strength',
  StrengthMoves: 'strength',
  Food: 'nutrition',
  Nutrition: 'nutrition',
  Caffeine: 'caffeine',
}

// The pages without the app's chrome: before any login
export const BARE: ReadonlySet<AppRoute['_tag']> = new Set(['Login', 'Setup'])
