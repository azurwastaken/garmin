import { Array as Arr } from 'effect'

import { PAGE_COLOR } from '../features.ts'
import type { Feature, Theme } from '../features.ts'

import type { IconName } from './kit/icons.ts'
import { AppRoute, FEATURE_OF } from './routes.ts'

// The app's pages in five places, each a short word: the day, the sport, the meals, the body's
// health, where it is all heading. A phone shows them in a bar along the bottom, a wider screen
// down its side (see app.ts); the settings sit apart, in the Réglages menu. A page of an optional
// part shows while that part is on, a place left with no page goes; Jour always stays.

export type PlaceKey = 'day' | 'sport' | 'meals' | 'health' | 'ahead'

// Where each page sits: its place, the Réglages menu, or nowhere (the pages before a login, an
// unknown address). The pages under a place's own (a session, a race, the strength session) light
// that place too.
const PLACE: Record<AppRoute['_tag'], PlaceKey | 'settings' | null> = {
  Home: 'day',
  Memory: 'day',
  Week: 'sport',
  Activities: 'sport',
  Activity: 'sport',
  Runs: 'sport',
  Strength: 'sport',
  StrengthSession: 'sport',
  StrengthExercises: 'sport',
  StrengthMoves: 'sport',
  Food: 'meals',
  Nutrition: 'meals',
  Caffeine: 'meals',
  Sleep: 'health',
  Body: 'health',
  Blood: 'health',
  Analyses: 'health',
  Goals: 'ahead',
  Races: 'ahead',
  Race: 'ahead',
  Projections: 'ahead',
  Settings: 'settings',
  Garmin: 'settings',
  Access: 'settings',
  Password: 'settings',
  Login: null,
  Setup: null,
  NotFound: null,
}

export const placeOf = (tag: AppRoute['_tag']): PlaceKey | 'settings' | null => PLACE[tag]

export interface Page {
  readonly route: AppRoute['_tag']
  readonly href: string
  readonly label: string
}

export interface Place {
  readonly key: PlaceKey
  readonly label: string
  readonly icon: IconName
  // Its first page that is on
  readonly href: string
  readonly pages: Arr.NonEmptyReadonlyArray<Page>
}

const PLACES: ReadonlyArray<Omit<Place, 'href'>> = [
  {
    key: 'day',
    label: 'Jour',
    icon: 'sun',
    pages: [
      { route: 'Home', href: AppRoute.Home.href(), label: 'Aujourd’hui' },
      { route: 'Memory', href: AppRoute.Memory.href(), label: 'Mémoire' },
    ],
  },
  {
    key: 'sport',
    label: 'Sport',
    icon: 'activity',
    pages: [
      { route: 'Week', href: AppRoute.Week.href(), label: 'Semaine' },
      { route: 'Activities', href: AppRoute.Activities.href(), label: 'Séances' },
      { route: 'Runs', href: AppRoute.Runs.href(), label: 'Tendances' },
      { route: 'Strength', href: AppRoute.Strength.href(), label: 'Renfo' },
    ],
  },
  {
    key: 'meals',
    label: 'Repas',
    icon: 'utensils',
    pages: [
      { route: 'Food', href: AppRoute.Food.href(), label: 'Repas' },
      { route: 'Nutrition', href: AppRoute.Nutrition.href(), label: 'Poids' },
      { route: 'Caffeine', href: AppRoute.Caffeine.href(), label: 'Café' },
    ],
  },
  {
    key: 'health',
    label: 'Santé',
    icon: 'heart-pulse',
    pages: [
      { route: 'Sleep', href: AppRoute.Sleep.href(), label: 'Sommeil' },
      { route: 'Body', href: AppRoute.Body.href(), label: 'Corps' },
      { route: 'Blood', href: AppRoute.Blood.href(), label: 'Bilans' },
      { route: 'Analyses', href: AppRoute.Analyses.href(), label: 'Analyses' },
    ],
  },
  {
    key: 'ahead',
    label: 'Cap',
    icon: 'compass',
    pages: [
      { route: 'Goals', href: AppRoute.Goals.href(), label: 'Objectifs' },
      { route: 'Races', href: AppRoute.Races.href(), label: 'Courses' },
      { route: 'Projections', href: AppRoute.Projections.href(), label: 'Projections' },
    ],
  },
]

// The places of the parts that are on, each with its pages that are on
export const placesOf = (features: ReadonlyArray<Feature>): ReadonlyArray<Place> =>
  Arr.flatMap(PLACES, (place) => {
    const pages = Arr.filter(place.pages, ({ route }) => {
      const feature = FEATURE_OF[route]
      return feature === undefined || features.includes(feature)
    })
    return Arr.isReadonlyArrayNonEmpty(pages)
      ? [{ ...place, href: Arr.headNonEmpty(pages).href, pages }]
      : []
  })

// Refuge draws the five its own way: the sun over the lake, the summit, the orchard, the night
const LAKE_ICONS: Record<PlaceKey, IconName> = {
  day: 'sunrise',
  sport: 'mountain',
  meals: 'apple',
  health: 'moon',
  ahead: 'compass',
}
export const iconOf = (place: Pick<Place, 'key' | 'icon'>, theme: Theme): IconName =>
  theme === 'refuge' ? LAKE_ICONS[place.key] : place.icon

// The colour a phone's status bar takes. Refuge's page has the light of its place (its sheet's noon and
// night), and is told apart here; the home keeps dawn's, its hour being the browser's to know
const NOON = '#092723'
const NIGHT = '#091629'
const LIT_BY_NIGHT = new Set<AppRoute['_tag']>(['Access', 'Password', 'Login', 'NotFound'])
export const pageColorOf = (theme: Theme, tag: AppRoute['_tag']): string | undefined => {
  const place = placeOf(tag)
  if (theme !== 'refuge' || place === 'day' || place === 'meals') {
    return PAGE_COLOR[theme]
  }
  if (place === 'health' || LIT_BY_NIGHT.has(tag)) {
    return NIGHT
  }
  return place === null ? PAGE_COLOR[theme] : NOON
}

// The Réglages menu, then the way out
export const SETTINGS: Arr.NonEmptyReadonlyArray<Page> = [
  { route: 'Settings', href: AppRoute.Settings.href(), label: 'Apparence et fonctions' },
  { route: 'Garmin', href: AppRoute.Garmin.href(), label: 'Tes comptes' },
  { route: 'Access', href: AppRoute.Access.href(), label: 'Accès pour Claude' },
  { route: 'Password', href: AppRoute.Password.href(), label: 'Mot de passe' },
]

// A page the navigation leads to, rather than one opened from a page (a session, a race)
const isOwnPage = (tag: AppRoute['_tag']) =>
  Arr.some(
    [...Arr.flatMap(PLACES, ({ pages }) => pages), ...SETTINGS],
    ({ route }) => route === tag
  )

// How a page arrives (styles/shell.css): one opened from a page comes from the right, the page it
// was opened from comes back from the left, any other just takes its place
export const movementOf = (from: AppRoute['_tag'], to: AppRoute['_tag']): ReadonlyArray<string> => {
  if (placeOf(from) !== placeOf(to) || isOwnPage(from) === isOwnPage(to)) {
    return []
  }
  return isOwnPage(from) ? ['deeper'] : ['back']
}
