import { Array as Arr, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { boardOf } from '../../memory/thing.ts'
import { GetMemory } from '../queries/get-memory.ts'
import { AppRoute } from '../routes.ts'

import { MemoryBox } from './memory-box.ts'
import { thingLines } from './thing-line.ts'

// The home page's « À retenir », while the memory part is on: the box, then what is late and
// what is due today.

const MemoryHomeNoDeps = Html.component({
  name: 'MemoryHome',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { memory: { query: GetMemory, args: () => ({}) } },
  // Every thing is bound, not only those shown: one ticked done leaves the list with its write
  children: ($) => ({
    lines: thingLines(AsyncResult.isSuccess($.queries.memory) ? $.queries.memory.value : null),
  }),
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.section.class('card memory-home').children(
      h.h2('À retenir'),
      AsyncResult.match(h.queries.memory, {
        onInitial: () => h.p.class('muted').children('Chargement…'),
        onFailure: () => h.p.attr('role', 'alert').children('Ta mémoire ne se charge pas.'),
        onSuccess: ({ value }) => {
          const board = boardOf(value.things, value.at)
          const due = [...board.late, ...board.today]
          return [
            MemoryBox(h, { props: { at: value.at } }),
            due.length > 0 &&
              h.ul
                .class('lines things')
                .children(Arr.map(due, (thing) => h.children.lines(thing.id))),
          ]
        },
      }),
      h.p(h.a.attr('href', AppRoute.Memory.href()).children('toute la mémoire →'))
    ),
})

export const MemoryHome = MemoryHomeNoDeps.pipe(Component.provide(GetMemory.layer))
