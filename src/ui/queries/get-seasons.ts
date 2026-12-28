import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { SettingsTag } from './get-settings.ts'
import { FoodTag, GarminTag, GoalsTag, MealsTag, RacesTag, SeasonsTag } from './tags.ts'

// The seasons, the one at the head with its tests as they stand, and what a season may take: the goals and
// their days, the races, the runs done and planned
export class GetSeasons extends UiRpc.QueryService<GetSeasons>()('game/GetSeasons', {
  group: WebRpcs,
  client: Api,
  tag: 'Seasons',
  staleTime: '1 minute',
  tags: [SeasonsTag, GoalsTag, GarminTag, FoodTag, MealsTag, RacesTag, SettingsTag],
}) {}
