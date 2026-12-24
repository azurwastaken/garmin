import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { BloodTag, GarminTag, StatusTag, StrengthTag } from './tags.ts'

// The /bilans page: a test and its rows. Its notes read the sessions, the logbook and the illnesses
export class GetBlood extends UiRpc.QueryService<GetBlood>()('blood/GetBlood', {
  group: WebRpcs,
  client: Api,
  tag: 'Blood',
  staleTime: '1 minute',
  tags: [BloodTag, GarminTag, StatusTag, StrengthTag],
}) {}
