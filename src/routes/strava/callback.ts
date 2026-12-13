import { createFileRoute } from '@tanstack/react-router'

import { seeOther } from '#src/auth.ts'
import { runtime } from '#src/server/runtime.ts'
import { connectFromCallback } from '#src/strava/sync.ts'

// Where Strava sends the user back, behind the web session (the browser's cookie comes with the
// redirect): its code traded at once, then back to /garmin, which says how it went
export const Route = createFileRoute('/strava/callback')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const query = new URL(request.url).searchParams
        const result = await runtime.runPromise(
          connectFromCallback({
            code: query.get('code'),
            state: query.get('state'),
            scope: query.get('scope'),
            error: query.get('error'),
          })
        )
        return seeOther(`/garmin?strava=${result}`)
      },
    },
  },
})
