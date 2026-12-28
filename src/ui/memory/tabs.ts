import { Array as Arr } from 'effect'
import { Html } from 'effect/ui/html'

import { AppRoute } from '../routes.ts'

// The two tabs of « Mémoire », each a page of its own: the dated reminders, and what the app knows of its
// owner for good

const TABS = [
  { route: 'Memory', href: AppRoute.Memory.href(), label: 'Rappels' },
  { route: 'Profile', href: AppRoute.Profile.href(), label: 'À mon sujet' },
] as const

export const Tab = Html.ref('Tab', 'a')

export const MemoryTabs = <M>(h: Html.H<M>, shown: (typeof TABS)[number]['route']) =>
  h.nav
    .key('tabs')
    .class('game-tabs')
    .attr('aria-label', 'Mémoire')
    .children(
      Arr.map(TABS, ({ route, href, label }) =>
        h.a
          .key(route)
          .ref(Tab.at(route))
          .attrs({ href, 'aria-current': route === shown ? 'page' : undefined })
          .children(label)
      )
    )
