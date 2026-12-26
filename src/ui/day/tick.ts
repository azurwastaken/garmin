import { Layer, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { Moment, Tick } from '../../day/day.ts'
import { TickAction } from '../goals/commands.ts'
import { ChangeThing, REFETCH_BUDGET } from '../memory/commands.ts'
import { failureOf } from '../rpc.ts'

// Done, or not yet: a moment that has a box, a thing to remember or an action of a goal. The day is
// read again once it is written, wherever it is ticked from.

const TickMessage = UiSchema.TaggedEnum({
  ClickedTick: {},
  SucceededTick: {},
  FailedTick: { reason: Schema.String },
})

const TickNoDeps = Html.component({
  name: 'Tick',
  props: Schema.Struct({
    tick: Json<Tick>(),
    title: Schema.String,
    done: Schema.Boolean,
    // The day it is ticked for
    today: Schema.String,
    // A round box at the end of a row, or a button in words
    look: Schema.Literals(['box', 'button']),
  }),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: TickMessage,
  // Back never brings a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: {
    ClickedTick: ($) => {
      // One write at a time: a double tap never sends two
      if ($.model.pending) {
        return $.model
      }
      const { tick, today } = $.props
      const done = !$.props.done
      const settled = Command.match({
        onSuccess: () => TickMessage.SucceededTick(),
        onFailure: (error: { readonly _tag: string; readonly message: string }) =>
          TickMessage.FailedTick({ reason: failureOf(error) }),
      })
      const writing = $.evolve({ pending: true, error: null })
      return tick.of === 'thing'
        ? writing.run(
            ChangeThing.make({ id: tick.id, done }).pipe(
              settled,
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
        : writing.run(
            TickAction.make({ id: tick.goal, action: tick.action, day: today, done }).pipe(
              settled,
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    },
    SucceededTick: ($) => $.evolve({ pending: false }),
    FailedTick: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, model) => {
    const { done, look, title } = h.props
    const button = h.button
      .attr('type', 'button')
      .disabled(model.pending)
      .on('click', TickMessage.ClickedTick())
    return h.span
      .class('tick-hold')
      .children(
        look === 'box'
          ? button
              .class('tick')
              .attrs({ 'aria-pressed': `${done}`, 'aria-label': `Fait : ${title}` })
          : button
              .class(done ? 'secondary' : 'primary')
              .children(done ? 'Pas encore' : 'C’est fait'),
        model.error !== null && h.span.attr('role', 'alert').children(model.error)
      )
  },
})

const TickControl = TickNoDeps.pipe(
  Component.provide(Layer.mergeAll(ChangeThing.layer, TickAction.layer))
)

// The control of a moment that has one
export const MomentTick = <M>(
  h: Html.H<M>,
  moment: Moment,
  options: { readonly today: string; readonly look: 'box' | 'button' }
) =>
  moment.tick !== null &&
  TickControl(h, {
    key: `tick ${options.look} ${moment.id}`,
    props: {
      tick: moment.tick,
      title: moment.title,
      done: moment.state === 'done',
      today: options.today,
      look: options.look,
    },
  })
