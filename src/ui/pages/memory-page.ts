import { Array as Arr, Record as Rec, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { boardOf, matching } from '../../memory/thing.ts'
import type { Things } from '../../memory/thing.ts'
import { MemoryBox } from '../memory/memory-box.ts'
import { thingLines } from '../memory/thing-line.ts'
import { GetMemory } from '../queries/get-memory.ts'

// What must not be forgotten: the box, then the things late, due today, later, undated and done,
// found by a search. The memory part's.

// Done things are kept; the latest are shown, a search reads them all
const DONE_SHOWN = 50

const MemoryPageMessage = UiSchema.TaggedEnum({ UpdatedQuery: { query: Schema.String } })

type H = Html.H<typeof MemoryPageMessage.Type>

const Search = (h: H, query: string) =>
  h.form
    .class('memory-search')
    .attr('role', 'search')
    .on('submit', ({ fields }) => MemoryPageMessage.UpdatedQuery({ query: fields['q'] ?? '' }))
    .children(
      h.label(
        'Chercher',
        h.input
          .attrs({ type: 'search', name: 'q', enterkeyhint: 'search' })
          .value(query)
          .on('input', ({ value }) => MemoryPageMessage.UpdatedQuery({ query: value }))
      )
    )

const Nothing = (h: H, query: string) =>
  h.p
    .class('note')
    .children(
      query === ''
        ? 'Rien à retenir pour l’instant. Ce que tu écris dans la boîte se range ici.'
        : `Rien ne correspond à « ${query} ».`
    )

const MemoryPageNoDeps = Html.component({
  name: 'MemoryPage',
  // The search as typed
  model: Schema.Struct({ query: Schema.String }),
  message: MemoryPageMessage,
  queries: { memory: { query: GetMemory, args: () => ({}) } },
  // Every row is bound to the page, and placed by the list that shows it: a write that moves a
  // thing to another list keeps its row
  children: ($) => ({
    lines: thingLines(AsyncResult.isSuccess($.queries.memory) ? $.queries.memory.value : null),
  }),
}).make({
  init: () => ({ query: '' }),
  update: { UpdatedQuery: ($, { query }) => $.evolve({ query }) },
  head: () => [Head.title('Mémoire')],
  view: (h, model) => {
    const rows = (things: Things) =>
      h.ul.class('lines things').children(Arr.map(things, (thing) => h.children.lines(thing.id)))
    const list = (title: string, things: Things) =>
      things.length > 0 && h.section.class('card').children(h.h2(title), rows(things))
    return h.main.children(
      h.h1('Mémoire'),
      AsyncResult.match(h.queries.memory, {
        onInitial: () => h.p.class('muted').children('Chargement…'),
        onFailure: () => h.p.attr('role', 'alert').children('Ta mémoire ne se charge pas.'),
        onSuccess: ({ value }) => {
          const board = boardOf(matching(value.things, model.query), value.at)
          const done = model.query === '' ? Arr.take(board.done, DONE_SHOWN) : board.done
          return [
            MemoryBox(h, { props: { at: value.at } }),
            Search(h, model.query),
            Arr.every(Rec.values(board), (things: Things) => things.length === 0) &&
              Nothing(h, model.query),
            list('En retard', board.late),
            list('Aujourd’hui', board.today),
            list('À venir', board.later),
            list('À garder', board.undated),
            done.length > 0 &&
              h.section.class('card').children(h.details.children(h.summary('Fait'), rows(done))),
          ]
        },
      })
    )
  },
})

export const MemoryPage = MemoryPageNoDeps.pipe(Component.provide(GetMemory.layer))
