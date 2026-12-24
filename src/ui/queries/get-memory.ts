import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { MemoryTag } from './tags.ts'

// The things to remember and the server's clock, which makes the lists: read again within the
// minute, so what turns late shows as such
export class GetMemory extends UiRpc.QueryService<GetMemory>()('memory/GetMemory', {
  group: WebRpcs,
  client: Api,
  tag: 'Memory',
  staleTime: '1 minute',
  tags: [MemoryTag],
}) {}
