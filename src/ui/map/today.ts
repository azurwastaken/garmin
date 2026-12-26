import { Effect, Schema } from 'effect'
import { Query } from 'effect/ui'

import { parisToday } from '../../days.ts'

// Today in Paris, for a race's countdown: the server's day while it renders the page, the
// browser's once it has it. Read again within the hour, so a page left open overnight moves on.
export class GetToday extends Query.Service<GetToday>()('races/GetToday', {
  success: Schema.String,
  staleTime: '1 hour',
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => parisToday))
}
