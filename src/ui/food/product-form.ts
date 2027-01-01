import { Array as Arr, Clock, Effect, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { instantOf, InstantSchema } from '../../caffeine/intake.ts'
import { PortionJson } from '../../food/food.ts'
import { knownOfProduct } from '../../food/product.ts'
import type { Product } from '../../food/product.ts'
import { MEAL_KINDS } from '../../meals/meal.ts'
import { failureOf, kept } from '../rpc.ts'
import { SentJson } from '../sub-page.ts'

import { focusMeals, MealChoice } from './meal-choice.ts'
import { PortionForm } from './portion-form.ts'
import { LogFood } from './writes.ts'

// A product of Open Food Facts, checked then added to the diary: its figures, which a label may
// complete, and the amount eaten. To now's meal by the server's clock, unless one was chosen; on a past
// day, which has no clock, it is asked. Under it, whose figures they are, as their licence asks.

const Meal = Schema.Literals(MEAL_KINDS)

const ProductMessage = UiSchema.TaggedEnum({
  DrewId: { id: InstantSchema },
  Portioned: { portion: PortionJson },
  Touched: {},
  Cancelled: {},
  SelectedMeal: { meal: Meal },
  Logged: {},
  Failed: { reason: Schema.String, isRemoved: Schema.Boolean },
})

const ProductFormEvents = UiSchema.TaggedEnum({ Added: {}, Left: {} })

// The food's id, drawn as the form opens and kept with its words: however it is sent again, it is the
// same food, put right (withFoods of food.ts). Drawn at the press, it would be missing where the form is
// sent once another page is asked for: what the router gives back of it is what it held then
const DrawId = Command.make(
  'DrawId',
  {},
  Effect.fnUntraced(function* () {
    return ProductMessage.DrewId({ id: instantOf(yield* Clock.currentTimeMillis) })
  })
)

const Credit = <M>(h: Html.H<M>, { code }: Product) => {
  const elsewhere = (href: string, name: string) =>
    h.a.attrs({ href, target: '_blank', rel: 'noreferrer' }).children(name)
  return h.p
    .class('note')
    .children(
      'Fiche d’',
      elsewhere(`https://world.openfoodfacts.org/product/${code}`, 'Open Food Facts'),
      ', sous licence ',
      elsewhere('https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL'),
      '.'
    )
}

const ProductFormNoDeps = Html.component({
  name: 'ProductForm',
  props: Schema.Struct({
    product: Json<Product>(),
    // A past day; none: today
    day: Schema.NullOr(Schema.String),
    // The one chosen before, if any
    meal: Schema.NullOr(Meal),
  }),
  model: Schema.Struct({
    id: Schema.NullOr(InstantSchema),
    meal: Schema.NullOr(Meal),
    sent: SentJson,
  }),
  message: ProductMessage,
  events: ProductFormEvents,
  restore: (model) => ({ ...model, sent: SentJson.Typing() }),
}).make({
  init: ($) => $.set({ id: null, meal: $.props.meal, sent: SentJson.Typing() }).run(DrawId.make()),
  update: ($, message) => {
    const { product, day } = $.props
    const { id, meal, sent } = $.model
    // While it is on its way, only what it answers changes anything
    if (sent._tag === 'Sending' && !Arr.contains(['Logged', 'Failed'], message._tag)) {
      return $.model
    }
    return ProductMessage.match(message, {
      DrewId: ({ id: drawn }) => $.evolve({ id: id ?? drawn }),
      Portioned: ({ portion }) =>
        day !== null && meal === null
          ? $.evolve({ sent: SentJson.Refused({ words: 'Choisis le repas.' }) }).run(focusMeals)
          : $.evolve({ sent: SentJson.Sending() }).run(
              LogFood.make({
                foods: [{ name: product.name, ...portion }],
                ...(id === null ? {} : { id }),
                ...(day === null ? {} : { day }),
                ...(meal === null ? {} : { meal }),
              }).pipe(
                Command.match({
                  onSuccess: () => ProductMessage.Logged(),
                  onFailure: (error) =>
                    ProductMessage.Failed({
                      reason: failureOf(error),
                      isRemoved: error._tag === 'Refused' && error.status === 404,
                    }),
                })
              )
            ),
      Touched: () => $.evolve({ sent: SentJson.Typing() }),
      Cancelled: () => $.emit(ProductFormEvents.Left()),
      SelectedMeal: ({ meal: chosen }) => $.evolve({ meal: chosen, sent: SentJson.Typing() }),
      // It is held until the day shows
      Logged: () => $.emit(ProductFormEvents.Added()),
      // Once that is said, one more press adds it, as another food
      Failed: ({ reason, isRemoved }) => {
        const refused = SentJson.Refused({ words: reason })
        return isRemoved
          ? $.evolve({ id: null, sent: refused }).run(DrawId.make())
          : $.evolve({ sent: refused })
      },
    })
  },
  view: (h, { meal, sent }) => {
    const { product, day, meal: given } = h.props
    return h.div.class('plate-product').children(
      day !== null &&
        given === null &&
        h.section
          .class('card plate-slim')
          .children(
            MealChoice(
              h,
              meal,
              (chosen) => ProductMessage.SelectedMeal({ meal: chosen }),
              sent._tag === 'Sending'
            )
          ),
      PortionForm(h, {
        props: {
          name: product.name,
          known: knownOfProduct(product),
          optional: [],
          submit: 'Ajouter au repas',
          sent,
          lost: null,
        },
        onEmit: {
          Portioned: ({ portion }) => ProductMessage.Portioned({ portion }),
          Touched: () => ProductMessage.Touched(),
          Cancelled: () => ProductMessage.Cancelled(),
        },
      }),
      Credit(h, product)
    )
  },
})

export const ProductForm = ProductFormNoDeps.pipe(Component.provide(kept(LogFood)))
