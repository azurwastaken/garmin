import { Context, Layer } from 'effect'
import { RpcClient, RpcSerialization } from 'effect/rpc'
import type { RpcClientError } from 'effect/rpc'

import { WebRpcs } from '../api/rpcs.ts'

// The pages' client of the server's calls (see api/rpcs.ts). The queries and the commands are
// defined from it with UiRpc; the browser calls /rpc, the server answers its own renders in
// process (see server/pages.ts).
export class Api extends Context.Service<
  Api,
  RpcClient.FromGroup<typeof WebRpcs, RpcClientError.RpcClientError>
>()('health/ui/Api') {
  static readonly layerHttp = Layer.effect(Api, RpcClient.make(WebRpcs)).pipe(
    Layer.provide(RpcClient.layerProtocolHttp({ url: '/rpc' })),
    Layer.provide(RpcSerialization.layerNdjson)
  )
}

// How long a write's success waits for the queries it changed to be read again, here or for the page one goes
// to next (GoTo of leave.ts)
export const REFETCH_BUDGET = '10 seconds'

// What a failed call says on a page: the server's own words when it refused, else a fixed line (a
// cut network's message is English)
export const failureOf = (error: { readonly _tag: string; readonly message: string }) =>
  error._tag === 'Refused' ? error.message : 'Le serveur ne répond pas.'
