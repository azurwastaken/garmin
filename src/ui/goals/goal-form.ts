import { Array as Arr, Option, Result, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { goalTyped } from '../../goals/goal.ts'
import type { GoalView } from '../../goals/plans.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf } from '../rpc.ts'

import { CreateGoal, EditGoal, REFETCH_BUDGET } from './commands.ts'

// A goal's own fields as typed: the new goal's conversation, and the change of an open one's words and
// date (its measure never changes)

const FieldJson = Schema.Literals([
  'title',
  'why',
  'obstacle',
  'by',
  'label',
  'unit',
  'start',
  'target',
])
type Field = typeof FieldJson.Type

const TypedGoalJson = Schema.Struct({
  title: Schema.String,
  why: Schema.String,
  obstacle: Schema.String,
  by: Schema.String,
  label: Schema.String,
  unit: Schema.String,
  start: Schema.String,
  target: Schema.String,
})
type TypedGoal = typeof TypedGoalJson.Type

const NO_MEASURE = { label: '', unit: '', start: '', target: '' }
const EMPTY: TypedGoal = { title: '', why: '', obstacle: '', by: '', ...NO_MEASURE }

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

type Words = Pick<TypedGoal, 'title' | 'why' | 'obstacle' | 'by'>

const OBSTACLE = 'Ce qui t’en empêche'

// What, why, what stops it and by when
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
  textField(
    h,
    { label: OBSTACLE, value: typed.obstacle, pending },
    (value) => changed('obstacle', value),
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
  ClickedStart: {},
  ChangedGoalField: { field: FieldJson, value: Schema.String },
  SubmittedStep: {},
  ClickedSkip: {},
  ClickedBack: {},
  SucceededCreateGoal: { id: InstantSchema },
  FailedCreateGoal: { reason: Schema.String },
})
const NewGoalEvents = UiSchema.TaggedEnum({ Created: { id: InstantSchema } })

// The conversation's questions, one a step; each but the first can be passed
const STEPS = 5
const QUESTIONS: ReadonlyArray<{
  readonly question: string
  readonly hint: string
  readonly skip: string | null
}> = [
  {
    question: 'Qu’est-ce que tu veux changer ?',
    hint: 'Une phrase, comme « Lire tous les soirs » ou « Cuisiner trois fois par semaine ».',
    skip: null,
  },
  {
    question: 'Pourquoi c’est important pour toi ?',
    hint: 'Ce qui te tiendra les jours sans envie.',
    skip: 'Passer',
  },
  {
    question: 'Qu’est-ce qui t’en empêche ?',
    hint: 'Ce qui t’a arrêté jusqu’ici. Claude en tient compte dans chaque méthode.',
    skip: 'Passer',
  },
  {
    question: 'D’ici quand ?',
    hint: 'Une date aide à juger. Tu peux t’en passer.',
    skip: 'Pas de date',
  },
  {
    question: 'Comment tu sauras que ça avance ?',
    hint: 'Un chiffre que tu noteras, comme des livres finis ou ton poids. Ensuite, Claude te propose trois méthodes à comparer.',
    skip: 'Sans chiffre',
  },
]

// What a passed step leaves empty
const CLEARED: Readonly<Record<number, Partial<TypedGoal>>> = {
  2: { why: '' },
  3: { obstacle: '' },
  4: { by: '' },
  5: NO_MEASURE,
}

// What was answered before the step shown, to read back
const answered = (typed: TypedGoal, step: number) =>
  Arr.filter(
    [
      { step: 1, label: 'Je veux', value: typed.title },
      { step: 2, label: 'Parce que', value: typed.why },
      { step: 3, label: 'Ce qui bloque', value: typed.obstacle },
      { step: 4, label: 'D’ici le', value: typed.by },
    ],
    (answer) => answer.step < step && Str.trim(answer.value) !== ''
  )

// The fields of a step
const stepFields = <M>(
  h: Html.H<M>,
  step: number,
  typed: TypedGoal,
  pending: boolean,
  changed: (field: Field, value: string) => M
) => {
  switch (step) {
    case 1: {
      return textField(
        h,
        { label: 'Je veux…', value: typed.title, pending },
        (value) => changed('title', value),
        { maxlength: '200' }
      )
    }
    case 2: {
      return textField(
        h,
        { label: 'Pourquoi c’est important', value: typed.why, pending },
        (value) => changed('why', value),
        { maxlength: '1000' }
      )
    }
    case 3: {
      return textField(
        h,
        { label: OBSTACLE, value: typed.obstacle, pending },
        (value) => changed('obstacle', value),
        { maxlength: '1000' }
      )
    }
    case 4: {
      return h.label(
        'D’ici le',
        h.input
          .attr('type', 'date')
          .value(typed.by)
          .disabled(pending)
          .on('input', ({ value }) => changed('by', value))
      )
    }
    default: {
      return h.div.class('line-edit').children(
        textField(
          h,
          { label: 'Quoi', value: typed.label, pending },
          (value) => changed('label', value),
          { maxlength: '60', placeholder: 'Livres finis' }
        ),
        textField(
          h,
          { label: 'Unité', value: typed.unit, pending },
          (value) => changed('unit', value),
          { maxlength: '20', placeholder: 'livres' }
        ),
        textField(
          h,
          { label: 'Départ', value: typed.start, pending },
          (value) => changed('start', value),
          { inputmode: 'decimal' }
        ),
        textField(
          h,
          { label: 'Cible', value: typed.target, pending },
          (value) => changed('target', value),
          { inputmode: 'decimal' }
        )
      )
    }
  }
}

// A new goal as a conversation: what, why, what stops it, by when, how it is measured, one question a step, what
// was answered read back above. Created, it tells the page, which shows it to choose its method.
const NewGoalNoDeps = Html.component({
  name: 'NewGoal',
  // Started: shown as the page's detail, or the page has no goal yet
  props: Schema.Struct({ started: Schema.Boolean }),
  model: Schema.Struct({
    // 0: not started
    step: Schema.Int,
    typed: TypedGoalJson,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: NewGoalMessage,
  events: NewGoalEvents,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ step: 0, typed: EMPTY, pending: false, error: null }),
  update: ($, message) => {
    const step = $.model.step === 0 && $.props.started ? 1 : $.model.step
    const create = (typed: TypedGoal) =>
      Result.match(goalTyped(typed), {
        onFailure: (error) => $.evolve({ typed, error }),
        onSuccess: (input) =>
          $.evolve({ typed, pending: true, error: null }).run(
            CreateGoal.make(input).pipe(
              Command.match({
                onSuccess: (goal) => NewGoalMessage.SucceededCreateGoal({ id: goal.id }),
                onFailure: (error) => NewGoalMessage.FailedCreateGoal({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          ),
      })
    return NewGoalMessage.match(message, {
      ClickedStart: () => $.evolve({ step: 1, error: null }),
      ChangedGoalField: ({ field, value }) =>
        $.evolve({ typed: { ...$.model.typed, [field]: value } }),
      SubmittedStep: () => {
        if ($.model.pending) {
          return $.model
        }
        if (step >= STEPS) {
          return create($.model.typed)
        }
        return Result.match(goalTyped($.model.typed), {
          onFailure: (error) => $.evolve({ step, error }),
          onSuccess: () => $.evolve({ step: step + 1, error: null }),
        })
      },
      ClickedSkip: () => {
        const typed = { ...$.model.typed, ...CLEARED[step] }
        if ($.model.pending) {
          return $.model
        }
        return step >= STEPS ? create(typed) : $.evolve({ typed, step: step + 1, error: null })
      },
      ClickedBack: () =>
        $.evolve({ step: Math.max(step - 1, $.props.started ? 1 : 0), error: null }),
      SucceededCreateGoal: ({ id }) =>
        $.evolve({ step: 0, typed: EMPTY, pending: false }).emit(NewGoalEvents.Created({ id })),
      FailedCreateGoal: ({ reason }) => $.evolve({ pending: false, error: reason }),
    })
  },
  view: (h, model) => {
    const changed = (field: Field, value: string) =>
      NewGoalMessage.ChangedGoalField({ field, value })
    const step = model.step === 0 && h.props.started ? 1 : model.step
    const asked = Arr.get(QUESTIONS, step - 1)
    if (step === 0 || Option.isNone(asked)) {
      return h.div.class('goal-new').children(
        h.button
          .attr('type', 'button')
          .class('secondary')
          .on('click', NewGoalMessage.ClickedStart())
          .children(Icon(h, 'plus', 20), 'Un nouvel objectif')
      )
    }
    const { question, hint, skip } = asked.value
    const { pending } = model
    return h.section.class('card goal-new').children(
      h.p.class('kicker').children(`Nouvel objectif, étape ${step} sur ${STEPS}`),
      h.ul
        .class('goal-answers')
        .children(
          Arr.map(answered(model.typed, step), (answer) =>
            h.li.key(String(answer.step)).children(h.small(answer.label), ' ', answer.value)
          )
        ),
      h.h2(question),
      h.p.class('note').children(hint),
      h.form
        .class('goal-step')
        .on('submit', NewGoalMessage.SubmittedStep())
        .children(
          stepFields(h, step, model.typed, pending, changed),
          ErrorLine(h, model.error),
          h.div.class('row').children(
            h.button
              .attr('type', 'submit')
              .class('primary')
              .disabled(pending)
              .children(step >= STEPS ? 'Créer l’objectif' : 'Suivant'),
            skip !== null &&
              h.button
                .attr('type', 'button')
                .class('link')
                .disabled(pending)
                .on('click', NewGoalMessage.ClickedSkip())
                .children(skip),
            (step > 1 || !h.props.started) &&
              h.button
                .attr('type', 'button')
                .class('link')
                .disabled(pending)
                .on('click', NewGoalMessage.ClickedBack())
                .children(step > 1 ? 'Retour' : 'Annuler')
          )
        )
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
  obstacle: Schema.NullOr(Schema.String),
  by: Schema.NullOr(Schema.String),
})
const UNTOUCHED = { title: null, why: null, obstacle: null, by: null }

const shownOf = (typed: typeof EditedJson.Type, goal: GoalView): Words => ({
  title: typed.title ?? goal.title,
  why: typed.why ?? goal.why ?? '',
  obstacle: typed.obstacle ?? goal.obstacle ?? '',
  by: typed.by ?? goal.by ?? '',
})

// « Modifier l’objectif »: its words, what stops it and its date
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
            onSuccess: ({ title, why, obstacle, by }) =>
              $.evolve({ pending: true, error: null }).run(
                EditGoal.make({ id: $.props.goal.id, title, why, obstacle, by }).pipe(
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
