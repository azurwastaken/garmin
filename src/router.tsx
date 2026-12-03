import { createRouter } from '@tanstack/react-router'

import { ErrorPage, NotFoundPage, PendingBar } from './components/states.tsx'
import { routeTree } from './tree.gen.ts'

// The pages and the server routes (see routes/). A page that fails, an unknown address and a slow
// load each get their own state inside the shell; the bar shows only past 150 ms, so a quick tap
// never flashes it
export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultErrorComponent: ErrorPage,
    defaultNotFoundComponent: NotFoundPage,
    defaultPendingComponent: PendingBar,
    defaultPendingMs: 150,
    defaultPendingMinMs: 200,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
