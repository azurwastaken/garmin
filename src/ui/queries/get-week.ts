import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import {
  FoodTag,
  GarminTag,
  GoalsTag,
  JournalTag,
  RacesTag,
  StatusTag,
  StrengthTag,
} from './tags.ts'

// The /semaine page: the week as the coach reads it. It reads the calendar and the activities, the
// illnesses, the pains, the goals, the food diary, the strength programme and the races
export class GetWeek extends UiRpc.QueryService<GetWeek>()('coach/GetWeek', {
  group: WebRpcs,
  client: Api,
  tag: 'Week',
  staleTime: '1 minute',
  tags: [GarminTag, StatusTag, JournalTag, GoalsTag, FoodTag, StrengthTag, RacesTag],
}) {}
