import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { FoodTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The food diary's writes from /repas: the day is read again after each

export class LogFood extends UiRpc.CommandService<LogFood>()('food/LogFood', {
  group: WebRpcs,
  client: Api,
  tag: 'LogFood',
  invalidates: () => [FoodTag],
}) {}

export class DeleteFood extends UiRpc.CommandService<DeleteFood>()('food/DeleteFood', {
  group: WebRpcs,
  client: Api,
  tag: 'DeleteFood',
  invalidates: () => [FoodTag],
}) {}

// A write holds its component until the day is read again; no longer than this
export const REFETCH_BUDGET = '10 seconds'

// What a refused call says, for the page
export const failureOf = (error: { readonly _tag: string; readonly message: string }) =>
  error._tag === 'Refused' ? error.message : 'Le serveur ne répond pas.'
