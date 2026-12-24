import { Schema } from 'effect'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

// The life goals: each open one with its method, its adherence and what to do next, a new goal,
// and the closed ones. The goals part's.

export const GoalsPage = Html.component({
  name: 'GoalsPage',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Objectifs')],
  view: (h) => h.main(h.h1('Objectifs')),
})
