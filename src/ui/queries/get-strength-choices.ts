import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { GarminTag, StrengthTag } from './tags.ts'

// Every exercise a free session can note. The list changes with the app, the last time of each
// with a session saved or synced: once a visit, else
export class GetStrengthChoices extends UiRpc.QueryService<GetStrengthChoices>()(
  'strength/GetStrengthChoices',
  {
    group: WebRpcs,
    client: Api,
    tag: 'StrengthChoices',
    staleTime: 'Infinity',
    tags: [StrengthTag, GarminTag],
  }
) {}
