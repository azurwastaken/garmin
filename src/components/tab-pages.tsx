import { Link } from '@tanstack/react-router'

import type { RECOVERY, TRAINING } from './nav.ts'

// The switch between a tab's pages (Séances · Sorties, Sommeil · Corps), over each one's title
export function TabPages({ tab }: { readonly tab: typeof TRAINING | typeof RECOVERY }) {
  return (
    <nav className="tab-pages" aria-label={tab.label}>
      {tab.pages.map((page) => (
        <Link
          key={page.to}
          to={page.to}
          activeOptions={{ includeSearch: false }}
          activeProps={{ className: 'on' }}
        >
          {page.label}
        </Link>
      ))}
    </nav>
  )
}
