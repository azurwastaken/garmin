import { Array as Arr, Result, Schema, Struct } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import {
  BODY_METRICS,
  daysOfTyped,
  experimentTyped,
  GOAL_METRICS,
  TypedExperimentJson,
} from '../../experiments/experiment.ts'
import type { TypedExperiment } from '../../experiments/experiment.ts'
import type { ExperimentsView } from '../../experiments/experiments.ts'
import type { Idea } from '../../experiments/ideas.ts'
import { ErrorLine, held, KnownFold } from '../goals/parts.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { SaveExperiment } from './commands.ts'
import { Sub } from './trial.ts'
import { foreseenWords, METRICS } from './words.ts'

// A trial written, empty or from one of Claude's ideas: what changes, the measure, the days. Nothing of it
// changes once saved (see experiments/experiment.ts).

const FieldJson = Schema.Literals(Struct.keys(TypedExperimentJson.fields))
type Field = typeof FieldJson.Type

const TrialFormMessage = UiSchema.TaggedEnum({
  Typed: { field: FieldJson, value: Schema.String },
  // How long: 14, 28, or a number to type
  ChoseLength: { length: Schema.String },
  ToggledReference: { open: Schema.Boolean },
  Submitted: {},
  Succeeded: { id: InstantSchema },
  // field: null for a call that did not go through
  Failed: { field: Schema.NullOr(FieldJson), message: Schema.String },
})
const TrialFormEvents = UiSchema.TaggedEnum({ Sent: {}, Saved: { id: InstantSchema } })

const LENGTHS = ['14', '28']
const OTHER = 'other'

// One of the three holds the field, whichever it is
const Input = Html.ref('Input', 'input')
const Area = Html.ref('Area', 'textarea')
const Choice = Html.ref('Choice', 'select')
const silent = () => Component.noop
const focusOn = (field: Field) => [
  HtmlCommand.focus(Input.at(field), silent),
  HtmlCommand.focus(Area.at(field), silent),
  HtmlCommand.focus(Choice.at(field), silent),
]

const typedOf = (idea: Idea | null, from: string): TypedExperiment => ({
  title: idea?.title ?? '',
  intervention: idea?.intervention ?? '',
  hypothesis: idea?.hypothesis ?? '',
  metric: idea?.measure.metric ?? 'sleep_score',
  goal: idea !== null && 'goal' in idea.measure ? idea.measure.goal : '',
  from,
  days: String(idea?.days ?? 14),
  baseline_days: '28',
})

const TrialFormNoDeps = Html.component({
  name: 'TrialForm',
  props: Schema.Struct({
    idea: Schema.NullOr(Json<Idea>()),
    view: Json<Pick<ExperimentsView, 'goals' | 'next_day' | 'today'>>(),
  }),
  model: Schema.Struct({
    typed: TypedExperimentJson,
    // A length of its own to type
    isOther: Schema.Boolean,
    reference: Schema.Boolean,
    pending: Schema.Boolean,
    error: Schema.NullOr(
      Schema.Struct({ field: Schema.NullOr(FieldJson), message: Schema.String })
    ),
  }),
  message: TrialFormMessage,
  events: TrialFormEvents,
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: ({ props: { idea, view } }) => ({
    typed: typedOf(idea, view.next_day),
    isOther: false,
    reference: false,
    pending: false,
    error: null,
  }),
  update: ($, message) => {
    const { typed, pending } = $.model
    const failed = (field: Field | null, words: string) =>
      $.evolve({
        pending: false,
        error: { field, message: words },
        reference: $.model.reference || field === 'baseline_days',
      }).run(...(field === null ? [] : focusOn(field)))
    return TrialFormMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ typed: { ...typed, [field]: value }, error: null }),
      ChoseLength: ({ length }) =>
        $.evolve({
          isOther: length === OTHER,
          typed: { ...typed, days: length === OTHER ? '21' : length },
          error: null,
        }),
      ToggledReference: ({ open }) => $.evolve({ reference: open }),
      Submitted: () =>
        pending
          ? $.model
          : Result.match(experimentTyped(typed), {
              onFailure: ({ field, message: words }) => failed(field, words),
              onSuccess: (input) =>
                $.evolve({ pending: true, error: null })
                  .emit(TrialFormEvents.Sent())
                  .run(
                    SaveExperiment.make(input).pipe(
                      Command.match({
                        onSuccess: ({ id }) => TrialFormMessage.Succeeded({ id }),
                        // What the server refuses is about its days
                        onFailure: (error) =>
                          TrialFormMessage.Failed({
                            field: error._tag === 'Refused' ? 'from' : null,
                            message: failureOf(error),
                          }),
                      }),
                      Command.afterRefetch(REFETCH_BUDGET)
                    )
                  ),
            }),
      Succeeded: ({ id }) => $.emit(TrialFormEvents.Saved({ id })),
      Failed: ({ field, message: words }) => failed(field, words),
    })
  },
  view: (h, model) => {
    const { idea, view } = h.props
    const { typed, isOther, reference, pending, error } = model
    const changed = (field: Field) => (value: string) => TrialFormMessage.Typed({ field, value })
    const invalid = (field: Field | 'length') => (error?.field === field ? 'true' : undefined)
    const input = (field: Field, label: string, attrs: Readonly<Record<string, string>>) =>
      h.label.class('dose-field').children(
        label,
        h.input
          .ref(Input.at(field))
          .attrs({ type: 'text', ...attrs, 'aria-invalid': invalid(field) })
          .value(typed[field])
          .disabled(pending)
          .on('input', ({ value }) => changed(field)(value))
      )
    const area = (field: Field, label: string, attrs: Readonly<Record<string, string>>) =>
      h.label.class('dose-field').children(
        label,
        h.textarea
          .ref(Area.at(field))
          .attrs({ rows: '2', ...attrs, 'aria-invalid': invalid(field) })
          .value(typed[field])
          .disabled(pending)
          .on('input', ({ value }) => changed(field)(value))
      )
    const choice = (
      field: 'goal' | 'length' | 'metric',
      label: string,
      options: ReadonlyArray<readonly [value: string, words: string]>,
      value: string,
      chosen: (value: string) => typeof TrialFormMessage.Type
    ) =>
      h.label.class('dose-field').children(
        label,
        h.select
          .ref(Choice.at(field))
          .attr('aria-invalid', invalid(field))
          .value(value)
          .disabled(pending)
          .on('change', (event) => chosen(event.value))
          .children(
            Arr.map(options, ([key, words]) => h.option.key(key).attr('value', key).children(words))
          )
      )
    const metrics = [...BODY_METRICS, ...(view.goals.length > 0 ? GOAL_METRICS : [])]
    const days = daysOfTyped(typed)
    return h.form
      .class('trial-grid')
      .attr('novalidate', '')
      .on('submit', TrialFormMessage.Submitted())
      .children(
        h.section.class('card trial-part').children(
          h.h2('Le changement'),
          input('title', 'Nom de l’essai', {
            maxlength: '160',
            placeholder: 'Par exemple, lire le soir',
          }),
          area('intervention', 'Ce que je vais changer', {
            maxlength: '300',
            placeholder: 'Une seule habitude…',
          }),
          area('hypothesis', 'Ce que je veux vérifier', {
            maxlength: '500',
            placeholder: 'Est-ce que…',
          })
        ),
        h.div.class('trial-part').children(
          h.section.class('card trial-part').children(
            h.h2('La comparaison'),
            choice(
              'metric',
              'Mesure à comparer',
              Arr.map(metrics, (metric) => [metric, METRICS[metric].label] as const),
              typed.metric,
              changed('metric')
            ),
            (typed.metric === 'goal_adherence' || typed.metric === 'goal_volume') &&
              choice(
                'goal',
                'Objectif',
                [
                  ['', 'Choisis un objectif'],
                  ...Arr.map(view.goals, ({ id, title }) => [id, title] as const),
                ],
                typed.goal,
                changed('goal')
              ),
            input('from', 'Premier jour', { type: 'date' }),
            choice(
              'length',
              'Durée de l’essai',
              [
                ...Arr.map(LENGTHS, (length) => [length, `${length} jours`] as const),
                [OTHER, 'Autre durée'],
              ],
              isOther ? OTHER : typed.days,
              (length) => TrialFormMessage.ChoseLength({ length })
            ),
            isOther && input('days', 'Nombre de jours', { inputmode: 'numeric' }),
            KnownFold(
              h,
              {
                icon: null,
                words: 'Période de référence',
                open: reference,
                toggled: (open) => TrialFormMessage.ToggledReference({ open }),
              },
              [
                input('baseline_days', 'Jours précédant l’essai', { inputmode: 'numeric' }),
                Sub(h, 'De 14 à 56 jours. Les jours de maladie sont écartés des deux périodes.'),
              ]
            ),
            Result.isSuccess(days) && Sub(h, foreseenWords(days.success, view.today))
          ),
          ErrorLine(h, error?.message ?? null),
          h.div.class('coach-actions').children(
            h.button
              .attrs({ type: 'submit', 'aria-disabled': held(pending) })
              .class('primary')
              .children('Enregistrer l’essai'),
            h.a
              .class('game-link')
              .attr(
                'href',
                AppRoute.Experiments.href({ search: idea === null ? {} : { view: 'ideas' } })
              )
              .children('Annuler')
          )
        )
      )
  },
})

export const TrialForm = TrialFormNoDeps.pipe(Component.provide(SaveExperiment.layer))
