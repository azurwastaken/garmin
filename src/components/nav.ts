// The app's pages in their groups (routes/__root.tsx). On a phone the tabs make the tab bar and the
// rest sits in its Plus sheet: the other pages, then the settings. The desktop header shows the
// same groups. A tab with pages of its own (Entraînement, Récup) switches between them at the top
// of each (components/tab-pages.tsx).
export const TRAINING = {
  to: '/activities',
  label: 'Entraînement',
  pages: [
    { to: '/activities', label: 'Séances' },
    { to: '/runs', label: 'Sorties' },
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

export const TABS = [
  { to: '/', label: 'Aujourd’hui', pages: [] },
  TRAINING,
  RECOVERY,
  { to: '/races', label: 'Objectifs', pages: [] },
] as const

export const MORE = [
  { to: '/renfo', label: 'Renfo' },
  { to: '/nutrition', label: 'Nutrition' },
  { to: '/cafe', label: 'Café' },
  { to: '/body', label: 'Corps' },
] as const

export const SETTINGS = [
  { to: '/garmin', label: 'Connexion Garmin' },
  { to: '/access', label: 'Accès MCP' },
  { to: '/password', label: 'Mot de passe' },
] as const

export type Tab = (typeof TABS)[number]

// The path is the page or under it (/activities/25161183480 under /activities); home only itself
const within = (path: string, page: string): boolean =>
  page === '/' ? path === '/' : path === page || path.startsWith(`${page}/`)

// The tab the path belongs to: its page, one of its pages, or under one; null for the sheet's
export const tabOf = (path: string): Tab['to'] | null =>
  TABS.find((tab) => [tab.to, ...tab.pages.map((page) => page.to)].some((to) => within(path, to)))
    ?.to ?? null

// Whether the Plus tab is the active one: a page of the sheet, or under one, that no tab claims
export const inMore = (path: string): boolean =>
  tabOf(path) === null && [...MORE, ...SETTINGS].some(({ to }) => within(path, to))

// A page's title in the browser and the home screen's switcher
export const pageTitle = (name: string): string => `Jarvis · ${name}`
