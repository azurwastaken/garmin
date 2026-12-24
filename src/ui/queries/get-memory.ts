import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { MemoryTag } from './tags.ts'

// The things to remember and the server's clock, which makes the lists: read again after each
// write, when the page comes back in front, and every minute while it is shown, so that what
// turns late, and the day at midnight, show by themselves
export class GetMemory extends UiRpc.QueryService<GetMemory>()('memory/GetMemory', {
  group: WebRpcs,
  client: Api,
  tag: 'Memory',
  staleTime: '1 minute',
  refetchInterval: '1 minute',
  tags: [MemoryTag],
}) {}
