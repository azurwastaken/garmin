import { Result, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { goalTyped } from '../../goals/goal.ts'
import type { GoalView } from '../../goals/plans.ts'
import { failureOf } from '../rpc.ts'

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

// A field is held while its form is sent: an answer never erases what was typed meanwhile
const textField = <M>(
  h: Html.H<M>,
  field: { readonly label: string; readonly value: string; readonly pending: boolean },
  changed: (value: string) => M,
  attrs: Readonly<Record<string, string>> = {}
) =>
  h.label(
    field.label,
    h.input
      .attrs({ type: 'text', ...attrs })
      .value(field.value)
      .disabled(field.pending)
      .on('input', (event) => changed(event.value))
  )

type Words = Pick<TypedGoal, 'title' | 'why' | 'by'>

// What, why and by when
const goalFields = <M>(
  h: Html.H<M>,
  typed: Words,
  pending: boolean,
  changed: (field: Field, value: string) => M
) => [
  textField(
    h,
    { label: 'Je veux…', value: typed.title, pending },
    (value) => changed('title', value),
    { maxlength: '200' }
  ),
  textField(
    h,
    { label: 'Pourquoi c’est important', value: typed.why, pending },
    (value) => changed('why', value),
    { maxlength: '1000' }
  ),
  h.label(
    'D’ici le',
    h.input
      .attr('type', 'date')
      .value(typed.by)
      .disabled(pending)
      .on('input', ({ value }) => changed('by', value))
  ),
]

// A write's failure, beside its control
export const ErrorLine = <M>(h: Html.H<M>, error: string | null) =>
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
                      NewGoalMessage.FailedCreateGoal({ reason: failureOf(error) }),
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
    const { pending } = model
    return h.section.class('card goal-new').children(
      h.h2('Un nouvel objectif'),
      h.form
        .class('stack')
        .on('submit', NewGoalMessage.SubmittedGoal())
        .children(
          goalFields(h, model.typed, pending, changed),
          h.details.children(
            h.summary('Le mesurer'),
            h.div.class('line-edit').children(
              textField(
                h,
                { label: 'Quoi', value: model.typed.label, pending },
                (value) => changed('label', value),
                { maxlength: '60', placeholder: 'Poids' }
              ),
              textField(
                h,
                { label: 'Unité', value: model.typed.unit, pending },
                (value) => changed('unit', value),
                { maxlength: '20', placeholder: 'kg' }
              ),
              textField(
                h,
                { label: 'Départ', value: model.typed.start, pending },
                (value) => changed('start', value),
                { inputmode: 'decimal' }
              ),
              textField(
                h,
                { label: 'Cible', value: model.typed.target, pending },
                (value) => changed('target', value),
                { inputmode: 'decimal' }
              )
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

// A field typed over the goal's own words, which show until then
const EditedJson = Schema.Struct({
  title: Schema.NullOr(Schema.String),
  why: Schema.NullOr(Schema.String),
  by: Schema.NullOr(Schema.String),
})
const UNTOUCHED = { title: null, why: null, by: null }

const shownOf = (typed: typeof EditedJson.Type, goal: GoalView): Words => ({
  title: typed.title ?? goal.title,
  why: typed.why ?? goal.why ?? '',
  by: typed.by ?? goal.by ?? '',
})

// « Modifier l’objectif »: its words and its date
const GoalEditNoDeps = Html.component({
  name: 'GoalEdit',
  props: Schema.Struct({ goal: Json<GoalView>() }),
  model: Schema.Struct({
    open: Schema.Boolean,
    typed: EditedJson,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: GoalEditMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ open: false, typed: UNTOUCHED, pending: false, error: null }),
  update: {
    ToggledEdit: ($, { open }) => $.evolve({ open }),
    ChangedEditField: ($, { field, value }) =>
      $.evolve({ typed: { ...$.model.typed, [field]: value } }),
    SubmittedEdit: ($) =>
      $.model.pending
        ? $.model
        : Result.match(goalTyped({ ...shownOf($.model.typed, $.props.goal), ...NO_MEASURE }), {
            onFailure: (error) => $.evolve({ error }),
            onSuccess: ({ title, why, by }) =>
              $.evolve({ pending: true, error: null }).run(
                EditGoal.make({ id: $.props.goal.id, title, why, by }).pipe(
                  Command.match({
                    onSuccess: () => GoalEditMessage.SucceededEditGoal(),
                    onFailure: (error) =>
                      GoalEditMessage.FailedEditGoal({ reason: failureOf(error) }),
                  }),
                  Command.afterRefetch(REFETCH_BUDGET)
                )
              ),
          }),
    SucceededEditGoal: ($) => $.evolve({ open: false, typed: UNTOUCHED, pending: false }),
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
            goalFields(h, shownOf(model.typed, h.props.goal), model.pending, (field, value) =>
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
