// The app's pages in five tabs (routes/__root.tsx): the phone's tab bar and the desktop header. A
// tab with pages of its own switches between them at the top of each (components/tab-pages.tsx).
// The settings sit apart, in the header's Réglages menu.
export const TRAINING = {
  to: '/activities',
  label: 'Entraînement',
  pages: [
    { to: '/activities', label: 'Séances' },
    { to: '/runs', label: 'Sorties' },
    { to: '/renfo', label: 'Renfo' },
  ],
} as const

export const RECOVERY = {
  to: '/sleep',
  label: 'Récup',
  pages: [
    { to: '/sleep', label: 'Sommeil' },
    { to: '/body', label: 'Corps' },
  ],
} as const

export const NUTRITION = {
  to: '/nutrition',
  label: 'Nutrition',
  pages: [
    { to: '/nutrition', label: 'Poids & repas' },
    { to: '/cafe', label: 'Café' },
  ],
} as const

// Where it is all heading: the races, where the last weeks lead, what the data say together
export const VISION = {
  to: '/races',
  label: 'Vision',
  pages: [
    { to: '/races', label: 'Objectifs' },
    { to: '/projections', label: 'Projections' },
    { to: '/analyses', label: 'Analyses' },
  ],
} as const

export const TABS = [
  { to: '/', label: 'Aujourd’hui', pages: [] },
  TRAINING,
  RECOVERY,
  NUTRITION,
  VISION,
] as const

// A tab with pages of its own
export type Group = typeof TRAINING | typeof RECOVERY | typeof NUTRITION | typeof VISION

export const SETTINGS = [
  { to: '/garmin', label: 'Connexion Garmin' },
  { to: '/access', label: 'Accès MCP' },
  { to: '/password', label: 'Mot de passe' },
] as const

export type Tab = (typeof TABS)[number]

// The path is the page or under it (/activities/25161183480 under /activities); home only itself
const within = (path: string, page: string): boolean =>
  page === '/' ? path === '/' : path === page || path.startsWith(`${page}/`)

// The tab the path belongs to: its page, one of its pages, or under one; null for the settings'
export const tabOf = (path: string): Tab['to'] | null =>
  TABS.find((tab) => [tab.to, ...tab.pages.map((page) => page.to)].some((to) => within(path, to)))
    ?.to ?? null

// Whether the Réglages menu holds the page: one of the settings or under one
export const inSettings = (path: string): boolean => SETTINGS.some(({ to }) => within(path, to))

// A page's title in the browser and the home screen's switcher
export const pageTitle = (name: string): string => `Jarvis · ${name}`
