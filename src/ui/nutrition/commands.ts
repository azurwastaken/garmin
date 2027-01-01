import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { NutritionTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// What the pages under /nutrition write: the plan and the measurements are read again after each

// The two bounds of the gain under way
export class SetGain extends UiRpc.CommandService<SetGain>()('nutrition/SetGain', {
  group: WebRpcs,
  client: Api,
  tag: 'SetGain',
  invalidates: () => [NutritionTag],
}) {}

// What changes of a day's sheet
export class SaveMeasurements extends UiRpc.CommandService<SaveMeasurements>()(
  'nutrition/SaveMeasurements',
  {
    group: WebRpcs,
    client: Api,
    tag: 'SaveMeasurements',
    invalidates: () => [NutritionTag],
  }
) {}

// A day's sheet, as it was shown
export class EraseMeasurements extends UiRpc.CommandService<EraseMeasurements>()(
  'nutrition/EraseMeasurements',
  {
    group: WebRpcs,
    client: Api,
    tag: 'EraseMeasurements',
    invalidates: () => [NutritionTag],
  }
) {}
