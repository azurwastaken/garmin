import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { NutritionTag } from './tags.ts'

// The body's measurements: every sheet, and each part against the last time it was taken
export class GetMeasurements extends UiRpc.QueryService<GetMeasurements>()(
  'nutrition/GetMeasurements',
  {
    group: WebRpcs,
    client: Api,
    tag: 'Measurements',
    staleTime: '1 minute',
    tags: [NutritionTag],
  }
) {}
