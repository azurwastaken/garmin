import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { MemoryTag, ProfileTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The memory's writes from the pages: each one has the things read again

export class Remember extends UiRpc.CommandService<Remember>()('memory/Remember', {
  group: WebRpcs,
  client: Api,
  tag: 'Remember',
  invalidates: () => [MemoryTag],
}) {}

export class ChangeThing extends UiRpc.CommandService<ChangeThing>()('memory/ChangeThing', {
  group: WebRpcs,
  client: Api,
  tag: 'ChangeThing',
  invalidates: () => [MemoryTag],
}) {}

export class ForgetThings extends UiRpc.CommandService<ForgetThings>()('memory/ForgetThings', {
  group: WebRpcs,
  client: Api,
  tag: 'ForgetThings',
  invalidates: () => [MemoryTag],
}) {}

// What is known of the owner, on the tab beside: also what a question says it carries

export class KeepFact extends UiRpc.CommandService<KeepFact>()('memory/KeepFact', {
  group: WebRpcs,
  client: Api,
  tag: 'KeepFact',
  invalidates: () => [ProfileTag],
}) {}

export class SaveFact extends UiRpc.CommandService<SaveFact>()('memory/SaveFact', {
  group: WebRpcs,
  client: Api,
  tag: 'SaveFact',
  invalidates: () => [ProfileTag],
}) {}

export class DeleteFact extends UiRpc.CommandService<DeleteFact>()('memory/DeleteFact', {
  group: WebRpcs,
  client: Api,
  tag: 'DeleteFact',
  invalidates: () => [ProfileTag],
}) {}
