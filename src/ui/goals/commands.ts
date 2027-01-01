import { Array as Arr, Effect, Schema } from 'effect'
import { Command, UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { GoalsTag, JournalTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'
import { Device } from '../strength/device.ts'

import { sessionKey } from './guided.ts'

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

// A guided session's minutes, then its sentence, in the journal. The browser keeps the total before it is
// sent, and nothing once both are written, the page left meanwhile or not
export class NoteSession extends Command.Service<NoteSession>()('goals/NoteSession', {
  args: {
    goal: InstantSchema,
    action: InstantSchema,
    day: Schema.String,
    amount: Schema.Finite,
    sentence: Schema.NullOr(Schema.String),
    // What the browser may keep of it, as far as its page knows, then with the total sent
    kept: Schema.Array(Schema.NullOr(Schema.String)),
    sent: Schema.NullOr(Schema.String),
  },
  // elsewhere: noted, left or begun over in another window since, nothing is sent
  success: Schema.Literals(['noted', 'elsewhere']),
  error: UiRpc.schemas({ group: WebRpcs, tag: 'TickAction' }).error,
  invalidates: () => [GoalsTag, JournalTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      const device = yield* Device
      return ({ goal, action, day, amount, sentence, kept, sent }) =>
        Effect.gen(function* () {
          const key = sessionKey(action)
          if (!Arr.contains(kept, yield* device.read(key))) {
            return 'elsewhere' as const
          }
          yield* device.write(key, sent)
          yield* api.TickAction({ id: goal, action, day, done: true, amount })
          if (sentence !== null) {
            yield* api.LogNote({ day, text: sentence })
          }
          // Another one may have begun meanwhile
          const left = yield* device.read(key)
          yield* device.write(key, left === sent ? null : left)
          return 'noted' as const
        }).pipe(UiRpc.wrap, Effect.uninterruptible)
    })
  )
}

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
