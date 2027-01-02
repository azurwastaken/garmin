import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { StrengthTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// A session into the logbook: the Renfo page and the next loads read again
export class SaveSession extends UiRpc.CommandService<SaveSession>()('strength/SaveSession', {
  group: WebRpcs,
  client: Api,
  tag: 'StrengthSave',
  invalidates: () => [StrengthTag],
}) {}
