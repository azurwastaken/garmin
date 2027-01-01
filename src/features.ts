import { Schema, pipe, String as Str, Array as Arr } from 'effect'

// The app's look and its optional parts, as the settings hold them (see settings.ts) and as the
// pages and the API read them. Everything beyond the Garmin core (activities, runs, sleep, the
// watch's workouts) is optional and off until asked for.

// The looks, the default first. Three are always dark: `refuge` (a lake between the firs, its light the
// hour's, what is planned on beige paper), `aurora` (a blue night under the northern lights) and
// `hologram` (ice lines on black). Four are light or dark as the system asks: `classic` (warm paper and
// white cards), `paper` (ink on paper: a serif, hairlines, square corners), `pastel` (a wash a place,
// everything round) and `track` (tall black type and a fluorescent yellow).
export const THEMES = [
  'refuge',
  'classic',
  'paper',
  'pastel',
  'track',
  'aurora',
  'hologram',
] as const
// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const Theme = Schema.Literals(THEMES)
export type Theme = typeof Theme.Type
export const DEFAULT_THEME: Theme = 'refuge'
// The page's colour of a theme that has only one, its sheet's --page: a phone's status bar takes it.
// Those that follow the system have two pages, and a head's meta carries no `media`.
export const PAGE_COLOR: Partial<Record<Theme, string>> = {
  aurora: '#0b0b21',
  hologram: '#05080a',
  refuge: '#0c251e',
}

// The home page's arrangements, the same day in each: `dial` (a 24-hour dial, the one thing to do now
// at its centre), `thread` (the coach's words, then the day read from top to bottom) and `board`
// (the figures and their trends at a glance)
export const HOMES = ['dial', 'thread', 'board'] as const
// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const Home = Schema.Literals(HOMES)
export type Home = typeof Home.Type
// The arrangement shown: the one chosen, else the one the theme was drawn around
export const homeOf = (settings: { readonly theme: Theme; readonly home?: Home }): Home =>
  settings.home ?? (settings.theme === 'refuge' ? 'board' : 'dial')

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
// - game: a level a domain, the records and the rare feats, worked out from the days (/progression),
//   and the lantern of the home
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
  'game',
  'experiments',
  'nutrition',
  'strength',
] as const
// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const Feature = Schema.Literals(FEATURES)
export type Feature = typeof Feature.Type

// Each part as the settings page shows it, and as a refusal names it while it is off
export const FEATURE_LABELS: Record<Feature, { readonly name: string; readonly about: string }> = {
  today: {
    name: 'Aujourd’hui',
    about: 'La page d’accueil s’ouvre sur ta journée, avec la nuit, la séance prévue et l’énergie.',
  },
  journal: { name: 'Journal', about: 'Des notes datées (une douleur, un ressenti), via le MCP.' },
  memory: {
    name: 'Mémoire',
    about: 'Une boîte où tout jeter, et ce qui est dû aujourd’hui sur l’accueil.',
  },
  body: { name: 'Corps', about: 'La carte du corps en 3D, pour situer une douleur.' },
  blood: {
    name: 'Bilans sanguins',
    about:
      'Tes analyses lues depuis le PDF ou une photo, ce qui sort des bornes, ce qui a vraiment changé.',
  },
  sleep: {
    name: 'Analyse du sommeil',
    about: 'Ce qui va avec les bonnes nuits, et le journal des repas.',
  },
  caffeine: { name: 'Café', about: 'Le suivi de la caféine et son effet sur les nuits.' },
  races: {
    name: 'Courses',
    about:
      'Les courses que tu vises, avec leur parcours en 3D, l’allure et le parcours sur ta montre.',
  },
  goals: {
    name: 'Objectifs',
    about: 'Un but, une méthode proposée par Claude, et ton suivi mesuré jour après jour.',
  },
  game: {
    name: 'Progression',
    about:
      'Rangs par domaine, records personnels et hauts faits, calculés depuis tes vraies données, et la lanterne de l’accueil.',
  },
  experiments: {
    name: 'Essais',
    about: 'Un seul changement, sur 14 ou 28 jours, comparé aux semaines d’avant.',
  },
  nutrition: {
    name: 'Nutrition',
    about:
      'Le journal des repas (photo, phrase ou Yazio), le plan alimentaire, la tendance du poids, les compléments.',
  },
  strength: { name: 'Renfo', about: 'Le programme de renforcement, ses séances et son carnet.' },
}

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const SettingsJson = Schema.Struct({
  theme: Theme,
  // Left out: the theme's own (`homeOf`), or what it was when it is saved again
  home: Schema.optionalKey(Home),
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
