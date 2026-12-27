import { Array as Arr, Option, Result, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { actionTyped, METRICS, planTyped, typedAction, TypedActionJson } from '../../goals/goal.ts'
import type { Action, Metric, TypedAction } from '../../goals/goal.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { AdaptAction, StartMethod } from './commands.ts'
import { ErrorLine } from './goal-form.ts'
import { METRIC_WORDS } from './words.ts'

// The fields of an action, as typed (its check included), and the two forms that use them: one
// action adapted in place, and a method written by hand.

const metricOf = (value: string) =>
  Option.getOrNull(Arr.findFirst(METRICS, (metric) => metric === value))

// The metrics offered: those of the parts on, and the action's own if its part was turned off
const offered = (metrics: ReadonlyArray<Metric>, typed: TypedAction) =>
  Arr.filter(
    METRICS,
    (metric) => metrics.includes(metric) || (typed.metric !== null && typed.metric === metric)
  )

const actionFields = <M>(
  h: Html.H<M>,
  options: {
    readonly typed: TypedAction
    readonly metrics: ReadonlyArray<Metric>
    readonly changed: (typed: TypedAction) => M
    // Held while the form is sent: an answer never erases what was typed meanwhile
    readonly pending: boolean
  }
) => {
  const { typed, changed, pending } = options
  return h.div.class('line-edit').children(
    h.label(
      'Quoi',
      h.input
        .attrs({ type: 'text', maxlength: '200' })
        .value(typed.text)
        .disabled(pending)
        .on('input', ({ value }) => changed({ ...typed, text: value }))
    ),
    h.label(
      'Quand',
      h.input
        .attrs({ type: 'text', maxlength: '200', placeholder: 'après le déjeuner' })
        .value(typed.cue)
        .disabled(pending)
        .on('input', ({ value }) => changed({ ...typed, cue: value }))
    ),
    h.label(
      'Fois par semaine',
      h.input
        .attrs({ type: 'number', inputmode: 'numeric', min: '1', max: '7', step: '1' })
        .value(typed.per_week)
        .disabled(pending)
        .on('input', ({ value }) => changed({ ...typed, per_week: value }))
    ),
    h.label(
      'Vérifié par',
      h.select
        .value(typed.metric ?? '')
        .disabled(pending)
        .on('change', ({ value }) => changed({ ...typed, metric: metricOf(value), than: '' }))
        .children(
          h.option.key('hand').attr('value', '').children('Je coche'),
          Arr.map(offered(options.metrics, typed), (metric) =>
            h.option.key(metric).attr('value', metric).children(METRIC_WORDS[metric].label)
          )
        )
    ),
    typed.metric === 'bedtime' &&
      h.label(
        'Avant',
        h.input
          .attr('type', 'time')
          .value(typed.than)
          .disabled(pending)
          .on('input', ({ value }) => changed({ ...typed, than: value }))
      ),
    typed.metric !== null &&
      typed.metric !== 'bedtime' &&
      h.label(
        `Au moins (${METRIC_WORDS[typed.metric].unit})`,
        h.input
          .attrs({ type: 'text', inputmode: 'decimal' })
          .value(typed.than)
          .disabled(pending)
          .on('input', ({ value }) => changed({ ...typed, than: value }))
      )
  )
}

const AdaptFormMessage = UiSchema.TaggedEnum({
  ToggledAdapt: { open: Schema.Boolean },
  ChangedAction: { typed: TypedActionJson },
  SubmittedAction: {},
  SucceededAdaptAction: {},
  FailedAdaptAction: { reason: Schema.String },
})

// One action changed in place (« Adapter »): the same method and history, counted from today.
// Open while the verdict names it, until the user opens or closes it. Hidden while another way on is
// chosen, it keeps what was typed.
const AdaptFormNoDeps = Html.component({
  name: 'AdaptForm',
  props: Schema.Struct({
    goal: InstantSchema,
    action: Json<Action>(),
    metrics: Json<ReadonlyArray<Metric>>(),
    named: Schema.Boolean,
    hidden: Schema.Boolean,
  }),
  // What the user chose and typed, null until then: the action as the goals say shows
  model: Schema.Struct({
    open: Schema.NullOr(Schema.Boolean),
    typed: Schema.NullOr(TypedActionJson),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: AdaptFormMessage,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ open: null, typed: null, pending: false, error: null }),
  update: {
    ToggledAdapt: ($, { open }) => $.evolve({ open }),
    ChangedAction: ($, { typed }) => $.evolve({ typed }),
    SubmittedAction: ($) =>
      $.model.pending
        ? $.model
        : Result.match(actionTyped($.model.typed ?? typedAction($.props.action)), {
            onFailure: (error) => $.evolve({ error }),
            onSuccess: (to) =>
              $.evolve({ pending: true, error: null }).run(
                AdaptAction.make({ id: $.props.goal, action: $.props.action.id, to }).pipe(
                  Command.match({
                    onSuccess: () => AdaptFormMessage.SucceededAdaptAction(),
                    onFailure: (error) =>
                      AdaptFormMessage.FailedAdaptAction({ reason: failureOf(error) }),
                  }),
                  Command.afterRefetch(REFETCH_BUDGET)
                )
              ),
          }),
    SucceededAdaptAction: ($) => $.evolve({ pending: false, open: false, typed: null }),
    FailedAdaptAction: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, model) =>
    h.details
      .class('line-more')
      .attrs({
        'aria-label': `Adapter : ${h.props.action.text}`,
        hidden: h.props.hidden ? '' : undefined,
      })
      .open(model.open ?? h.props.named)
      .on('toggle', ({ open }) => AdaptFormMessage.ToggledAdapt({ open }))
      .children(
        h.summary('Adapter'),
        h.form.on('submit', AdaptFormMessage.SubmittedAction()).children(
          actionFields(h, {
            typed: model.typed ?? typedAction(h.props.action),
            metrics: h.props.metrics,
            changed: (typed) => AdaptFormMessage.ChangedAction({ typed }),
            pending: model.pending,
          }),
          h.button
            .attr('type', 'submit')
            .class('secondary')
            .disabled(model.pending)
            .children('Enregistrer')
        ),
        ErrorLine(h, model.error)
      ),
})

export const AdaptForm = AdaptFormNoDeps.pipe(Component.provide(AdaptAction.layer))

const EMPTY: TypedAction = { text: '', cue: '', per_week: '', metric: null, than: '', dose: null }
const ACTIONS = 3

const HandPlanMessage = UiSchema.TaggedEnum({
  ChangedName: { name: Schema.String },
  ChangedPlanAction: { index: Schema.Int, typed: TypedActionJson },
  SubmittedPlan: {},
  SucceededStartMethod: {},
  FailedStartMethod: { reason: Schema.String },
})

// A method written by hand (« Écrire ma méthode »): its name and up to three actions, an empty
// one left out. It replaces the one followed, as a plan taken does.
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
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ name: '', actions: Arr.replicate(EMPTY, ACTIONS), pending: false, error: null }),
  update: {
    ChangedName: ($, { name }) => $.evolve({ name }),
    ChangedPlanAction: ($, { index, typed }) =>
      $.evolve({
        actions: Arr.map($.model.actions, (old, at) => (at === index ? typed : old)),
      }),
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
    SucceededStartMethod: ($) =>
      $.evolve({ name: '', actions: Arr.replicate(EMPTY, ACTIONS), pending: false }),
    FailedStartMethod: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, model) =>
    h.details.children(
      h.summary('Écrire ma méthode'),
      h.form
        .class('goal-hand')
        .on('submit', HandPlanMessage.SubmittedPlan())
        .children(
          h.label(
            'Son nom',
            h.input
              .attrs({ type: 'text', maxlength: '120' })
              .value(model.name)
              .disabled(model.pending)
              .on('input', ({ value }) => HandPlanMessage.ChangedName({ name: value }))
          ),
          Arr.map(model.actions, (typed, index) =>
            h.div
              .key(String(index))
              .attrs({ role: 'group', 'aria-label': `Action ${index + 1}` })
              .children(
                h.strong(`Action ${index + 1}`),
                actionFields(h, {
                  typed,
                  metrics: h.props.metrics,
                  changed: (next) => HandPlanMessage.ChangedPlanAction({ index, typed: next }),
                  pending: model.pending,
                })
              )
          ),
          h.p.class('note').children('Une action vide est laissée de côté.'),
          h.button
            .attr('type', 'submit')
            .class('primary')
            .disabled(model.pending)
            .children('Suivre cette méthode')
        ),
      ErrorLine(h, model.error)
    ),
})

export const HandPlan = HandPlanNoDeps.pipe(Component.provide(StartMethod.layer))
