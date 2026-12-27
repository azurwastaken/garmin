import { Array as Arr, Option, Result, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { actionTyped, METRICS, planTyped, typedAction, TypedActionJson } from '../../goals/goal.ts'
import type { Action, Metric, TypedAction } from '../../goals/goal.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { AdaptAction, StartMethod } from './commands.ts'
import { ErrorLine, FormButtons, FormEvents, textField } from './parts.ts'
import { METRIC_WORDS } from './words.ts'

// The fields of an action, as typed, its check or its dose included, and the two forms of a goal's
// card that use them: one action adapted in place, and a method written by hand.

const metricOf = (value: string) =>
  Option.getOrNull(Arr.findFirst(METRICS, (metric) => metric === value))

// The metrics offered: those of the parts on, and the action's own if its part was turned off
const offered = (metrics: ReadonlyArray<Metric>, typed: TypedAction) =>
  Arr.filter(METRICS, (metric) => metrics.includes(metric) || typed.metric === metric)

// What a check and a dose start from, to be changed
const STARTS: Readonly<Record<Metric, string>> = {
  steps: '8000',
  sleep_h: '7',
  bedtime: '23:30',
  active_min: '30',
  meals_logged: '3',
  protein_g: '80',
}
const DOSE: NonNullable<TypedAction['dose']> = { unit: 'min', target: '45', short: '10', step: '5' }

// The keyboard of an amount
const AMOUNT = { inputmode: 'decimal' }

// The button that adds a dose, or the one that takes it away in its place
const DoseSwitch = Html.ref('DoseSwitch', 'button')

// One of them tapped, the focus goes to the other
const followDose = (before: TypedAction, after: TypedAction, at: string) =>
  (before.dose === null) === (after.dose === null)
    ? []
    : [HtmlCommand.focus(DoseSwitch.at(at), () => Component.noop, { preventScroll: true })]

interface Fields<M> {
  readonly typed: TypedAction
  // The action as its form opened: its own check comes back with its number
  readonly initial: TypedAction
  readonly metrics: ReadonlyArray<Metric>
  // Which of the form's actions
  readonly at: string
  readonly pending: boolean
  readonly changed: (typed: TypedAction) => M
}

// Read from the data: from which number, or before which clock
const CheckFields = <M>(h: Html.H<M>, metric: Metric, options: Fields<M>) => {
  const { typed, pending, changed } = options
  const bedtime = metric === 'bedtime'
  return h.div
    .key(metric)
    .class('dose-source')
    .children(
      textField(
        h,
        {
          label: bedtime ? 'Avant' : `Au moins (${METRIC_WORDS[metric].unit})`,
          value: typed.than,
          pending,
        },
        (than) => changed({ ...typed, than }),
        bedtime ? { type: 'time' } : AMOUNT
      ),
      h.p
        .class('dose-text')
        .children(
          'La mesure valide cette action automatiquement. La durée manuelle est désactivée.'
        )
    )
}

// Ticked by hand: how much a time of it is, if that matters
const DoseFields = <M>(h: Html.H<M>, options: Fields<M>) => {
  const { typed, at, pending, changed } = options
  const { dose } = typed
  const button = h.button
    .ref(DoseSwitch.at(at))
    .attr('type', 'button')
    .disabled(pending)
    .on('click', changed({ ...typed, dose: dose === null ? DOSE : null }))
  if (dose === null) {
    return h.div
      .key('hand')
      .class('dose-source')
      .children(button.class('secondary').children(Icon(h, 'plus', 18), 'Ajouter une durée'))
  }
  const field = (label: string, key: keyof typeof dose, attrs: Readonly<Record<string, string>>) =>
    textField(
      h,
      { label, value: dose[key], pending },
      (value) => changed({ ...typed, dose: { ...dose, [key]: value } }),
      attrs
    )
  return h.div
    .key('dose')
    .class('dose-source')
    .children(
      h.div
        .class('dose-section-head')
        .children(h.h4('Dose'), button.class('link').children('Retirer la durée')),
      h.div
        .class('dose-fields')
        .children(
          field('Unité', 'unit', { maxlength: '20' }),
          field('Cible', 'target', AMOUNT),
          field('Version courte', 'short', AMOUNT),
          field('Pas', 'step', AMOUNT)
        ),
      h.p
        .class('dose-text')
        .children('La cible peut monter ou descendre d’un pas, avec ton accord.')
    )
}

const actionFields = <M>(h: Html.H<M>, options: Fields<M>) => {
  const { typed, initial, pending, changed } = options
  const { metric } = typed
  const field = (
    label: string,
    key: 'cue' | 'per_week' | 'text',
    attrs: Readonly<Record<string, string>>
  ) =>
    textField(
      h,
      { label, value: typed[key], pending },
      (value) => changed({ ...typed, [key]: value }),
      attrs
    )
  const from = (value: string) => {
    const next = metricOf(value)
    const start = next === null ? '' : STARTS[next]
    return changed({
      ...typed,
      metric: next,
      than: next === initial.metric ? initial.than : start,
    })
  }
  return [
    field('Action', 'text', { maxlength: '200' }),
    h.div.class('dose-fields').children(
      field('Fois par semaine', 'per_week', {
        type: 'number',
        inputmode: 'numeric',
        min: '1',
        max: '7',
        step: '1',
      }),
      field('Quand', 'cue', { maxlength: '200', placeholder: 'après le déjeuner' })
    ),
    h.label.class('dose-field').children(
      'Vérifié par',
      h.select
        .value(metric ?? '')
        .disabled(pending)
        .on('change', ({ value }) => from(value))
        .children(
          h.option.key('hand').attr('value', '').children('Je coche'),
          Arr.map(offered(options.metrics, typed), (one) =>
            h.option.key(one).attr('value', one).children(METRIC_WORDS[one].label)
          )
        )
    ),
    metric === null ? DoseFields(h, options) : CheckFields(h, metric, options),
  ]
}

const ActionFormMessage = UiSchema.TaggedEnum({
  ChangedAction: { typed: TypedActionJson },
  SubmittedAction: {},
  ClickedCancel: {},
  SucceededAdaptAction: {},
  FailedAdaptAction: { reason: Schema.String },
})

// One action changed in place: the same method and history, counted from today, or on from its first
// day when its dose alone changes
const ActionFormNoDeps = Html.component({
  name: 'ActionForm',
  props: Schema.Struct({
    goal: InstantSchema,
    action: Json<Action>(),
    metrics: Json<ReadonlyArray<Metric>>(),
  }),
  model: Schema.Struct({
    // null until something is typed: the action as the goals say shows
    typed: Schema.NullOr(TypedActionJson),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: ActionFormMessage,
  events: FormEvents,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ typed: null, pending: false, error: null }),
  update: {
    ChangedAction: ($, { typed }) =>
      $.evolve({ typed }).run(
        ...followDose($.model.typed ?? typedAction($.props.action), typed, $.props.action.id)
      ),
    SubmittedAction: ($) =>
      $.model.pending
        ? $.model
        : Result.match(actionTyped($.model.typed ?? typedAction($.props.action)), {
            onFailure: (error) => $.evolve({ error }),
            onSuccess: (to) =>
              $.evolve({ pending: true, error: null }).run(
                AdaptAction.make({ id: $.props.goal, action: $.props.action.id, to }).pipe(
                  Command.match({
                    onSuccess: () => ActionFormMessage.SucceededAdaptAction(),
                    onFailure: (error) =>
                      ActionFormMessage.FailedAdaptAction({ reason: failureOf(error) }),
                  }),
                  Command.afterRefetch(REFETCH_BUDGET)
                )
              ),
          }),
    ClickedCancel: ($) => $.emit(FormEvents.Closed()),
    SucceededAdaptAction: ($) => $.evolve({ pending: false }).emit(FormEvents.Saved()),
    FailedAdaptAction: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, { typed, pending, error }) => {
    const { action, metrics } = h.props
    const initial = typedAction(action)
    return h.form
      .class('dose-inside')
      .on('submit', ActionFormMessage.SubmittedAction())
      .children(
        ...actionFields(h, {
          typed: typed ?? initial,
          initial,
          metrics,
          at: action.id,
          pending,
          changed: (next) => ActionFormMessage.ChangedAction({ typed: next }),
        }),
        ErrorLine(h, error),
        FormButtons(h, {
          words: 'Enregistrer',
          pending,
          closed: ActionFormMessage.ClickedCancel(),
        })
      )
  },
})

export const ActionForm = ActionFormNoDeps.pipe(Component.provide(AdaptAction.layer))

const EMPTY: TypedAction = { text: '', cue: '', per_week: '', metric: null, than: '', dose: null }
const ACTIONS = 3

const HandPlanMessage = UiSchema.TaggedEnum({
  ChangedName: { name: Schema.String },
  ChangedPlanAction: { index: Schema.Int, typed: TypedActionJson },
  SubmittedPlan: {},
  ClickedCancel: {},
  SucceededStartMethod: {},
  FailedStartMethod: { reason: Schema.String },
})

// A method written by hand: its name and up to three actions, an empty one left out. It replaces the
// one followed, as a plan taken does.
const HandPlanNoDeps = Html.component({
  name: 'HandPlan',
  props: Schema.Struct({ goal: InstantSchema, metrics: Json<ReadonlyArray<Metric>>() }),
  model: Schema.Struct({
    name: Schema.String,
    actions: Schema.Array(TypedActionJson),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: HandPlanMessage,
  events: FormEvents,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ name: '', actions: Arr.replicate(EMPTY, ACTIONS), pending: false, error: null }),
  update: {
    ChangedName: ($, { name }) => $.evolve({ name }),
    ChangedPlanAction: ($, { index, typed }) => {
      const before = Option.getOrElse(Arr.get($.model.actions, index), () => EMPTY)
      return $.evolve({
        actions: Arr.map($.model.actions, (old, at) => (at === index ? typed : old)),
      }).run(...followDose(before, typed, `${index}`))
    },
    SubmittedPlan: ($) =>
      $.model.pending
        ? $.model
        : Result.match(planTyped($.model), {
            onFailure: (error) => $.evolve({ error }),
            onSuccess: (plan) =>
              $.evolve({ pending: true, error: null }).run(
                StartMethod.make({ id: $.props.goal, plan }).pipe(
                  Command.match({
                    onSuccess: () => HandPlanMessage.SucceededStartMethod(),
                    onFailure: (error) =>
                      HandPlanMessage.FailedStartMethod({ reason: failureOf(error) }),
                  }),
                  Command.afterRefetch(REFETCH_BUDGET)
                )
              ),
          }),
    ClickedCancel: ($) => $.emit(FormEvents.Closed()),
    SucceededStartMethod: ($) => $.evolve({ pending: false }).emit(FormEvents.Saved()),
    FailedStartMethod: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, { name, actions, pending, error }) =>
    h.form
      .class('dose-inside')
      .on('submit', HandPlanMessage.SubmittedPlan())
      .children(
        textField(
          h,
          { label: 'Son nom', value: name, pending },
          (value) => HandPlanMessage.ChangedName({ name: value }),
          { maxlength: '120' }
        ),
        Arr.map(actions, (typed, index) =>
          h.div
            .key(`${index}`)
            .class('dose-source')
            .attrs({ role: 'group', 'aria-label': `Action ${index + 1}` })
            .children(
              h.h4(`Action ${index + 1}`),
              ...actionFields(h, {
                typed,
                initial: EMPTY,
                metrics: h.props.metrics,
                at: `${index}`,
                pending,
                changed: (next) => HandPlanMessage.ChangedPlanAction({ index, typed: next }),
              })
            )
        ),
        h.p.class('dose-text').children('Une action vide est laissée de côté.'),
        ErrorLine(h, error),
        FormButtons(h, {
          words: 'Suivre cette méthode',
          pending,
          closed: HandPlanMessage.ClickedCancel(),
        })
      ),
})

export const HandPlan = HandPlanNoDeps.pipe(Component.provide(StartMethod.layer))
