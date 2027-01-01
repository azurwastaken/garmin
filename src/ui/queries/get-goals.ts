import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { SettingsTag } from './get-settings.ts'
import {
  FoodTag,
  GarminTag,
  GoalsTag,
  MealsTag,
  ProfileTag,
  SeasonsTag,
  StatusTag,
} from './tags.ts'

// The life goals as of today: what the watch, the meals and the foods bring, the status periods (a
// day ill is not judged), the season under way that puts some in front and the parts on (the metrics
// a method may use) change them too. Read again every five minutes while shown: past midnight, a tick goes to the new day, not the one before
export class GetGoals extends UiRpc.QueryService<GetGoals>()('goals/GetGoals', {
  group: WebRpcs,
  client: Api,
  tag: 'Goals',
  staleTime: '1 minute',
  refetchInterval: '5 minutes',
  tags: [GoalsTag, GarminTag, FoodTag, MealsTag, StatusTag, SeasonsTag, SettingsTag, ProfileTag],
}) {}
