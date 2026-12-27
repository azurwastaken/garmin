import { Layer, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { Moment, Tick } from '../../day/day.ts'
import { TickAction } from '../goals/commands.ts'
import { Icon } from '../kit/icons.ts'
import { ChangeThing } from '../memory/commands.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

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
    // A round box at the end of a row, a square one before an action, or a button in words
    look: Schema.Literals(['box', 'square', 'button']),
  }),
  // What is being written, shown at once: true for done, false for not yet, null when nothing is
  model: Schema.Struct({
    writing: Schema.NullOr(Schema.Boolean),
    error: Schema.NullOr(Schema.String),
  }),
  message: TickMessage,
  // Back never brings a write in flight with it
  restore: (model) => UiStruct.evolve(model, { writing: null }),
}).make({
  init: () => ({ writing: null, error: null }),
  update: {
    ClickedTick: ($) => {
      // One write at a time: a double tap never sends two
      if ($.model.writing !== null) {
        return $.model
      }
      const { tick, today } = $.props
      const done = !$.props.done
      const settled = Command.match({
        onSuccess: () => TickMessage.SucceededTick(),
        onFailure: (error: { readonly _tag: string; readonly message: string }) =>
          TickMessage.FailedTick({ reason: failureOf(error) }),
      })
      const next = $.evolve({ writing: done, error: null })
      return tick.of === 'thing'
        ? next.run(
            ChangeThing.make({ id: tick.id, done }).pipe(
              settled,
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
        : next.run(
            TickAction.make({ id: tick.goal, action: tick.action, day: today, done }).pipe(
              settled,
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    },
    SucceededTick: ($) => $.evolve({ writing: null }),
    FailedTick: ($, { reason }) => $.evolve({ writing: null, error: reason }),
  },
  view: (h, model) => {
    const { look, title } = h.props
    const writing = model.writing !== null
    const done = model.writing ?? h.props.done
    const button = h.button.attr('type', 'button').on('click', TickMessage.ClickedTick())
    const drawn = {
      box: () =>
        button
          .class('tick')
          .disabled(writing)
          .attrs({ 'aria-pressed': `${done}`, 'aria-label': `Fait : ${title}` }),
      // It keeps the focus while it is written
      square: () =>
        button
          .class('dose-tick')
          .attrs({
            role: 'checkbox',
            'aria-checked': `${done}`,
            'aria-label': `Fait aujourd’hui : ${title}`,
            'aria-disabled': writing ? 'true' : undefined,
          })
          .children(done && Icon(h, 'check', 15)),
      button: () =>
        button
          .class(done ? 'secondary' : 'primary')
          .disabled(writing)
          .children(done ? 'Pas encore' : 'C’est fait'),
    }
    return h.span
      .class('tick-hold')
      .children(
        drawn[look](),
        model.error !== null && h.span.attr('role', 'alert').children(model.error)
      )
  },
})

export const TickControl = TickNoDeps.pipe(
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
