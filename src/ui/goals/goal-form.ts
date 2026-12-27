import { Array as Arr, Option, Result, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { goalTyped, PriorityJson, resultAfterTyped } from '../../goals/goal.ts'
import type { GoalView } from '../../goals/plans.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { CreateGoal, EditGoal } from './commands.ts'
import { ErrorLine, Fold, FormButtons, FormEvents, textField } from './parts.ts'

// A goal's own fields as typed: the new goal's conversation, and the form of an open one, from its card
// (its measure never changes)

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

type Words = Pick<TypedGoal, 'title' | 'why' | 'obstacle' | 'by'>

// What, why, what stops it and by when: the new goal's steps 1 to 4 in order
const goalFields = <M>(
  h: Html.H<M>,
  labels: { readonly title: string; readonly by: string },
  typed: Words,
  pending: boolean,
  changed: (field: keyof Words, value: string) => M
) => [
  textField(
    h,
    { label: labels.title, value: typed.title, pending },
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
    { label: 'Ce qui t’en empêche', value: typed.obstacle, pending },
    (value) => changed('obstacle', value),
    { maxlength: '1000' }
  ),
  textField(h, { label: labels.by, value: typed.by, pending }, (value) => changed('by', value), {
    type: 'date',
  }),
]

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
const STEPS = QUESTIONS.length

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

// The fields of a step: the goal's words, then its measure
const stepFields = <M>(
  h: Html.H<M>,
  step: number,
  typed: TypedGoal,
  pending: boolean,
  changed: (field: Field, value: string) => M
) =>
  Option.getOrElse(
    Arr.get(
      goalFields(h, { title: 'Je veux…', by: 'D’ici le' }, typed, pending, changed),
      step - 1
    ),
    () =>
      h.div.class('line-edit').children(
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
  )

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
        // The measure is checked at the create: one half typed never locks the steps before it
        return Result.match(goalTyped({ ...$.model.typed, ...NO_MEASURE }), {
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

const GoalFormMessage = UiSchema.TaggedEnum({
  ChangedWords: {
    field: Schema.Literals(['title', 'why', 'obstacle', 'by']),
    value: Schema.String,
  },
  ChoseBody: { needs: Schema.Boolean },
  ChosePriority: { priority: PriorityJson },
  ChangedResultAfter: { days: Schema.String },
  SubmittedEdit: {},
  ClickedCancel: {},
  SucceededEditGoal: {},
  FailedEditGoal: { reason: Schema.String },
})

// What was typed or chosen over the goal's own, which shows until then. The last three are sent once
// touched only: what shows in their place is worked out, not said
const EditedJson = Schema.Struct({
  title: Schema.NullOr(Schema.String),
  why: Schema.NullOr(Schema.String),
  obstacle: Schema.NullOr(Schema.String),
  by: Schema.NullOr(Schema.String),
  needs_body: Schema.NullOr(Schema.Boolean),
  priority: Schema.NullOr(PriorityJson),
  result_after: Schema.NullOr(Schema.String),
})
type Edited = typeof EditedJson.Type

const wordsOf = (typed: Edited, goal: GoalView): Words => ({
  title: typed.title ?? goal.title,
  why: typed.why ?? goal.why ?? '',
  obstacle: typed.obstacle ?? goal.obstacle ?? '',
  by: typed.by ?? goal.by ?? '',
})

const editTyped = (typed: Edited, goal: GoalView) =>
  Result.gen(function* () {
    const { needs_body, priority, result_after } = typed
    const { title, why, obstacle, by } = yield* goalTyped({
      ...wordsOf(typed, goal),
      ...NO_MEASURE,
    })
    return {
      title,
      why,
      obstacle,
      by,
      ...(needs_body === null ? {} : { needs_body }),
      ...(priority === null ? {} : { priority }),
      ...(result_after === null
        ? {}
        : { result_after_days: yield* resultAfterTyped(result_after) }),
    }
  })

// One of two, and what it changes
const Choice = <M>(
  h: Html.H<M>,
  props: {
    readonly legend: string
    readonly name: string
    readonly note: string
    readonly pending: boolean
    readonly choices: ReadonlyArray<{
      readonly word: string
      readonly chosen: boolean
      readonly message: M
    }>
  }
) =>
  h.fieldset.class('dose-rare').children(
    h.legend(props.legend),
    Arr.map(props.choices, ({ word, chosen, message }) =>
      h.label
        .key(word)
        .children(
          h.input
            .attrs({ type: 'radio', name: props.name })
            .checked(chosen)
            .disabled(props.pending)
            .on('change', message),
          word
        )
    ),
    h.p.class('dose-text').children(props.note)
  )

// What a goal rarely needs said, folded
const Rare = (
  h: Html.H<typeof GoalFormMessage.Type>,
  goal: GoalView,
  typed: Edited,
  pending: boolean
) => {
  const body = typed.needs_body ?? goal.needs_body
  const priority = typed.priority ?? goal.priority
  return Fold(h, { icon: 'sliders-horizontal', words: 'Réglages avancés' }, [
    Choice(h, {
      legend: 'Demande le corps',
      name: `body ${goal.id}`,
      note: 'Si tu choisis oui, une blessure excuse les jours manqués. Une maladie les excuse toujours.',
      pending,
      choices: [
        { word: 'Oui', chosen: body, message: GoalFormMessage.ChoseBody({ needs: true }) },
        { word: 'Non', chosen: !body, message: GoalFormMessage.ChoseBody({ needs: false }) },
      ],
    }),
    Choice(h, {
      legend: 'Priorité',
      name: `priority ${goal.id}`,
      note: 'Tu peux mettre deux objectifs en avant. En entretien, tu gardes le minimum.',
      pending,
      choices: [
        {
          word: 'En avant',
          chosen: priority === 'focus',
          message: GoalFormMessage.ChosePriority({ priority: 'focus' }),
        },
        {
          word: 'En entretien',
          chosen: priority === 'maintain',
          message: GoalFormMessage.ChosePriority({ priority: 'maintain' }),
        },
      ],
    }),
    textField(
      h,
      {
        label: 'Résultat attendu au bout de (jours)',
        value: typed.result_after ?? `${goal.result_after_days}`,
        pending,
      },
      (days) => GoalFormMessage.ChangedResultAfter({ days }),
      { inputmode: 'numeric' }
    ),
    h.p
      .class('dose-text')
      .children(
        'De 7 à 365 jours. Avant cette échéance, l’absence de résultat ne déclenche aucun changement de méthode.'
      ),
  ])
}

// « Modifier l’objectif »: its words, what stops it, its date, and what it rarely needs said
const GoalFormNoDeps = Html.component({
  name: 'GoalForm',
  props: Schema.Struct({ goal: Json<GoalView>() }),
  model: Schema.Struct({
    typed: EditedJson,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: GoalFormMessage,
  events: FormEvents,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({
    typed: {
      title: null,
      why: null,
      obstacle: null,
      by: null,
      needs_body: null,
      priority: null,
      result_after: null,
    },
    pending: false,
    error: null,
  }),
  update: {
    ChangedWords: ($, { field, value }) =>
      $.evolve({ typed: { ...$.model.typed, [field]: value } }),
    ChoseBody: ($, { needs }) => $.evolve({ typed: { ...$.model.typed, needs_body: needs } }),
    ChosePriority: ($, { priority }) => $.evolve({ typed: { ...$.model.typed, priority } }),
    ChangedResultAfter: ($, { days }) =>
      $.evolve({ typed: { ...$.model.typed, result_after: days } }),
    SubmittedEdit: ($) =>
      $.model.pending
        ? $.model
        : Result.match(editTyped($.model.typed, $.props.goal), {
            onFailure: (error) => $.evolve({ error }),
            onSuccess: (edit) =>
              $.evolve({ pending: true, error: null }).run(
                EditGoal.make({ id: $.props.goal.id, ...edit }).pipe(
                  Command.match({
                    onSuccess: () => GoalFormMessage.SucceededEditGoal(),
                    onFailure: (error) =>
                      GoalFormMessage.FailedEditGoal({ reason: failureOf(error) }),
                  }),
                  Command.afterRefetch(REFETCH_BUDGET)
                )
              ),
          }),
    ClickedCancel: ($) => $.emit(FormEvents.Closed()),
    SucceededEditGoal: ($) => $.evolve({ pending: false }).emit(FormEvents.Saved()),
    FailedEditGoal: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, { typed, pending, error }) => {
    const { goal } = h.props
    return h.form
      .class('dose-inside')
      .on('submit', GoalFormMessage.SubmittedEdit())
      .children(
        ...goalFields(
          h,
          { title: 'Objectif', by: 'Échéance' },
          wordsOf(typed, goal),
          pending,
          (field, value) => GoalFormMessage.ChangedWords({ field, value })
        ),
        Rare(h, goal, typed, pending),
        ErrorLine(h, error),
        FormButtons(h, {
          words: 'Enregistrer',
          pending,
          closed: GoalFormMessage.ClickedCancel(),
        })
      )
  },
})

export const GoalForm = GoalFormNoDeps.pipe(Component.provide(EditGoal.layer))
