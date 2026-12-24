import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { MemoryTag } from '../queries/tags.ts'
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

// A write holds its control until the things are read again; no longer than this
export const REFETCH_BUDGET = '10 seconds'
