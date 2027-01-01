import { Array as Arr, Option, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema, isInstant } from '../../caffeine/intake.ts'
import { fmt, unbroken } from '../../format.ts'
import { MEAL_KINDS, MEAL_LABELS } from '../../meals/meal.ts'
import type { Eaten, FoodEntry } from '../../nutrition/eaten.ts'
import type { DayTarget, DayType } from '../../nutrition/plan.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { macrosOf, ringOf, targetWords, unitSaid } from './words.ts'
import { DeleteFood } from './writes.ts'

// A day of the food diary (/repas): what is left of its target as a ring, its macros as bars, and
// its four meals, each with its foods and the way to add to it, a past one's into today's too. The
// app's own foods are put right on a page of their own and deleted here; Yazio's are its own to
// change.

// An entry's amount: 150 g, 1,5 portion; none for a whole food
export const amountOf = ({ amount, unit }: Pick<FoodEntry, 'amount' | 'unit'>) =>
  amount === null
    ? null
    : Str.trim(`${fmt(amount, unit === 'portion' ? 1 : 0)}\u00A0${unitSaid(unit, amount) ?? ''}`)

// A total, « au moins » when one of its foods does not give it
const atLeast = (eaten: Pick<Eaten, 'partial'>, nutrient: Eaten['partial'][number]) =>
  eaten.partial.includes(nutrient) ? 'au moins ' : ''

const percent = (share: number) => `${(share * 100).toFixed(1)}%`

// The figure that matters: what is left of the day's kcal in its ring, the macros beside it; under
// them, today's target and where it comes from, said once on the page
export const DayHero = <M>(h: Html.H<M>, eaten: Eaten, target: DayTarget, type: DayType | null) => {
  const isToday = type !== null
  const ring = ringOf(eaten, target, isToday)
  return h.section.class('card food-hero').children(
    h.h2.class('sr-only').children(isToday ? 'Ce qu’il reste' : 'La journée'),
    h.div
      .class('ring food-ring', ring.over && 'over')
      .style({ '--share': percent(ring.share) })
      .attrs({
        role: 'meter',
        'aria-label': 'Mangé',
        'aria-valuemin': '0',
        'aria-valuemax': String(target.kcal),
        'aria-valuenow': String(Math.min(eaten.kcal, target.kcal)),
        'aria-valuetext': `${atLeast(eaten, 'kcal')}${fmt(eaten.kcal)} kcal sur ${fmt(target.kcal)}`,
      })
      .children(h.div(h.strong(ring.figure), h.small(ring.words))),
    h.ul.class('food-macros').children(
      Arr.map(macrosOf(eaten, target), (macro) =>
        h.li.key(macro.name).children(
          h.span.class('food-macro-name').children(macro.name),
          h.span.class('food-macro-said').children(macro.said),
          h.span
            .class('bar food-macro-bar')
            .attr('aria-hidden', 'true')
            .style({ '--share': percent(macro.share) })
            .children(h.i)
        )
      )
    ),
    type !== null && h.p.class('note food-hero-note').children(unbroken(targetWords(type, target)))
  )
}

const Meal = Schema.Literals(MEAL_KINDS)

const DayFoodsMessage = UiSchema.TaggedEnum({
  ClickedAdd: { meal: Meal },
  ClickedDelete: { id: InstantSchema },
  SucceededDeleteFood: {},
  FailedDeleteFood: { reason: Schema.String },
})

// A meal's « Ajouter »: the adding above takes it
const DayFoodsEvents = UiSchema.TaggedEnum({ AddedTo: { meal: Meal } })

const FoodLine = (
  h: Html.H<typeof DayFoodsMessage.Type>,
  entry: FoodEntry,
  { pending, leads }: { readonly pending: boolean; readonly leads: boolean }
) => {
  const amount = amountOf(entry)
  const { id, day } = entry
  return h.li.key(id).children(
    h.div.class('line-main').children(entry.name, amount !== null && h.small(amount)),
    h.div.class('line-side').children(
      h.span(unbroken(`${fmt(entry.kcal)} kcal`)),
      // The app's own foods are keyed by an instant; Yazio's are its own to change
      leads &&
        isInstant(id) &&
        h.a
          .class('icon-button')
          .attrs({
            href: AppRoute.FoodEdit.href({ params: { day, id } }),
            'aria-label': `Corriger : ${entry.name}`,
          })
          .children(Icon(h, 'pencil', 18)),
      isInstant(id) &&
        h.button
          .attrs({ type: 'button', 'aria-label': `Supprimer : ${entry.name}` })
          .class('icon-button')
          .disabled(pending)
          .on('click', DayFoodsMessage.ClickedDelete({ id }))
          .children(Icon(h, 'trash-2', 18))
    )
  )
}

// Where a food goes, as a button's name says it
export const INTO = {
  breakfast: 'au petit-déjeuner',
  lunch: 'au déjeuner',
  snack: 'à la collation',
  dinner: 'au dîner',
} as const

const DayFoodsNoDeps = Html.component({
  name: 'DayFoods',
  props: Schema.Struct({
    day: Schema.String,
    today: Schema.String,
    eaten: Json<Eaten>(),
    // Whether its foods and its meals lead to their own pages: not from a list that would be lost
    leads: Schema.Boolean,
  }),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: DayFoodsMessage,
  events: DayFoodsEvents,
  // Back never brings a delete in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: {
    ClickedAdd: ($, { meal }) => $.emit(DayFoodsEvents.AddedTo({ meal })),
    // One delete at a time
    ClickedDelete: ($, { id }) =>
      $.model.pending
        ? $.model
        : $.evolve({ pending: true, error: null }).run(
            DeleteFood.make({ day: $.props.day, id }).pipe(
              Command.match({
                onSuccess: () => DayFoodsMessage.SucceededDeleteFood(),
                onFailure: (error) =>
                  DayFoodsMessage.FailedDeleteFood({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          ),
    SucceededDeleteFood: ($) => $.evolve({ pending: false }),
    FailedDeleteFood: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  // The four meals, those with nothing noted too: each one is where its foods are added
  view: (h, model) => {
    const { day, today, eaten, leads } = h.props
    const { pending } = model
    return h.section.class('card food-meals').children(
      h.h2('Ta journée'),
      model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error),
      Arr.map(MEAL_KINDS, (kind) => {
        const meal = Option.getOrUndefined(Arr.findFirst(eaten.meals, (one) => one.meal === kind))
        return h.div
          .key(kind)
          .class('food-meal-block')
          .children(
            h.div
              .class('food-meal-head')
              .children(
                h.h3(MEAL_LABELS[kind]),
                h.span
                  .class('muted')
                  .children(
                    meal === undefined
                      ? '–'
                      : unbroken(`${atLeast(meal, 'kcal')}${fmt(meal.kcal)} kcal`)
                  )
              ),
            meal !== undefined &&
              h.ul
                .class('lines')
                .attr('aria-label', MEAL_LABELS[kind])
                .children(Arr.map(meal.entries, (entry) => FoodLine(h, entry, { pending, leads }))),
            h.div.class('food-meal-ways').children(
              h.button
                .attrs({ type: 'button', 'aria-label': `Ajouter un aliment ${INTO[kind]}` })
                .class('food-add-to')
                .on('click', DayFoodsMessage.ClickedAdd({ meal: kind }))
                .children(Icon(h, 'plus', 18), 'Ajouter'),
              leads &&
                day < today &&
                meal !== undefined &&
                h.a
                  .class('food-add-to')
                  .attrs({
                    href: AppRoute.FoodAgain.href({ params: { day, meal: kind } }),
                    'aria-label': `Refaire ce repas : ${MEAL_LABELS[kind]}`,
                  })
                  .children(Icon(h, 'repeat-2', 18), 'Refaire ce repas')
            )
          )
      })
    )
  },
})

export const DayFoods = DayFoodsNoDeps.pipe(Component.provide(DeleteFood.layer))
