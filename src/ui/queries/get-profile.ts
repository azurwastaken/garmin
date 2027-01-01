import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { SettingsTag } from './get-settings.ts'
import { ProfileTag } from './tags.ts'

// What the app knows of its owner, and what Claude proposes: read again after each write, and when the page
// comes back in front, where one more proposal goes behind the one being read
export class GetProfile extends UiRpc.QueryService<GetProfile>()('memory/GetProfile', {
  group: WebRpcs,
  client: Api,
  tag: 'Profile',
  staleTime: '1 minute',
  tags: [ProfileTag, SettingsTag],
}) {}
