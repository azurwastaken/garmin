import { Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { shortDate, withYear } from '../../format.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { DeleteBlood } from './writes.ts'

// A test removed from /bilans: its words at the page's end, then the question, then the write; the
// page then shows the latest one left

const DeleteMessage = UiSchema.TaggedEnum({
  ClickedBin: {},
  ClickedKeep: {},
  ClickedDelete: {},
  Deleted: {},
  FailedDelete: { reason: Schema.String },
})

const DeleteTestNoDeps = Html.component({
  name: 'DeleteTest',
  props: Schema.Struct({ day: Schema.String, today: Schema.String }),
  model: Schema.Struct({
    // The question asked: its words were touched
    asking: Schema.Boolean,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: DeleteMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ asking: false, pending: false, error: null }),
  update: ($, message) =>
    DeleteMessage.match(message, {
      ClickedBin: () => $.evolve({ asking: !$.model.asking, error: null }),
      ClickedKeep: () => ($.model.pending ? $.model : $.evolve({ asking: false, error: null })),
      ClickedDelete: () =>
        $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              DeleteBlood.make({ day: $.props.day }).pipe(
                Command.match({
                  onSuccess: () => DeleteMessage.Deleted(),
                  onFailure: (error) => DeleteMessage.FailedDelete({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      Deleted: () => $.evolve({ pending: false, asking: false }),
      FailedDelete: ({ reason }) => $.evolve({ pending: false, error: reason }),
    }),
  view: (h, model) => {
    const day = withYear(shortDate, h.props.day, h.props.today)
    return h.div.class('blood-delete').children(
      h.button
        .attrs({ type: 'button', 'aria-expanded': model.asking ? 'true' : 'false' })
        .class('link')
        .on('click', DeleteMessage.ClickedBin())
        .children(Icon(h, 'trash-2', 18), `Supprimer le bilan du ${day}`),
      model.asking &&
        h.div
          .class('blood-ask-delete')
          .attr('role', 'group')
          .attr('aria-label', 'Supprimer ce bilan')
          .children(
            h.p(`Supprimer le bilan du ${day} ? Il part pour de bon, avec la lecture de Claude.`),
            h.div.class('row').children(
              h.button
                .attr('type', 'button')
                .class('secondary', 'small', 'blood-danger')
                .disabled(model.pending)
                .on('click', DeleteMessage.ClickedDelete())
                .children(model.pending ? 'Suppression…' : 'Supprimer'),
              h.button
                .attr('type', 'button')
                .class('link')
                .disabled(model.pending)
                .on('click', DeleteMessage.ClickedKeep())
                .children('Garder')
            ),
            model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
          )
    )
  },
})

export const DeleteTest = DeleteTestNoDeps.pipe(Component.provide(DeleteBlood.layer))
