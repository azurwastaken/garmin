import {
  createRootRoute,
  HeadContent,
  Link,
  Outlet,
  Scripts,
  useRouterState,
} from '@tanstack/react-router'

import { inMore, MORE, SETTINGS, type Tab, TABS, tabOf } from '#src/components/nav.ts'

import css from '../styles.css?url'

// The browser's and the home screen's colour: the sheet's --page (src/styles.test.ts holds them
// equal, the manifest's too)
const THEME = '#f5f5f3'

// The document shell: the nav (but on the login and first-password pages) and the pages. Added to
// a phone's home screen it opens standalone as Jarvis (public/manifest.webmanifest), with no
// service worker: health data is never cached offline.
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { name: 'robots', content: 'noindex' },
      { name: 'theme-color', content: THEME },
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
      { name: 'apple-mobile-web-app-title', content: 'Jarvis' },
      { title: 'Jarvis' },
    ],
    links: [
      // The two typefaces (styles.css's @font-face), fetched with the sheet rather than after it
      ...['/fonts/archivo.woff2', '/fonts/newsreader.woff2'].map((href) => ({
        rel: 'preload',
        href,
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous' as const,
      })),
      { rel: 'stylesheet', href: css },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
    ],
  }),
  shellComponent: ({ children }) => (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  ),
  component: Layout,
})

function Layout() {
  const path = useRouterState({ select: (state) => state.location.pathname })
  if (path === '/login' || path === '/setup') return <Outlet />
  const tab = tabOf(path)
  return (
    <div className="shell">
      <header className="top">
        <Link to="/" className="brand">
          Jarvis
        </Link>
        <nav className="top-tabs" aria-label="Navigation">
          {TABS.map((page) => (
            <TabLink key={page.to} page={page} active={page.to === tab} />
          ))}
        </nav>
        <nav className="top-more" aria-label="Plus de pages">
          {MORE.map((page) => (
            <PageLink key={page.to} page={page} />
          ))}
        </nav>
        <button type="button" className="top-settings" popoverTarget="settings">
          Réglages
        </button>
      </header>
      <nav
        id="settings"
        popover="auto"
        className="menu"
        aria-label="Réglages"
        onClick={closeOnLink}
      >
        {SETTINGS.map((page) => (
          <PageLink key={page.to} page={page} />
        ))}
        <LogoutForm />
      </nav>
      <Outlet />
      <TabBar path={path} tab={tab} />
    </div>
  )
}

// A popover closes on any link in it, the current page's included
const closeOnLink = (event: React.MouseEvent<HTMLElement>) => {
  if (event.target instanceof Element && event.target.closest('a') !== null) {
    event.currentTarget.hidePopover()
  }
}

// Phones: the tabs, then Plus: a sheet (a popover: light dismiss, Esc) with the other pages, then
// the settings
function TabBar({ path, tab }: { readonly path: string; readonly tab: Tab['to'] | null }) {
  return (
    <>
      <nav className="tabs" aria-label="Navigation">
        {TABS.map((page) => (
          <TabLink key={page.to} page={page} active={page.to === tab} />
        ))}
        <button
          type="button"
          popoverTarget="more"
          data-status={inMore(path) ? 'active' : undefined}
        >
          Plus
        </button>
      </nav>
      <nav
        id="more"
        popover="auto"
        className="sheet"
        aria-label="Plus de pages"
        onClick={closeOnLink}
      >
        {MORE.map((page) => (
          <PageLink key={page.to} page={page} />
        ))}
        <p className="sheet-head">Réglages</p>
        {SETTINGS.map((page) => (
          <PageLink key={page.to} page={page} />
        ))}
        <LogoutForm />
      </nav>
    </>
  )
}

// A tab: active on its own page and on its group's (Entraînement on /runs), which the link alone
// would not know
function TabLink({ page, active }: { readonly page: Tab; readonly active: boolean }) {
  return (
    <Link
      to={page.to}
      activeOptions={{ exact: true }}
      data-status={active ? 'active' : undefined}
      aria-current={active ? 'true' : undefined}
    >
      {page.label}
    </Link>
  )
}

function PageLink({ page }: { readonly page: (typeof MORE)[number] | (typeof SETTINGS)[number] }) {
  return <Link to={page.to}>{page.label}</Link>
}

function LogoutForm() {
  return (
    <form method="post" action="/auth/logout">
      <button type="submit">Déconnexion</button>
    </form>
  )
}
