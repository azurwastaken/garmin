import { Array as Arr, Layer, Schema } from 'effect'
import { Command, Component, UiRpc, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json, WebRpcs } from '../../api/rpcs.ts'
import { InstantSchema, isInstant } from '../../caffeine/intake.ts'
import type { PainAsk } from '../../day/pain-ask.ts'
import { Api, failureOf } from '../rpc.ts'

// After a session run with a pain, the coach's question under its words (day/pain-ask.ts): eleven
// figures, one tap writes the note, then « C'est noté. » and the way back. Nothing is saved before
// the tap. The day is not read again: the card stays to say it is noted.

export class LogAnswer extends UiRpc.CommandService<LogAnswer>()('day/LogAnswer', {
  group: WebRpcs,
  client: Api,
  tag: 'LogNote',
  invalidates: () => [],
}) {}

export class UndoAnswer extends UiRpc.CommandService<UndoAnswer>()('day/UndoAnswer', {
  group: WebRpcs,
  client: Api,
  tag: 'DeleteNote',
  invalidates: () => [],
}) {}

const AskMessage = UiSchema.TaggedEnum({
  ClickedPain: { pain: Schema.Int },
  Wrote: { time: InstantSchema },
  ClickedUndo: {},
  Undid: {},
  Failed: { reason: Schema.String },
})

const STEPS = Arr.range(0, 10)

const PainAskNoDeps = Html.component({
  name: 'PainAsk',
  props: Schema.Struct({ ask: Json<PainAsk>() }),
  // written: the note's time once saved; writing: a write or its undoing in flight
  model: Schema.Struct({
    written: Schema.NullOr(InstantSchema),
    writing: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: AskMessage,
  restore: (model) => UiStruct.evolve(model, { writing: false }),
}).make({
  init: () => ({ written: null, writing: false, error: null }),
  update: {
    ClickedPain: ($, { pain }) => {
      // One write at a time: a double tap never writes two notes
      if ($.model.writing || $.model.written !== null) {
        return $.model
      }
      const { ask } = $.props
      return $.evolve({ writing: true, error: null }).run(
        LogAnswer.make({ text: `${pain}/10 ${ask.after}`, body: { ...ask.body, pain } }).pipe(
          Command.match({
            // The journal's notes are named by their instant, as toISOString writes it
            onSuccess: (note) =>
              isInstant(note.time)
                ? AskMessage.Wrote({ time: note.time })
                : AskMessage.Failed({ reason: 'C’est noté, sans retour possible d’ici.' }),
            onFailure: (error) => AskMessage.Failed({ reason: failureOf(error) }),
          })
        )
      )
    },
    Wrote: ($, { time }) => $.evolve({ writing: false, written: time }),
    ClickedUndo: ($) => {
      const { written } = $.model
      if ($.model.writing || written === null) {
        return $.model
      }
      return $.evolve({ writing: true, error: null }).run(
        UndoAnswer.make({ time: written }).pipe(
          Command.match({
            onSuccess: () => AskMessage.Undid(),
            onFailure: (error) => AskMessage.Failed({ reason: failureOf(error) }),
          })
        )
      )
    },
    Undid: ($) => $.evolve({ writing: false, written: null }),
    Failed: ($, { reason }) => $.evolve({ writing: false, error: reason }),
  },
  view: (h, model) => {
    const { ask } = h.props
    return h.section
      .class('card pain-ask')
      .attr('aria-label', ask.question)
      .children(
        model.written === null
          ? [
              h.p.class('pain-ask-words').children(ask.question),
              h.div.class('pain-ask-steps').children(
                Arr.map(STEPS, (step) =>
                  h.button
                    .key(String(step))
                    .attrs({ type: 'button', 'aria-label': `${step} sur 10` })
                    .disabled(model.writing)
                    .on('click', AskMessage.ClickedPain({ pain: step }))
                    .children(String(step))
                )
              ),
            ]
          : h.p
              .class('pain-ask-words')
              .attr('role', 'status')
              .children(
                'C’est noté. ',
                h.button
                  .class('link')
                  .attr('type', 'button')
                  .disabled(model.writing)
                  .on('click', AskMessage.ClickedUndo())
                  .children('Annuler')
              ),
        model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
      )
  },
})

export const PainAskCard = PainAskNoDeps.pipe(
  Component.provide(Layer.mergeAll(LogAnswer.layer, UndoAnswer.layer))
)
