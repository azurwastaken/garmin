import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { BloodTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The blood tests' writes from /bilans: the test is read again after each

export class SaveBlood extends UiRpc.CommandService<SaveBlood>()('blood/SaveBlood', {
  group: WebRpcs,
  client: Api,
  tag: 'SaveBlood',
  invalidates: () => [BloodTag],
}) {}

export class ExplainBlood extends UiRpc.CommandService<ExplainBlood>()('blood/ExplainBlood', {
  group: WebRpcs,
  client: Api,
  tag: 'ExplainBlood',
  invalidates: () => [BloodTag],
}) {}

export class DeleteBlood extends UiRpc.CommandService<DeleteBlood>()('blood/DeleteBlood', {
  group: WebRpcs,
  client: Api,
  tag: 'DeleteBlood',
  invalidates: () => [BloodTag],
}) {}

// A write holds its component until the test is read again; no longer than this
export const REFETCH_BUDGET = '10 seconds'
