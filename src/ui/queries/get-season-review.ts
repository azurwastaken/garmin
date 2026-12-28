import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { SettingsTag } from './get-settings.ts'
import {
  FoodTag,
  GarminTag,
  GoalsTag,
  MealsTag,
  RacesTag,
  SeasonsTag,
  StatusTag,
  StrengthTag,
} from './tags.ts'

// A season that is over, in figures: worked out again from the days, so a session synced late, a day put
// right, a lift of the logbook or a period ill or away all change it
export class GetSeasonReview extends UiRpc.QueryService<GetSeasonReview>()('game/GetSeasonReview', {
  group: WebRpcs,
  client: Api,
  tag: 'SeasonReview',
  staleTime: '1 minute',
  tags: [
    SeasonsTag,
    GoalsTag,
    GarminTag,
    FoodTag,
    MealsTag,
    RacesTag,
    StatusTag,
    StrengthTag,
    SettingsTag,
  ],
}) {}
