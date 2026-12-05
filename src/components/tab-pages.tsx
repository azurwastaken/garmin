import { Link } from '@tanstack/react-router'

import type { Group } from './nav.ts'

// The switch between a tab's pages (Séances · Sorties · Renfo, Sommeil · Corps, Poids & repas ·
// Café, Objectifs · Projections · Analyses), over each one's title
export function TabPages({ tab }: { readonly tab: Group }) {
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
