import { Result, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { goalTyped } from '../../goals/goal.ts'
import type { GoalView } from '../../goals/plans.ts'

import { CreateGoal, EditGoal, REFETCH_BUDGET } from './commands.ts'

// A goal's own fields as typed: the new goal's card, and the change of an open one's words and
// date (its measure never changes)

const FieldJson = Schema.Literals(['title', 'why', 'by', 'label', 'unit', 'start', 'target'])
type Field = typeof FieldJson.Type

const TypedGoalJson = Schema.Struct({
  title: Schema.String,
  why: Schema.String,
  by: Schema.String,
  label: Schema.String,
  unit: Schema.String,
  start: Schema.String,
  target: Schema.String,
})
type TypedGoal = typeof TypedGoalJson.Type

const NO_MEASURE = { label: '', unit: '', start: '', target: '' }
const EMPTY: TypedGoal = { title: '', why: '', by: '', ...NO_MEASURE }

const textField = <M>(
  h: Html.H<M>,
  label: string,
  value: string,
  changed: (value: string) => M,
  attrs: Readonly<Record<string, string>> = {}
) =>
  h.label(
    label,
    h.input
      .attrs({ type: 'text', ...attrs })
      .value(value)
      .on('input', (event) => changed(event.value))
  )

// What, why and by when
const goalFields = <M>(
  h: Html.H<M>,
  typed: Pick<TypedGoal, 'title' | 'why' | 'by'>,
  changed: (field: Field, value: string) => M
) => [
  textField(h, 'Je veux…', typed.title, (value) => changed('title', value), { maxlength: '200' }),
  textField(h, 'Pourquoi c’est important', typed.why, (value) => changed('why', value), {
    maxlength: '1000',
  }),
  h.label(
    'D’ici le',
    h.input
      .attr('type', 'date')
      .value(typed.by)
      .on('input', ({ value }) => changed('by', value))
  ),
]

const ErrorLine = <M>(h: Html.H<M>, error: string | null) =>
  error !== null && h.p.class('error').attr('role', 'alert').children(error)

const NewGoalMessage = UiSchema.TaggedEnum({
  ChangedGoalField: { field: FieldJson, value: Schema.String },
  SubmittedGoal: {},
  SucceededCreateGoal: {},
  FailedCreateGoal: { reason: Schema.String },
})

const NewGoalNoDeps = Html.component({
  name: 'NewGoal',
  model: Schema.Struct({
    typed: TypedGoalJson,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: NewGoalMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ typed: EMPTY, pending: false, error: null }),
  update: {
    ChangedGoalField: ($, { field, value }) =>
      $.evolve({ typed: { ...$.model.typed, [field]: value } }),
    SubmittedGoal: ($) =>
      $.model.pending
        ? $.model
        : Result.match(goalTyped($.model.typed), {
            onFailure: (error) => $.evolve({ error }),
            onSuccess: (input) =>
              $.evolve({ pending: true, error: null }).run(
                CreateGoal.make(input).pipe(
                  Command.match({
                    onSuccess: () => NewGoalMessage.SucceededCreateGoal(),
                    onFailure: (error) =>
                      NewGoalMessage.FailedCreateGoal({ reason: error.message }),
                  }),
                  Command.afterRefetch(REFETCH_BUDGET)
                )
              ),
          }),
    SucceededCreateGoal: ($) => $.evolve({ typed: EMPTY, pending: false }),
    FailedCreateGoal: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, model) => {
    const changed = (field: Field, value: string) =>
      NewGoalMessage.ChangedGoalField({ field, value })
    return h.section.class('card goal-new').children(
      h.h2('Un nouvel objectif'),
      h.form
        .class('stack')
        .on('submit', NewGoalMessage.SubmittedGoal())
        .children(
          goalFields(h, model.typed, changed),
          h.details.children(
            h.summary('Le mesurer'),
            h.div.class('line-edit').children(
              textField(h, 'Quoi', model.typed.label, (value) => changed('label', value), {
                maxlength: '60',
                placeholder: 'Poids',
              }),
              textField(h, 'Unité', model.typed.unit, (value) => changed('unit', value), {
                maxlength: '20',
                placeholder: 'kg',
              }),
              textField(h, 'Départ', model.typed.start, (value) => changed('start', value), {
                inputmode: 'decimal',
              }),
              textField(h, 'Cible', model.typed.target, (value) => changed('target', value), {
                inputmode: 'decimal',
              })
            )
          ),
          h.button.attr('type', 'submit').class('primary').disabled(model.pending).children('Créer')
        ),
      ErrorLine(h, model.error)
    )
  },
})

export const NewGoal = NewGoalNoDeps.pipe(Component.provide(CreateGoal.layer))

const GoalEditMessage = UiSchema.TaggedEnum({
  ToggledEdit: { open: Schema.Boolean },
  ChangedEditField: { field: FieldJson, value: Schema.String },
  SubmittedEdit: {},
  SucceededEditGoal: {},
  FailedEditGoal: { reason: Schema.String },
})

// « Modifier l’objectif »: its words and its date
const GoalEditNoDeps = Html.component({
  name: 'GoalEdit',
  props: Schema.Struct({ goal: Json<GoalView>() }),
  model: Schema.Struct({
    open: Schema.Boolean,
    typed: TypedGoalJson,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: GoalEditMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: ($) => ({
    open: false,
    typed: {
      title: $.props.goal.title,
      why: $.props.goal.why ?? '',
      by: $.props.goal.by ?? '',
      ...NO_MEASURE,
    },
    pending: false,
    error: null,
  }),
  update: {
    ToggledEdit: ($, { open }) => $.evolve({ open }),
    ChangedEditField: ($, { field, value }) =>
      $.evolve({ typed: { ...$.model.typed, [field]: value } }),
    SubmittedEdit: ($) =>
      $.model.pending
        ? $.model
        : Result.match(goalTyped({ ...$.model.typed, ...NO_MEASURE }), {
            onFailure: (error) => $.evolve({ error }),
            onSuccess: ({ title, why, by }) =>
              $.evolve({ pending: true, error: null }).run(
                EditGoal.make({ id: $.props.goal.id, title, why, by }).pipe(
                  Command.match({
                    onSuccess: () => GoalEditMessage.SucceededEditGoal(),
                    onFailure: (error) => GoalEditMessage.FailedEditGoal({ reason: error.message }),
                  }),
                  Command.afterRefetch(REFETCH_BUDGET)
                )
              ),
          }),
    SucceededEditGoal: ($) => $.evolve({ open: false, pending: false }),
    FailedEditGoal: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, model) =>
    h.details
      .open(model.open)
      .on('toggle', ({ open }) => GoalEditMessage.ToggledEdit({ open }))
      .children(
        h.summary('Modifier l’objectif'),
        h.form
          .class('goal-hand')
          .on('submit', GoalEditMessage.SubmittedEdit())
          .children(
            goalFields(h, model.typed, (field, value) =>
              GoalEditMessage.ChangedEditField({ field, value })
            ),
            h.button
              .attr('type', 'submit')
              .class('secondary')
              .disabled(model.pending)
              .children('Enregistrer')
          ),
        ErrorLine(h, model.error)
      ),
})

export const GoalEdit = GoalEditNoDeps.pipe(Component.provide(EditGoal.layer))
