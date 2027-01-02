import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { GarminTag, StrengthTag } from './tags.ts'

// An activity's exercises, each with its sets in words, and who noted them: the watch, the app, Hevy
export class GetStrengthLifts extends UiRpc.QueryService<GetStrengthLifts>()(
  'strength/GetStrengthLifts',
  {
    group: WebRpcs,
    client: Api,
    tag: 'StrengthLifts',
    staleTime: '1 minute',
    tags: [StrengthTag, GarminTag],
  }
) {}
