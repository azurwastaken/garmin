import { Array as Arr, Layer, Option, Schema, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { clockSaid, dayWords, fmt, localTime, longDay, withYear } from '../../format.ts'
import { MEAL_LABELS } from '../../meals/meal.ts'
import type { FoodEntry } from '../../nutrition/eaten.ts'
import { DIARY, foodsSaid, theMeal, unitSaid } from '../food/words.ts'
import { RepeatMeal } from '../food/writes.ts'
import { Stat } from '../game/parts.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GoTo, Leave } from '../leave.ts'
import { GetFoodDay } from '../queries/get-food-day.ts'
import { AppRoute } from '../routes.ts'
import { failureOf } from '../rpc.ts'
import { FormEnd, Nowhere, PageHead, SentJson } from '../sub-page.ts'

// A meal of a past day, to copy into today's: its foods and their amounts. Done, it gives its place in the
// history to today's page, which says so. The nutrition part's (see features.ts).

const AgainMessage = UiSchema.TaggedEnum({
  Submitted: {},
  Copied: {},
  Failed: { reason: Schema.String },
  PressedCancel: {},
})

// What is copied, on its sheet: when it was eaten, its foods in one phrase, then a line each
const Meal = <M>(h: Html.H<M>, foods: Arr.NonEmptyReadonlyArray<FoodEntry>, today: string) => {
  const [first] = foods
  return [
    h.p
      .class('kicker')
      .children(
        Icon(h, 'history', 16),
        `${Str.capitalize(dayWords(first.day, today))} · ${clockSaid(localTime(first.time))}`
      ),
    h.h2(foodsSaid(Arr.map(foods, (food) => food.name))),
    h.div.class('plate-figures').children(
      Arr.map(foods, ({ name, amount, unit }) =>
        Stat(h, {
          label: name,
          value: fmt(amount, 1),
          unit: amount === null ? null : unitSaid(unit, amount),
        })
      )
    ),
    h.p
      .class('note')
      .children(`Copier les mêmes quantités dans ${theMeal(first.meal)} d’aujourd’hui.`),
  ]
}

const FoodAgainPageNoDeps = Html.component({
  name: 'FoodAgainPage',
  props: Schema.Struct({ route: AppRoute.subset(['FoodAgain']) }),
  model: Schema.Struct({ sent: SentJson }),
  message: AgainMessage,
  queries: {
    food: { query: GetFoodDay, args: ({ props }) => ({ day: props.route.params.day }) },
  },
  restore: () => ({ sent: SentJson.Typing() }),
}).make({
  init: () => ({ sent: SentJson.Typing() }),
  update: ($, message) => {
    const { route } = $.props
    const { day, meal } = route.params
    // While it is on its way, only what it answers changes anything
    if ($.model.sent._tag === 'Sending' && !Arr.contains(['Copied', 'Failed'], message._tag)) {
      return $.model
    }
    return AgainMessage.match(message, {
      Submitted: () =>
        $.evolve({ sent: SentJson.Sending() }).run(
          RepeatMeal.make({ day, meal }).pipe(
            Command.match({
              onSuccess: () => AgainMessage.Copied(),
              onFailure: (error) => AgainMessage.Failed({ reason: failureOf(error) }),
            })
          )
        ),
      // It is held until today's page shows
      Copied: () =>
        $.run(
          GoTo.make({
            from: route,
            to: AppRoute.Food.href({ search: { said: 'repeated', meal } }),
            replace: true,
          }).pipe(Command.asNoop)
        ),
      Failed: ({ reason }) => $.evolve({ sent: SentJson.Refused({ words: reason }) }),
      PressedCancel: () =>
        $.run(
          Leave.make({ from: route, to: AppRoute.Food.href({ search: { day } }) }).pipe(
            Command.asNoop
          )
        ),
    })
  },
  head: ({ props }) => [Head.title(MEAL_LABELS[props.route.params.meal])],
  view: (h, { sent }) => {
    const { day, meal } = h.props.route.params
    const title = MEAL_LABELS[meal]
    return h.main.children(
      Option.isNone(AsyncResult.value(h.queries.food)) && TitleAlone(h, title),
      lastRead(h, h.queries.food, 'Le journal des repas ne se charge pas.', (view) => {
        const { today, eaten } = view
        // Today's own is no past meal, and a day to come is answered with today's foods
        const foods =
          view.day === day && day < today
            ? Arr.filter(
                Arr.flatMap(eaten.meals, ({ entries }) => entries),
                (entry) => entry.meal === meal
              )
            : []
        return Arr.match(foods, {
          onEmpty: () =>
            Nowhere(h, {
              title: 'Repas introuvable',
              lead: 'Ce repas n’a plus d’aliment à copier.',
              home: DIARY,
            }),
          onNonEmpty: (copied) => [
            PageHead(h, title, Str.capitalize(withYear(longDay, day, today))),
            h.form
              .key('meal')
              .class('card plate-paper plate-slim')
              .on('submit', AgainMessage.Submitted())
              .children(
                Meal(h, copied, today),
                FormEnd(h, {
                  words: 'Refaire ce repas',
                  icon: 'repeat-2',
                  isHeld: sent._tag === 'Sending',
                  error: sent._tag === 'Refused' ? sent.words : null,
                  left: AgainMessage.PressedCancel(),
                })
              ),
          ],
        })
      })
    )
  },
})

export const FoodAgainPage = FoodAgainPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(Leave.layer, GoTo.layer, RepeatMeal.layer))
)
