import { Schema, pipe, String as Str, Array as Arr } from 'effect'

// The app's look and its optional parts, as the settings hold them (see settings.ts) and as the
// pages and the API read them. Everything beyond the Garmin core (activities, runs, sleep, the
// watch's workouts) is optional and off until asked for.

// The looks. Two are light or dark as the system asks: `classic` (the app's own, the system's
// typeface) and `paper` (ink on paper: a serif for headings, hairlines, square corners). The third,
// `hologram` (ice lines on black), is always dark.
export const THEMES = ['classic', 'paper', 'hologram'] as const
// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const Theme = Schema.Literals(THEMES)
export type Theme = typeof Theme.Type
export const DEFAULT_THEME: Theme = 'classic'
// The page's colour of a theme that has only one, its sheet's --page: a phone's status bar takes it.
// The two that follow the system have two pages, and a head's meta carries no `media`.
export const PAGE_COLOR: Partial<Record<Theme, string>> = { hologram: '#05080a' }

// The optional parts, each with its pages and its MCP tools (see api/public.ts's `feature`):
// - today: the home page opens on the day (the night's verdict, the planned session, energy)
// - journal: the user's notes (log_note), listed on the home page
// - memory: a box for what must not be forgotten, what is due on the home page (/memoire)
// - body: the 3D body map to pin a pain on (/body, body_history)
// - blood: the blood tests read from the lab's report, their levels and real changes (/bilans)
// - sleep: the analysis of the nights and the meal log (sleep_insights, log_meal)
// - caffeine: the caffeine tracker (/cafe)
// - races: the target races, their courses in 3D and their pacing (/races), courses on the watch
// - goals: life goals, the methods proposed for them and the adherence measured (/objectifs)
// - nutrition: the food diary (/repas), the nutrition plan, the weight trend and the supplements
//   (/nutrition)
// - strength: the strength programme, its session player and logbook (/renfo)
export const FEATURES = [
  'today',
  'journal',
  'memory',
  'body',
  'blood',
  'sleep',
  'caffeine',
  'races',
  'goals',
  'nutrition',
  'strength',
] as const
// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const Feature = Schema.Literals(FEATURES)
export type Feature = typeof Feature.Type

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const SettingsJson = Schema.Struct({
  theme: Theme,
  features: Schema.Array(Feature),
})
export type SettingsJson = typeof SettingsJson.Type

// HEALTH_FEATURES: `all`, or the features' names separated by commas
export const parseFeatures = (text: string): ReadonlyArray<Feature> => {
  const asked = new Set(
    pipe(
      text,
      Str.split(','),
      Arr.map((part) => pipe(part, Str.trim, Str.toLowerCase)),
      Arr.filter((part) => part !== '')
    )
  )
  return asked.has('all') ? FEATURES : Arr.filter(FEATURES, (feature) => asked.has(feature))
}
