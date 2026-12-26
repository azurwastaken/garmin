import { Layer, Schema } from 'effect'
import { Command, Component, UiRpc, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json, WebRpcs } from '../../api/rpcs.ts'
import { dayWords, unbroken } from '../../format.ts'
import { periodSaid, StatusDay, StatusKindSchema } from '../../morning/status.ts'
import type { StatusPeriod } from '../../morning/status.ts'
import { StatusTag } from '../queries/tags.ts'
import { Api, failureOf } from '../rpc.ts'

// The status period the day reads (ill, injured, away): since when, the athlete's own words under it,
// two lines of them, and its end: « C'est fini » makes today its last day (today stays covered,
// tomorrow plans as usual).

// One line a period: a period ended and another of its kind are two
export const statusKey = (status: Pick<StatusPeriod, 'from' | 'kind'>) =>
  `${status.from}.${status.kind}`

const UNWELL = 'Je ne me sens pas bien'

const StatusLineMessage = UiSchema.TaggedEnum({
  ClickedEnd: { from: StatusDay, kind: StatusKindSchema },
  SucceededEnd: {},
  FailedEnd: { reason: Schema.String },
})

class EndStatus extends UiRpc.CommandService<EndStatus>()('home/EndStatus', {
  group: WebRpcs,
  client: Api,
  tag: 'EndStatus',
  invalidates: () => [StatusTag],
}) {}

// A write holds the line until the morning is read again: no longer than this
const REFETCH_BUDGET = '10 seconds'

// « Je ne me sens pas bien »: a status period, ill from today until it ends, the day read again
export class SetStatus extends UiRpc.CommandService<SetStatus>()('home/SetStatus', {
  group: WebRpcs,
  client: Api,
  tag: 'SetStatus',
  invalidates: () => [StatusTag],
}) {}

const UnwellMessage = UiSchema.TaggedEnum({
  ClickedUnwell: {},
  SucceededUnwell: {},
  FailedUnwell: { reason: Schema.String },
})

// The button that says it: ill from today, no end, in the user's words
const UnwellNoDeps = Html.component({
  name: 'Unwell',
  props: Schema.Struct({ today: Schema.String }),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: UnwellMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: ($, message) =>
    UnwellMessage.match(message, {
      ClickedUnwell: () =>
        $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              SetStatus.make({ from: $.props.today, kind: 'ill', note: UNWELL }).pipe(
                Command.match({
                  onSuccess: () => UnwellMessage.SucceededUnwell(),
                  onFailure: (error) => UnwellMessage.FailedUnwell({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      SucceededUnwell: () => $.evolve({ pending: false }),
      FailedUnwell: ({ reason }) => $.evolve({ pending: false, error: reason }),
    }),
  view: (h, model) =>
    h.div
      .class('unwell')
      .children(
        h.button
          .attr('type', 'button')
          .class('secondary small')
          .disabled(model.pending)
          .on('click', UnwellMessage.ClickedUnwell())
          .children(UNWELL),
        model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
      ),
})

export const Unwell = UnwellNoDeps.pipe(Component.provide(SetStatus.layer))

const StatusLineNoDeps = Html.component({
  name: 'StatusLine',
  props: Schema.Struct({ status: Json<StatusPeriod>(), today: Schema.String }),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: StatusLineMessage,
  // Back never brings a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: ($, message) =>
    StatusLineMessage.match(message, {
      // One end at a time: a double tap never sends two
      ClickedEnd: (key) =>
        $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              EndStatus.make({ from: key.from, kind: key.kind }).pipe(
                Command.match({
                  onSuccess: () => StatusLineMessage.SucceededEnd(),
                  onFailure: (error) => StatusLineMessage.FailedEnd({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      SucceededEnd: () => $.evolve({ pending: false }),
      FailedEnd: ({ reason }) => $.evolve({ pending: false, error: reason }),
    }),
  view: (h, model) => {
    const { status, today } = h.props
    return h.div.class('status-period').children(
      h.div
        .class('status-said')
        .children(
          h.p(
            h.strong(
              unbroken(
                periodSaid({ ...status, to: status.to ?? null }, today, (day) =>
                  dayWords(day, today)
                )
              )
            )
          ),
          h.p.class('status-note').children(status.note)
        ),
      status.to === today
        ? h.p.class('note').children('Dernier jour aujourd’hui.')
        : h.button
            .attr('type', 'button')
            .class('secondary')
            .disabled(model.pending)
            .on('click', StatusLineMessage.ClickedEnd({ from: status.from, kind: status.kind }))
            .children('C’est fini'),
      model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
    )
  },
})

export const StatusLine = StatusLineNoDeps.pipe(Component.provide(Layer.mergeAll(EndStatus.layer)))
