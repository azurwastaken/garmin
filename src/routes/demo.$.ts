import { createFileRoute } from '@tanstack/react-router'
import { Option } from 'effect'

import { runtime } from '#src/server/runtime.ts'
import { DemoMedia, demoFile, demoResponse } from '#src/strength/demo-media.ts'

// An exercise's demonstration for the session player (see strength/demo-media.ts): an angle's
// video or still of Garmin's animation, or a free clip's video, behind the web session like every
// page; only the listed exercises' files
export const Route = createFileRoute('/demo/$')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const asked = demoFile(params._splat ?? '')
        if (asked === null) return demoResponse(Option.none(), null)
        const found = await runtime.runPromise(
          DemoMedia.use((media) =>
            asked.kind === 'clip'
              ? media.clip(asked.id, asked.source)
              : media.file(asked.key, asked.angle, asked.file)
          )
        )
        return demoResponse(found, request.headers.get('range'))
      },
    },
  },
})
