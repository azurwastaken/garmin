import { Array as Arr, Layer, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { parisWall } from '../../days.ts'
import { BOX_LENGTH, ThingJson } from '../../memory/thing.ts'
import { failureOf } from '../rpc.ts'

import { ForgetThings, REFETCH_BUDGET, Remember } from './commands.ts'
import { keptWords } from './words.ts'

// The box where everything goes, on /memoire and on the home page: write, press once, done. What
// was understood is said back in full, with « Annuler », which forgets all that was just kept. A
// save that fails keeps the text in the box.

const MemoryBoxMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.String },
  SubmittedBox: {},
  SucceededRemember: { sent: Schema.String, kept: Schema.Array(ThingJson) },
  ClickedUndo: {},
  SucceededForgetThings: {},
  FailedWrite: { reason: Schema.String },
})

const MemoryBoxNoDeps = Html.component({
  name: 'MemoryBox',
  // The server's clock, by which the date kept is said
  props: Schema.Struct({ at: Schema.Finite }),
  model: Schema.Struct({
    text: Schema.String,
    // What the last save kept, until it is undone or another is saved
    kept: Schema.NullOr(Schema.Array(ThingJson)),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: MemoryBoxMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ text: '', kept: null, pending: false, error: null }),
  update: {
    UpdatedText: ($, { text }) => $.evolve({ text }),
    SubmittedBox: ($) => {
      const sent = $.model.text
      return $.model.pending
        ? $.model
        : $.evolve({ pending: true, error: null }).run(
            Remember.make({ text: sent }).pipe(
              Command.match({
                onSuccess: (kept) => MemoryBoxMessage.SucceededRemember({ sent, kept }),
                onFailure: (error) => MemoryBoxMessage.FailedWrite({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    },
    // The box empties only of what it sent
    SucceededRemember: ($, { sent, kept }) =>
      $.evolve({ pending: false, kept, text: $.model.text === sent ? '' : $.model.text }),
    ClickedUndo: ($) => {
      const ids = Arr.map($.model.kept ?? [], (thing) => thing.id)
      return $.model.pending || !Arr.isReadonlyArrayNonEmpty(ids)
        ? $.model
        : $.evolve({ pending: true, error: null }).run(
            ForgetThings.make({ ids }).pipe(
              Command.match({
                onSuccess: () => MemoryBoxMessage.SucceededForgetThings(),
                onFailure: (error) => MemoryBoxMessage.FailedWrite({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    },
    SucceededForgetThings: ($) => $.evolve({ pending: false, kept: null }),
    FailedWrite: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  // One block: the box, then what it says back beside it
  view: (h, model) =>
    h.div.children(
      h.form
        .class('memory-box')
        .on('submit', MemoryBoxMessage.SubmittedBox())
        .children(
          h.label(
            h.span.class('visually-hidden').children('À retenir'),
            h.textarea
              .attrs({
                placeholder: 'Vide ta tête. Une ligne, une chose.',
                maxlength: String(BOX_LENGTH),
              })
              .value(model.text)
              .disabled(model.pending)
              .on('input', ({ value }) => MemoryBoxMessage.UpdatedText({ text: value }))
          ),
          h.button
            .attr('type', 'submit')
            .class('primary')
            .disabled(model.pending)
            .children('Garder'),
          h.p.class('note').children('Pas de mots de passe ici.')
        ),
      model.kept !== null &&
        h.p
          .class('memory-said')
          .attr('role', 'status')
          .children(
            h.span.class('status good').children(keptWords(model.kept, parisWall(h.props.at).day)),
            h.button
              .attr('type', 'button')
              .class('secondary')
              .disabled(model.pending)
              .on('click', MemoryBoxMessage.ClickedUndo())
              .children('Annuler')
          ),
      model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
    ),
})

export const MemoryBox = MemoryBoxNoDeps.pipe(
  Component.provide(Layer.mergeAll(Remember.layer, ForgetThings.layer))
)
