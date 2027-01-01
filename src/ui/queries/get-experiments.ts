import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { SettingsTag } from './get-settings.ts'
import { ExperimentsTag, FoodTag, GarminTag, GoalsTag, MealsTag, StatusTag } from './tags.ts'

// The trials as the days say them now: whatever adds to a night, a weigh-in or a day of a goal changes
// them, and so does a period ill. Read again every five minutes while shown, past midnight too
export class GetExperiments extends UiRpc.QueryService<GetExperiments>()(
  'experiments/GetExperiments',
  {
    group: WebRpcs,
    client: Api,
    tag: 'Experiments',
    staleTime: '1 minute',
    refetchInterval: '5 minutes',
    tags: [ExperimentsTag, GarminTag, GoalsTag, FoodTag, MealsTag, StatusTag, SettingsTag],
  }
) {}
