import { Layer, Schema, Array as Arr, Option } from 'effect'
import { Command, Component, UiRpc, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json, WebRpcs } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { parisWall } from '../../days.ts'
import { clock, fullDate, unbroken } from '../../format.ts'
import { MEAL_KINDS, MEAL_LABELS, MealJson } from '../../meals/meal.ts'
import type { Meal } from '../../meals/meal.ts'
import type { Plan } from '../../sleep-insights.ts'
import type { SleepView } from '../../stats.ts'
import { Icon } from '../kit/icons.ts'
import { MealsTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api, failureOf, REFETCH_BUDGET } from '../rpc.ts'

// The /sleep page's meal card: tonight's dinner and tomorrow's daylight from tonight's target (the
// sleep analysis's plan), « J'ai dîné » in one tap, a meal at another time (yesterday's dinner after
// midnight too), the last meal logged (undoable, whatever its day) and today's (each deletable).
// Every write goes through the API; the queries carrying the meals tag then read again, and the
// card's meals come back in its props.

const Kind = Schema.Literals(MEAL_KINDS)

const MealCardMessage = UiSchema.TaggedEnum({
  ClickedDinner: {},
  SelectedKind: { kind: Kind },
  UpdatedDay: { day: Schema.String },
  UpdatedTime: { time: Schema.String },
  SubmittedOther: {},
  ClickedDelete: { time: InstantSchema },
  SucceededLogMeal: { meal: MealJson },
  SucceededDeleteMeal: { time: InstantSchema },
  FailedWrite: { reason: Schema.String },
})

class LogMeal extends UiRpc.CommandService<LogMeal>()('meals/LogMeal', {
  group: WebRpcs,
  client: Api,
  tag: 'LogMeal',
  invalidates: () => [MealsTag],
}) {}

class DeleteMeal extends UiRpc.CommandService<DeleteMeal>()('meals/DeleteMeal', {
  group: WebRpcs,
  client: Api,
  tag: 'DeleteMeal',
  invalidates: () => [MealsTag],
}) {}

// « Dîner du 26 novembre 2026 à 20:30 »
const mealText = (meal: Meal) => {
  const wall = parisWall(Date.parse(meal.time))
  return `${MEAL_LABELS[meal.kind]} du ${fullDate(wall.day)} à ${wall.clock}`
}

// Tonight's dinner and tomorrow's light, or why the plan has none yet
const Advice = <M>(h: Html.H<M>, plan: Plan) => {
  if (plan.kind === 'too-few') {
    return h.p.class('note muted').children(unbroken(plan.reason))
  }
  const advice = plan.meal_timing
  const line = (label: string, value: string, note?: string) =>
    h.li
      .key(label)
      .children(
        h.div.class('line-main').children(label, note !== undefined && h.small(note)),
        h.span.class('line-side').children(value)
      )
  return [
    h.ul
      .class('lines meal-times')
      .children(
        line('Dîner conseillé avant', clock(advice.dinner_by)),
        line('Petit-déj à partir de', clock(advice.breakfast_from), '12 h de jeûne'),
        line(
          'Dehors à la lumière du jour',
          `${clock(advice.light_from)} à ${clock(advice.light_to)}`,
          '10 à 20 min'
        )
      ),
    h.details
      .class('meal-why')
      .children(
        h.summary('Pourquoi ces heures'),
        h.p.class('note').children(unbroken(advice.dinner_sentence)),
        h.p.class('note').children(unbroken(advice.light_sentence))
      ),
  ]
}

const MealCardNoDeps = Html.component({
  name: 'MealCard',
  props: Schema.Struct({
    plan: Json<Plan>(),
    today: Schema.String,
    meals: Json<SleepView['meals']>(),
    // The food diary is on: another meal is noted in Repas, with what was eaten
    diary: Schema.Boolean,
  }),
  model: Schema.Struct({
    // The meal the last log saved: undoable until deleted
    last: Schema.NullOr(MealJson),
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    // The other meal's form, as chosen: no day is today, whatever today becomes
    kind: Kind,
    day: Schema.NullOr(Schema.String),
    time: Schema.String,
  }),
  message: MealCardMessage,
  // Back never brings a write in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ last: null, pending: false, error: null, kind: 'dinner', day: null, time: '' }),
  update: ($, message) => {
    // One write at a time: a double tap never logs two dinners
    const log = (input: Parameters<typeof LogMeal.make>[0]) =>
      $.model.pending
        ? $.model
        : $.evolve({ pending: true, error: null }).run(
            LogMeal.make(input).pipe(
              Command.match({
                onSuccess: (meal) => MealCardMessage.SucceededLogMeal({ meal }),
                onFailure: (error) => MealCardMessage.FailedWrite({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          )
    return MealCardMessage.match(message, {
      ClickedDinner: () => log({ kind: 'dinner' }),
      SelectedKind: ({ kind }) => $.evolve({ kind }),
      UpdatedDay: ({ day }) => $.evolve({ day }),
      UpdatedTime: ({ time }) => $.evolve({ time }),
      // An empty field is absent, and today goes unsaid: the server's own day
      SubmittedOther: () => {
        const { kind, day, time } = $.model
        return log({
          kind,
          ...(day === null || day === '' || day === $.props.today ? {} : { day }),
          ...(time === '' ? {} : { time }),
        })
      },
      // Either delete button: the last meal's line goes with it
      ClickedDelete: ({ time }) =>
        $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              DeleteMeal.make({ time }).pipe(
                Command.match({
                  onSuccess: () => MealCardMessage.SucceededDeleteMeal({ time }),
                  onFailure: (error) => MealCardMessage.FailedWrite({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      SucceededLogMeal: ({ meal }) => $.evolve({ pending: false, last: meal }),
      SucceededDeleteMeal: ({ time }) =>
        $.evolve({ pending: false, last: (last) => (last?.time === time ? null : last) }),
      FailedWrite: ({ reason }) => $.evolve({ pending: false, error: reason }),
    })
  },
  view: (h, model) => {
    const { plan, today, meals, diary } = h.props
    const { last } = model
    return h.section.class('card meals').children(
      h.h2('Repas et lumière'),
      h.p.class('sub').children('D’après l’heure visée ce soir. Des repères, pas des règles.'),
      Advice(h, plan),

      h.div
        .class('meal-actions')
        .children(
          h.button
            .attr('type', 'button')
            .class('primary')
            .disabled(model.pending)
            .on('click', MealCardMessage.ClickedDinner())
            .children('J’ai dîné')
        ),
      diary
        ? h.p
            .class('meal-other')
            .children(
              h.a.attr('href', AppRoute.Food.href()).children('Noter un autre repas dans Repas')
            )
        : h.details.class('meal-other').children(
            h.summary('Un repas à une autre heure…'),
            h.form
              .class('stack')
              .on('submit', MealCardMessage.SubmittedOther())
              .children(
                h.label(
                  'Repas',
                  h.select
                    .attr('name', 'kind')
                    .value(model.kind)
                    .on('change', ({ value }) => {
                      const kind = Option.getOrUndefined(
                        Arr.findFirst(MEAL_KINDS, (known) => known === value)
                      )
                      return kind === undefined ? undefined : MealCardMessage.SelectedKind({ kind })
                    })
                    .children(
                      Arr.map(MEAL_KINDS, (kind) =>
                        h.option.key(kind).attr('value', kind).children(MEAL_LABELS[kind])
                      )
                    )
                ),
                h.label(
                  'Jour',
                  h.input
                    .attrs({ name: 'day', type: 'date', max: today, required: '' })
                    .value(model.day ?? today)
                    .on('input', ({ value }) => MealCardMessage.UpdatedDay({ day: value }))
                ),
                h.label(
                  'Heure',
                  h.input
                    .attrs({ name: 'time', type: 'time', required: '' })
                    .value(model.time)
                    .on('input', ({ value }) => MealCardMessage.UpdatedTime({ time: value }))
                ),
                h.button
                  .attr('type', 'submit')
                  .class('primary')
                  .disabled(model.pending)
                  .children('Ajouter')
              )
          ),

      last !== null &&
        h.p.class('meal-last').children(
          h.span(`Noté : ${mealText(last)}`),
          h.button
            .attr('type', 'button')
            .class('secondary small')
            .disabled(model.pending)
            .on('click', MealCardMessage.ClickedDelete({ time: last.time }))
            .children('Annuler')
        ),
      model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error),

      meals.length === 0
        ? h.p.class('note').children('Aucun repas noté aujourd’hui.')
        : h.ul
            .class('meal-list')
            .attr('aria-label', 'Repas d’aujourd’hui')
            .children(
              Arr.map(meals, (meal) =>
                h.li.key(meal.time).children(
                  // A food noted later has its meal's usual clock, not when it was eaten
                  h.span(meal.timed ? meal.clock : '–'),
                  h.span(`${MEAL_LABELS[meal.kind]}${meal.note === null ? '' : ` · ${meal.note}`}`),
                  meal.from === 'diary'
                    ? h.a
                        .class('meal-in-diary')
                        .attr('href', AppRoute.Food.href())
                        .children('Repas')
                    : h.button
                        .attrs({
                          type: 'button',
                          'aria-label': `Supprimer : ${MEAL_LABELS[meal.kind]} de ${meal.clock}`,
                        })
                        .class('icon-button')
                        .disabled(model.pending)
                        .on('click', MealCardMessage.ClickedDelete({ time: meal.time }))
                        .children(Icon(h, 'trash-2'))
                )
              )
            )
    )
  },
})

export const MealCard = MealCardNoDeps.pipe(
  Component.provide(Layer.mergeAll(LogMeal.layer, DeleteMeal.layer))
)
