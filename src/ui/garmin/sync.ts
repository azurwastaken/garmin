import { Effect } from 'effect'
import { Command, UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { GarminTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The watch read now, and followed until it is read.

// A sync starts in the background: the call's answer waits a moment, so that the page, read again
// once it ends, finds the run started and follows it
export const STARTS_IN = '800 millis'

export class SyncNow extends UiRpc.CommandService<SyncNow>()('garmin/SyncNow', {
  group: WebRpcs,
  client: Api,
  tag: 'SyncNow',
  invalidates: () => [GarminTag],
}) {
  static readonly layerStarted = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return () => api.SyncNow().pipe(UiRpc.wrap, Effect.andThen(Effect.sleep(STARTS_IN)))
    })
  )
}

// Nothing done, what the sync brings in read again: run every FOLLOWS_EVERY while one runs
export class FollowSync extends Command.Service<FollowSync>()('garmin/FollowSync', {
  invalidates: () => [GarminTag],
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

export const FOLLOWS_EVERY = '3 seconds'
