import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import {
  CaffeineTag,
  CoachTag,
  FoodTag,
  GarminTag,
  GoalsTag,
  JournalTag,
  MealsTag,
  MemoryTag,
  StatusTag,
  StrengthTag,
  WeatherTag,
} from './tags.ts'

// The new home page: the whole day in one call, read again after every write that changes it (a
// coffee, a food, a meal, a thing ticked, an action ticked, a status, a note, a sync, a message of
// the coach closed), and every five minutes while shown: the evening comes, then the new day
export class GetDay extends UiRpc.QueryService<GetDay>()('day/GetDay', {
  group: WebRpcs,
  client: Api,
  tag: 'Day',
  staleTime: '1 minute',
  refetchInterval: '5 minutes',
  tags: [
    GarminTag,
    CaffeineTag,
    FoodTag,
    MealsTag,
    MemoryTag,
    GoalsTag,
    StatusTag,
    JournalTag,
    StrengthTag,
    WeatherTag,
    CoachTag,
  ],
}) {}
