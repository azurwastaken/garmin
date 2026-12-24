import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { GoalsTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The goals' writes from the pages: each one has the goals read again. The plans asked of Claude
// change nothing.

export class CreateGoal extends UiRpc.CommandService<CreateGoal>()('goals/CreateGoal', {
  group: WebRpcs,
  client: Api,
  tag: 'CreateGoal',
  invalidates: () => [GoalsTag],
}) {}

export class EditGoal extends UiRpc.CommandService<EditGoal>()('goals/EditGoal', {
  group: WebRpcs,
  client: Api,
  tag: 'EditGoal',
  invalidates: () => [GoalsTag],
}) {}

export class SetGoalState extends UiRpc.CommandService<SetGoalState>()('goals/SetGoalState', {
  group: WebRpcs,
  client: Api,
  tag: 'SetGoalState',
  invalidates: () => [GoalsTag],
}) {}

export class StartMethod extends UiRpc.CommandService<StartMethod>()('goals/StartMethod', {
  group: WebRpcs,
  client: Api,
  tag: 'StartMethod',
  invalidates: () => [GoalsTag],
}) {}

export class AdaptAction extends UiRpc.CommandService<AdaptAction>()('goals/AdaptAction', {
  group: WebRpcs,
  client: Api,
  tag: 'AdaptAction',
  invalidates: () => [GoalsTag],
}) {}

export class TickAction extends UiRpc.CommandService<TickAction>()('goals/TickAction', {
  group: WebRpcs,
  client: Api,
  tag: 'TickAction',
  invalidates: () => [GoalsTag],
}) {}

export class NoteValue extends UiRpc.CommandService<NoteValue>()('goals/NoteValue', {
  group: WebRpcs,
  client: Api,
  tag: 'NoteValue',
  invalidates: () => [GoalsTag],
}) {}

export class ProposePlans extends UiRpc.CommandService<ProposePlans>()('goals/ProposePlans', {
  group: WebRpcs,
  client: Api,
  tag: 'ProposePlans',
  invalidates: () => [],
}) {}

// A write holds its form until the goals are read again; no longer than this
export const REFETCH_BUDGET = '10 seconds'
