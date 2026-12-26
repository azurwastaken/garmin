import { Array as Arr } from 'effect'

import type { Feature } from '../features.ts'

import { AppRoute, FEATURE_OF } from './routes.ts'

// The app's pages in five tabs: the phone's tab bar, and the header's tabs on a wider screen. A
// tab with several pages switches between them over the page (see app.ts); the settings sit apart,
// in the header's Réglages menu. A page of an optional part shows while that part is on, a tab
// left with no page goes; Aujourd'hui always stays.

export type TabKey = 'today' | 'training' | 'recovery' | 'nutrition' | 'vision'

// Where each page sits: its tab, the Réglages menu, or nowhere (the pages before a login, an
// unknown address). The pages under a tab's own (a session, a race, the strength session) light
// that tab too.
const PLACE: Record<AppRoute['_tag'], TabKey | 'settings' | null> = {
  Home: 'today',
  Memory: 'today',
  Week: 'training',
  Activities: 'training',
  Activity: 'training',
  Runs: 'training',
  Strength: 'training',
  StrengthSession: 'training',
  StrengthExercises: 'training',
  StrengthMoves: 'training',
  Sleep: 'recovery',
  Body: 'recovery',
  Blood: 'recovery',
  Food: 'nutrition',
  Nutrition: 'nutrition',
  Caffeine: 'nutrition',
  Races: 'vision',
  Race: 'vision',
  Goals: 'vision',
  Projections: 'vision',
  Analyses: 'vision',
  Settings: 'settings',
  Garmin: 'settings',
  Access: 'settings',
  Password: 'settings',
  Login: null,
  Setup: null,
  NotFound: null,
}

export const placeOf = (tag: AppRoute['_tag']): TabKey | 'settings' | null => PLACE[tag]

export interface Page {
  readonly route: AppRoute['_tag']
  readonly href: string
  readonly label: string
}

export interface Tab {
  readonly key: TabKey
  readonly label: string
  // Its first page that is on
  readonly href: string
  readonly pages: Arr.NonEmptyReadonlyArray<Page>
}

const TABS: ReadonlyArray<Omit<Tab, 'href'>> = [
  {
    key: 'today',
    label: 'Aujourd’hui',
    pages: [
      { route: 'Home', href: AppRoute.Home.href(), label: 'Jour' },
      { route: 'Memory', href: AppRoute.Memory.href(), label: 'Mémoire' },
    ],
  },
  {
    key: 'training',
    label: 'Entraînement',
    pages: [
      { route: 'Week', href: AppRoute.Week.href(), label: 'Semaine' },
      { route: 'Activities', href: AppRoute.Activities.href(), label: 'Séances' },
      { route: 'Runs', href: AppRoute.Runs.href(), label: 'Sorties' },
      { route: 'Strength', href: AppRoute.Strength.href(), label: 'Renfo' },
    ],
  },
  {
    key: 'recovery',
    label: 'Récup',
    pages: [
      { route: 'Sleep', href: AppRoute.Sleep.href(), label: 'Sommeil' },
      { route: 'Body', href: AppRoute.Body.href(), label: 'Corps' },
      { route: 'Blood', href: AppRoute.Blood.href(), label: 'Bilans' },
    ],
  },
  {
    key: 'nutrition',
    label: 'Nutrition',
    pages: [
      { route: 'Food', href: AppRoute.Food.href(), label: 'Repas' },
      { route: 'Nutrition', href: AppRoute.Nutrition.href(), label: 'Poids' },
      { route: 'Caffeine', href: AppRoute.Caffeine.href(), label: 'Café' },
    ],
  },
  // Where it is all heading: the goals, the races, where the last weeks lead, what the data say
  // together
  {
    key: 'vision',
    label: 'Vision',
    pages: [
      { route: 'Goals', href: AppRoute.Goals.href(), label: 'Objectifs' },
      { route: 'Races', href: AppRoute.Races.href(), label: 'Courses' },
      { route: 'Projections', href: AppRoute.Projections.href(), label: 'Projections' },
      { route: 'Analyses', href: AppRoute.Analyses.href(), label: 'Analyses' },
    ],
  },
]

const asStats = (pages: Arr.NonEmptyReadonlyArray<Page>) =>
  Arr.map(pages, (page) => (page.route === 'Home' ? { ...page, label: 'Stats' } : page))

// The tabs of the parts that are on, each with its pages that are on. The home page is the day
// while that part is on, the core's stats otherwise: its tab and its own label say which.
export const tabsOf = (features: ReadonlyArray<Feature>): ReadonlyArray<Tab> =>
  Arr.flatMap(TABS, (tab) => {
    const pages = Arr.filter(tab.pages, ({ route }) => {
      const feature = FEATURE_OF[route]
      return feature === undefined || features.includes(feature)
    })
    if (!Arr.isReadonlyArrayNonEmpty(pages)) {
      return []
    }
    const stats = tab.key === 'today' && !features.includes('today')
    return [
      {
        ...tab,
        label: stats ? 'Stats' : tab.label,
        href: Arr.headNonEmpty(pages).href,
        pages: stats ? asStats(pages) : pages,
      },
    ]
  })

// The Réglages menu, then the way out
export const SETTINGS: Arr.NonEmptyReadonlyArray<Page> = [
  { route: 'Settings', href: AppRoute.Settings.href(), label: 'Apparence et fonctions' },
  { route: 'Garmin', href: AppRoute.Garmin.href(), label: 'Connexion Garmin' },
  { route: 'Access', href: AppRoute.Access.href(), label: 'Accès MCP' },
  { route: 'Password', href: AppRoute.Password.href(), label: 'Mot de passe' },
]
