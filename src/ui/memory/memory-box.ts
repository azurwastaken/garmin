import { Array as Arr, Layer, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { parisWall } from '../../days.ts'
import { BOX_LENGTH, BOX_TOO_LONG, ThingJson } from '../../memory/thing.ts'
import { failureOf } from '../rpc.ts'

import { ForgetThings, REFETCH_BUDGET, Remember } from './commands.ts'
import { dueWords, keptWords } from './words.ts'

// The box where everything goes, on /memoire and on the home page: write, press once, done. What
// was understood is said back in full, thing by thing, with « Annuler », which forgets all that
// was just kept and gives its words back to the box when it is empty: a wrong date never costs
// what was written. A save that fails keeps the text in the box.

const MemoryBoxMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.String },
  SubmittedBox: {},
  SucceededRemember: { sent: Schema.String, kept: Schema.Array(ThingJson) },
  ClickedUndo: {},
  SucceededForgetThings: {},
  FailedWrite: { reason: Schema.String },
  FailedUndo: { reason: Schema.String, refused: Schema.Boolean },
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
      if ($.model.pending) {
        return $.model
      }
      // maxlength stops typing, not a paste by a script: the call would refuse it as a defect
      if (sent.length > BOX_LENGTH) {
        return $.evolve({ error: BOX_TOO_LONG })
      }
      return $.evolve({ pending: true, error: null }).run(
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
                onFailure: (error) =>
                  MemoryBoxMessage.FailedUndo({
                    reason: failureOf(error),
                    refused: error._tag === 'Refused',
                  }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    },
    // The words of what was kept go back to an empty box; what is typed meanwhile stays
    SucceededForgetThings: ($) =>
      $.evolve({
        pending: false,
        kept: null,
        text:
          $.model.text === ''
            ? Arr.join(
                Arr.map($.model.kept ?? [], (thing) => thing.text),
                '\n'
              )
            : $.model.text,
      }),
    FailedWrite: ($, { reason }) => $.evolve({ pending: false, error: reason }),
    // Refused, what it would forget is gone already: the line goes too
    FailedUndo: ($, { reason, refused }) =>
      $.evolve({ pending: false, error: reason, kept: refused ? null : $.model.kept }),
  },
  // One block: the box, then what it says back beside it
  view: (h, model) => {
    const today = parisWall(h.props.at).day
    return h.div.children(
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
          h.div
            .class('memory-box-foot')
            .children(
              h.p.class('note').children('Pas de mots de passe ici.'),
              h.button
                .attr('type', 'submit')
                .class('primary')
                .disabled(model.pending)
                .children('Garder')
            )
        ),
      model.kept !== null &&
        h.div
          .class('memory-said')
          .attr('role', 'status')
          .children(
            h.p.class('status good').children(keptWords(model.kept, today)),
            model.kept.length > 1 &&
              h.ul
                .class('lines')
                .children(
                  Arr.map(model.kept, (thing) =>
                    h.li(
                      h.div
                        .class('line-main')
                        .children(thing.text, h.small(dueWords(thing.due, today)))
                    )
                  )
                ),
            h.button
              .attr('type', 'button')
              .class('secondary')
              .disabled(model.pending)
              .on('click', MemoryBoxMessage.ClickedUndo())
              .children('Annuler')
          ),
      model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
    )
  },
})

export const MemoryBox = MemoryBoxNoDeps.pipe(
  Component.provide(Layer.mergeAll(Remember.layer, ForgetThings.layer))
)
