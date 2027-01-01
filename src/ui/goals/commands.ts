import { Effect } from 'effect'
import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { GoalsTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'
import { Device } from '../strength/device.ts'

import { timerKey } from './timer.ts'

// The goals' writes from the pages: each one has the goals read again. The plans and the variants asked
// of Claude change nothing.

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

// What the timer measured: its start goes once the server has the minutes, the page left meanwhile or not
export class NoteTimed extends UiRpc.CommandService<NoteTimed>()('goals/NoteTimed', {
  group: WebRpcs,
  client: Api,
  tag: 'TickAction',
  invalidates: () => [GoalsTag],
}) {
  static readonly layerForgetting = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      const device = yield* Device
      return (tick) =>
        api.TickAction(tick).pipe(
          UiRpc.wrap,
          Effect.tap(() => device.write(timerKey(tick.action), null)),
          Effect.uninterruptible
        )
    })
  )
}

export class NoteValue extends UiRpc.CommandService<NoteValue>()('goals/NoteValue', {
  group: WebRpcs,
  client: Api,
  tag: 'NoteValue',
  invalidates: () => [GoalsTag],
}) {}

export class SetMilestone extends UiRpc.CommandService<SetMilestone>()('goals/SetMilestone', {
  group: WebRpcs,
  client: Api,
  tag: 'SetMilestone',
  invalidates: () => [GoalsTag],
}) {}

export class StartChallenge extends UiRpc.CommandService<StartChallenge>()('goals/StartChallenge', {
  group: WebRpcs,
  client: Api,
  tag: 'StartChallenge',
  invalidates: () => [GoalsTag],
}) {}

export class ProposePlans extends UiRpc.CommandService<ProposePlans>()('goals/ProposePlans', {
  group: WebRpcs,
  client: Api,
  tag: 'ProposePlans',
  invalidates: () => [],
}) {}

export class ProposeVariants extends UiRpc.CommandService<ProposeVariants>()(
  'goals/ProposeVariants',
  {
    group: WebRpcs,
    client: Api,
    tag: 'ProposeVariants',
    invalidates: () => [],
    // Asked again, the answer before is no longer waited for: it may be of an action that left
    mode: 'switch',
  }
) {}

// A goal's own screen: how it is arranged, what is noted in it, and what is asked of Claude for it, which
// changes nothing

// Written to its end, the page left meanwhile or not: what one arranged or wrote is not cut half way
const lasting =
  <Asked, A, E, R>(call: (asked: Asked) => Effect.Effect<A, E, R>) =>
  (asked: Asked) =>
    call(asked).pipe(UiRpc.wrap, Effect.uninterruptible)

export class ArrangeScreen extends UiRpc.CommandService<ArrangeScreen>()('goals/ArrangeScreen', {
  group: WebRpcs,
  client: Api,
  tag: 'ArrangeScreen',
  invalidates: () => [GoalsTag],
}) {
  static readonly layerLasting = this.toLayer(Effect.map(Api, (api) => lasting(api.ArrangeScreen)))
}

export class TickLine extends UiRpc.CommandService<TickLine>()('goals/TickLine', {
  group: WebRpcs,
  client: Api,
  tag: 'TickLine',
  invalidates: () => [GoalsTag],
}) {}

export class AnswerQuestion extends UiRpc.CommandService<AnswerQuestion>()('goals/AnswerQuestion', {
  group: WebRpcs,
  client: Api,
  tag: 'AnswerQuestion',
  invalidates: () => [GoalsTag],
}) {
  static readonly layerLasting = this.toLayer(Effect.map(Api, (api) => lasting(api.AnswerQuestion)))
}

export class ProposeScreen extends UiRpc.CommandService<ProposeScreen>()('goals/ProposeScreen', {
  group: WebRpcs,
  client: Api,
  tag: 'ProposeScreen',
  invalidates: () => [],
  mode: 'switch',
}) {}
