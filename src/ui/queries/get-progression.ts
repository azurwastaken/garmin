import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { SettingsTag } from './get-settings.ts'
import { FoodTag, GarminTag, GoalsTag, MealsTag, StatusTag, StrengthTag } from './tags.ts'

// The levels, the records and the feats, as the days say them now: whatever adds to a day of a goal,
// of the watch, of the strength logbook or of the meals changes them, and so does a period ill or away
export class GetProgression extends UiRpc.QueryService<GetProgression>()('game/GetProgression', {
  group: WebRpcs,
  client: Api,
  tag: 'Progression',
  staleTime: '1 minute',
  tags: [GoalsTag, GarminTag, FoodTag, MealsTag, StatusTag, StrengthTag, SettingsTag],
}) {}
