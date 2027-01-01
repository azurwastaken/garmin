import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { StrengthTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The sessions asked a week: the weeks placed again
export class SaveWeekly extends UiRpc.CommandService<SaveWeekly>()('strength/SaveWeekly', {
  group: WebRpcs,
  client: Api,
  tag: 'StrengthWeekly',
  invalidates: () => [StrengthTag],
}) {}
