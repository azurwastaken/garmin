import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { ExperimentsTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The trials' writes from their page, and the three asked of Claude, which change nothing

export class SaveExperiment extends UiRpc.CommandService<SaveExperiment>()(
  'experiments/SaveExperiment',
  { group: WebRpcs, client: Api, tag: 'SaveExperiment', invalidates: () => [ExperimentsTag] }
) {}

export class DecideExperiment extends UiRpc.CommandService<DecideExperiment>()(
  'experiments/DecideExperiment',
  { group: WebRpcs, client: Api, tag: 'DecideExperiment', invalidates: () => [ExperimentsTag] }
) {}

export class ProposeExperiments extends UiRpc.CommandService<ProposeExperiments>()(
  'experiments/ProposeExperiments',
  { group: WebRpcs, client: Api, tag: 'ProposeExperiments', invalidates: () => [] }
) {}
