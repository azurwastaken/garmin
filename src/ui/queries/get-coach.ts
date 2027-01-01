import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { CoachTag } from './tags.ts'

// What the owner chose of the coach, and whether its last message got through: the settings' group
export class GetCoach extends UiRpc.QueryService<GetCoach>()('coach/GetCoach', {
  group: WebRpcs,
  client: Api,
  tag: 'Coach',
  staleTime: '1 minute',
  tags: [CoachTag],
}) {}
