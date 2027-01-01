import { Array as Arr, Equal, Layer, Option, Schema, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { foodOf, HeldJson, heldOf, portionEaten, PortionJson, putRight } from '../../food/food.ts'
import type { Corrected, Food } from '../../food/food.ts'
import { knownOf, TypedPortionJson, unknownMacros } from '../../food/portion.ts'
import { dayWords } from '../../format.ts'
import { MEAL_LABELS } from '../../meals/meal.ts'
import { PortionForm } from '../food/portion-form.ts'
import { DIARY } from '../food/words.ts'
import { EditFood } from '../food/writes.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GoTo, Leave } from '../leave.ts'
import { GetFoodDay } from '../queries/get-food-day.ts'
import { AppRoute, foodHref } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'
import { Nowhere, PageHead, SentJson } from '../sub-page.ts'

// A food of the diary put right: its amount, and its figures as a label gives them. Changed in another
// window meanwhile, nothing is written: its values of now are shown, beside them what was typed. Done, it
// gives its place in the history to its day, which says so. The nutrition part's (see features.ts).

const TITLE = 'Corriger un aliment'

const CorrectionMessage = UiSchema.TaggedEnum({
  Portioned: { portion: PortionJson, typed: TypedPortionJson },
  Touched: {},
  Cancelled: {},
  Answered: { answer: Json<Corrected>(), typed: TypedPortionJson },
  Failed: { reason: Schema.String },
})

const Correction = Html.component({
  name: 'Correction',
  props: Schema.Struct({
    route: AppRoute.subset(['FoodEdit']),
    today: Schema.String,
    food: Json<Food>(),
  }),
  // was: what the form starts from, and what a save goes over; lost: what each save that did not pass
  // had typed, the food having changed
  model: Schema.Struct({ was: HeldJson, lost: Schema.Array(TypedPortionJson), sent: SentJson }),
  message: CorrectionMessage,
  // Back brings what was typed, ready to be sent again
  restore: (model) => ({ ...model, sent: SentJson.Typing() }),
}).make({
  init: ($) => ({ was: heldOf($.props.food), lost: [], sent: SentJson.Typing() }),
  update: ($, message) => {
    const { route, today } = $.props
    const { day, id } = route.params
    const { was, lost, sent } = $.model
    // While it is on its way, only what it answers changes anything
    if (sent._tag === 'Sending' && !Arr.contains(['Answered', 'Failed'], message._tag)) {
      return $.model
    }
    const leave = Leave.make({ from: route, to: foodHref(day, today) }).pipe(Command.asNoop)
    return CorrectionMessage.match(message, {
      Portioned: ({ portion, typed }) =>
        // Left as it was: nothing to write
        Equal.equals(putRight(was, portionEaten(portion)), was)
          ? $.run(leave)
          : $.evolve({ sent: SentJson.Sending() }).run(
              EditFood.make({ day, id, was, portion }).pipe(
                Command.match({
                  onSuccess: (answer) => CorrectionMessage.Answered({ answer, typed }),
                  onFailure: (error) => CorrectionMessage.Failed({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      Touched: () => $.evolve({ sent: SentJson.Typing() }),
      Cancelled: () => $.run(leave),
      // Written, it is held until its day shows
      Answered: ({ answer, typed }) =>
        answer.kind === 'corrected'
          ? $.run(
              GoTo.make({
                from: route,
                to: foodHref(day, today, 'edited'),
                replace: true,
              }).pipe(Command.asNoop)
            )
          : $.evolve({
              was: heldOf(answer.food),
              lost: [...lost, typed],
              sent: SentJson.Typing(),
            }),
      Failed: ({ reason }) => $.evolve({ sent: SentJson.Refused({ words: reason }) }),
    })
  },
  view: (h, { was, lost, sent }) => {
    const known = knownOf(was)
    return PortionForm(h, {
      // Another one from the food's values of now, each time it has changed
      key: String(lost.length),
      props: {
        name: h.props.food.name,
        known,
        optional: unknownMacros(known),
        submit: 'Enregistrer',
        sent,
        lost: Option.getOrNull(Arr.last(lost)),
      },
      onEmit: {
        Portioned: ({ portion, typed }) => CorrectionMessage.Portioned({ portion, typed }),
        Touched: () => CorrectionMessage.Touched(),
        Cancelled: () => CorrectionMessage.Cancelled(),
      },
    })
  },
})

const FoodEditPageNoDeps = Html.component({
  name: 'FoodEditPage',
  props: Schema.Struct({ route: AppRoute.subset(['FoodEdit']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    food: { query: GetFoodDay, args: ({ props }) => ({ day: props.route.params.day }) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  view: (h) => {
    const { route } = h.props
    const { day, id } = route.params
    return h.main.children(
      Option.isNone(AsyncResult.value(h.queries.food)) && TitleAlone(h, TITLE),
      lastRead(h, h.queries.food, 'Le journal des repas ne se charge pas.', (view) => {
        // A day to come is answered with today’s foods
        const entries =
          view.day === day ? Arr.flatMap(view.eaten.meals, (meal) => meal.entries) : []
        return Option.match(
          Arr.findFirst(entries, (entry) => entry.id === id),
          {
            onNone: () =>
              Nowhere(h, {
                title: 'Aliment introuvable',
                lead: 'Pas d’aliment à cette adresse. Il a peut-être été supprimé.',
                home: DIARY,
              }),
            onSome: (entry) => [
              PageHead(
                h,
                TITLE,
                `${MEAL_LABELS[entry.meal]} · ${Str.capitalize(dayWords(day, view.today))}`
              ),
              Correction(h, { props: { route, today: view.today, food: foodOf(entry) } }),
            ],
          }
        )
      })
    )
  },
})

export const FoodEditPage = FoodEditPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(Leave.layer, GoTo.layer, EditFood.layer))
)
