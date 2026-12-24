import { Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { shortDate, withYear } from '../../format.ts'
import { failureOf } from '../rpc.ts'

import { DeleteBlood, REFETCH_BUDGET } from './writes.ts'

// A test removed from /bilans, behind a details: the page then shows the latest one left

const DeleteMessage = UiSchema.TaggedEnum({
  ClickedDelete: {},
  Deleted: {},
  FailedDelete: { reason: Schema.String },
})

const DeleteTestNoDeps = Html.component({
  name: 'DeleteTest',
  props: Schema.Struct({ day: Schema.String, today: Schema.String }),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: DeleteMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: ($, message) =>
    DeleteMessage.match(message, {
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
      Deleted: () => $.evolve({ pending: false }),
      FailedDelete: ({ reason }) => $.evolve({ pending: false, error: reason }),
    }),
  view: (h, model) =>
    h.section
      .class('card')
      .children(
        h.details
          .class('blood-more')
          .children(
            h.summary('Supprimer ce bilan'),
            h.p(
              `Le bilan du ${withYear(shortDate, h.props.day, h.props.today)} et la lecture de Claude partent pour de bon.`
            ),
            h.button
              .attr('type', 'button')
              .class('secondary')
              .disabled(model.pending)
              .on('click', DeleteMessage.ClickedDelete())
              .children('Supprimer'),
            model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
          )
      ),
})

export const DeleteTest = DeleteTestNoDeps.pipe(Component.provide(DeleteBlood.layer))
