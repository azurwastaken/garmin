import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { SettingsTag } from './get-settings.ts'
import { ProfileTag } from './tags.ts'

// « Dis-moi »: whether Claude reads here and the parts on, read again when the settings change
export class GetSayBox extends UiRpc.QueryService<GetSayBox>()('say/GetSayBox', {
  group: WebRpcs,
  client: Api,
  tag: 'SayBox',
  staleTime: '5 minutes',
  tags: [SettingsTag, ProfileTag],
}) {}
