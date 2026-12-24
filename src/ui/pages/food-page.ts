import { Schema } from 'effect'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { AppRoute } from '../routes.ts'

// The food diary of a day (?day=, today by default): what was eaten by meal, a food added from a
// photo, a sentence, the recents or by hand, and the week. The nutrition part's.

export const FoodPage = Html.component({
  name: 'FoodPage',
  props: Schema.Struct({ route: AppRoute.subset(['Food']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Repas')],
  view: (h) => h.main(h.h1('Repas')),
})
