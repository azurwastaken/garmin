import { Array as Arr, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { fmt } from '../../format.ts'
import { MEAL_LABELS } from '../../meals/meal.ts'
import type { Eaten, FoodEntry } from '../../nutrition/eaten.ts'
import type { DayTarget } from '../../nutrition/plan.ts'
import { failureOf } from '../rpc.ts'

import { DeleteFood, REFETCH_BUDGET } from './writes.ts'

// A day of the food diary (/repas): what is left of its target, and its foods by meal. The app's own
// foods are deleted here; Yazio's are its own to change.

// An entry's amount: 150 g, 1,5 portion; none for a whole food
export const amountOf = ({ amount, unit }: Pick<FoodEntry, 'amount' | 'unit'>) => {
  if (amount === null) {
    return null
  }
  return unit === 'portion'
    ? `${fmt(amount, 1)}\u00A0portion${amount < 2 ? '' : 's'}`
    : Str.trim(`${fmt(amount)}\u00A0${unit ?? ''}`)
}

// A total, « au moins » when one of its foods does not give it
const atLeast = (eaten: Pick<Eaten, 'partial'>, nutrient: Eaten['partial'][number]) =>
  eaten.partial.includes(nutrient) ? 'au moins ' : ''

// Over the target any day; under it, what is left to eat today, and of another day what it was
const titleOf = (over: boolean, isToday: boolean) => {
  if (over) {
    return 'Au-dessus de la cible'
  }
  return isToday ? 'Reste à manger' : 'Sous la cible'
}

// What is left of the day's kcal, against the target; « au plus » when a food has no kcal
export const DayTotals = <M>(h: Html.H<M>, eaten: Eaten, target: DayTarget, isToday: boolean) => {
  const left = target.kcal - eaten.kcal
  const over = left < 0
  const unsure = eaten.partial.includes('kcal')
  const bound = over ? ' au moins' : ' au plus'
  return h.section.class('card food-day').children(
    h.h2(titleOf(over, isToday)),
    h.div
      .class('value')
      .children(
        fmt(Math.abs(left)),
        h.small(`kcal${unsure ? `${bound},` : ''} sur ${fmt(target.kcal)}`)
      ),
    h.div
      .class('food-meter', over && 'over')
      .attrs({
        role: 'meter',
        'aria-label': 'Mangé',
        'aria-valuemin': '0',
        'aria-valuemax': String(target.kcal),
        'aria-valuenow': String(Math.min(eaten.kcal, target.kcal)),
      })
      .children(
        h.span.style({ width: `${Math.min(100, (100 * eaten.kcal) / Math.max(target.kcal, 1))}%` })
      ),
    h.p
      .class('note')
      .children(
        `Protéines ${atLeast(eaten, 'protein_g')}${fmt(eaten.protein_g)} sur ${fmt(target.protein_g)} g. Glucides ${atLeast(eaten, 'carb_g')}${fmt(eaten.carb_g)} g. Lipides ${atLeast(eaten, 'fat_g')}${fmt(eaten.fat_g)} g.`
      )
  )
}

const isOurs = Schema.is(InstantSchema)

const DayFoodsMessage = UiSchema.TaggedEnum({
  ClickedDelete: { id: InstantSchema },
  SucceededDeleteFood: {},
  FailedDeleteFood: { reason: Schema.String },
})

const FoodLine = (h: Html.H<typeof DayFoodsMessage.Type>, entry: FoodEntry, pending: boolean) => {
  const amount = amountOf(entry)
  const { id } = entry
  return h.li.key(id).children(
    h.div.class('line-main').children(entry.name, amount !== null && h.small(amount)),
    h.div.class('line-side').children(
      `${fmt(entry.kcal)} kcal`,
      isOurs(id) &&
        h.button
          .attrs({ type: 'button', 'aria-label': `Supprimer : ${entry.name}` })
          .class('secondary')
          .disabled(pending)
          .on('click', DayFoodsMessage.ClickedDelete({ id }))
          .children('Supprimer')
    )
  )
}

const DayFoodsNoDeps = Html.component({
  name: 'DayFoods',
  props: Schema.Struct({ day: Schema.String, eaten: Json<Eaten>() }),
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: DayFoodsMessage,
  // Back never brings a delete in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: {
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
  view: (h, model) => {
    const { eaten } = h.props
    return h.section.class('card').children(
      h.h2('La journée'),
      model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error),
      eaten.logged
        ? Arr.map(eaten.meals, (meal) =>
            h.div.key(meal.meal).children(
              h.div
                .class('food-meal-head')
                .children(
                  h.h3(MEAL_LABELS[meal.meal]),
                  h.span.class('muted').children(`${atLeast(meal, 'kcal')}${fmt(meal.kcal)} kcal`)
                ),
              h.ul
                .class('lines')
                .attr('aria-label', MEAL_LABELS[meal.meal])
                .children(Arr.map(meal.entries, (entry) => FoodLine(h, entry, model.pending)))
            )
          )
        : h.p
            .class('note')
            .children('Rien de noté. Un jour sans rien de noté n’est pas un jour sans manger.')
    )
  },
})

export const DayFoods = DayFoodsNoDeps.pipe(Component.provide(DeleteFood.layer))
