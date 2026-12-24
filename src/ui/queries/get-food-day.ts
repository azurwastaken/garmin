import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { FoodTag, GarminTag } from './tags.ts'

// The /repas page: a day's foods against its target, the week, the recents
export class GetFoodDay extends UiRpc.QueryService<GetFoodDay>()('food/GetFoodDay', {
  group: WebRpcs,
  client: Api,
  tag: 'FoodDay',
  staleTime: '1 minute',
  tags: [FoodTag, GarminTag],
}) {}
