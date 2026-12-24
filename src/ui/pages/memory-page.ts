import { Schema } from 'effect'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

// What must not be forgotten: the box, then the things late, due today, later, undated and done,
// found by a search. The memory part's.

export const MemoryPage = Html.component({
  name: 'MemoryPage',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Mémoire')],
  view: (h) => h.main(h.h1('Mémoire')),
})
