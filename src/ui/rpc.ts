import { Context, Layer, Schema } from 'effect'
import { RpcClient, RpcSerialization } from 'effect/rpc'
import type { RpcClientError } from 'effect/rpc'

import { Refused, WebRpcs } from '../api/rpcs.ts'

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

// How long a write's success waits for the queries it changed to be read again
export const REFETCH_BUDGET = '10 seconds'

export const NO_ANSWER = 'Le serveur ne répond pas.'

// What a failed call says on a page: the server's own words when it refused, else a fixed line (a
// cut network's message is English)
export const failureOf = (error: { readonly _tag: string; readonly message: string }) =>
  error._tag === 'Refused' ? error.message : NO_ANSWER

// Why the server refused, null when nobody knows what it did: no answer came, or a 500, which is none
const isRefused = Schema.is(Refused)
export const reasonOf = (error: unknown) =>
  isRefused(error) && error.status !== 500 ? error.message : null
