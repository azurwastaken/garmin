import { Schema } from 'effect'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { AppRoute } from '../routes.ts'

// The blood tests (?day= one of them, the latest by default): each value against the lab's bounds
// and the test before, what can distort it, Claude's reading, and a report imported. The blood
// part's.

export const BloodPage = Html.component({
  name: 'BloodPage',
  props: Schema.Struct({ route: AppRoute.subset(['Blood']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Prises de sang')],
  view: (h) => h.main(h.h1('Prises de sang')),
})
