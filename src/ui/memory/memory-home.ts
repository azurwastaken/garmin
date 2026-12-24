import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { boardOf } from '../../memory/thing.ts'
import { lastRead } from '../last-read.ts'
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
    lines: thingLines(Option.getOrNull(AsyncResult.value($.queries.memory))),
  }),
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.section.class('card memory-home').children(
      h.h2('À retenir'),
      lastRead(h, h.queries.memory, 'Ta mémoire ne se charge pas.', (value) => {
        const board = boardOf(value.things, value.at)
        const due = [...board.late, ...board.today]
        return [
          MemoryBox(h, { props: { at: value.at } }),
          due.length > 0 &&
            h.ul
              .class('lines things')
              .children(Arr.map(due, (thing) => h.children.lines(thing.id))),
        ]
      }),
      h.p(h.a.attr('href', AppRoute.Memory.href()).children('toute la mémoire →'))
    ),
})

export const MemoryHome = MemoryHomeNoDeps.pipe(Component.provide(GetMemory.layer))
