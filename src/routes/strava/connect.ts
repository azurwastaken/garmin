import { createFileRoute } from '@tanstack/react-router'
import { Effect, Option } from 'effect'

import { publicOrigin } from '#src/auth.ts'
import { runtime } from '#src/server/runtime.ts'
import { StravaSession } from '#src/strava/session.ts'

// Strava's consent page, behind the web session: it comes back to /strava/callback, whose host is
// the « Authorization Callback Domain » to register in the Strava API application
export const Route = createFileRoute('/strava/connect')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const location = await runtime.runPromise(
          StravaSession.use((session) =>
            Option.match(session.app, {
              onNone: () => Effect.succeed('/garmin?strava=off'),
              onSome: (app) => app.authorize(`${publicOrigin(request)}/strava/callback`),
            })
          )
        )
        return new Response(null, { status: 302, headers: { location } })
      },
    },
  },
})
