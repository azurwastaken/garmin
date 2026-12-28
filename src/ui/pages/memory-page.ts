import { Array as Arr, Effect, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { parisWall } from '../../days.ts'
import { doneShown, matching } from '../../memory/thing.ts'
import type { Things } from '../../memory/thing.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { MemoryBox } from '../memory/memory-box.ts'
import { shelvesOf } from '../memory/shelves.ts'
import { MemoryTabs } from '../memory/tabs.ts'
import { thingLines } from '../memory/thing-line.ts'
import { memoryLead } from '../memory/words.ts'
import { GetMemory } from '../queries/get-memory.ts'

// What must not be forgotten, put down so as not to carry it: what waits in one sentence, the box,
// then the things by when they matter (late, today, tomorrow, within the week, later, without a
// date); beside them from 1024px, the search and what is done, open there since there is room
// (folded under them on a phone). The memory part's.

const TITLE = 'Mémoire'

const MemoryPageMessage = UiSchema.TaggedEnum({ UpdatedQuery: { query: Schema.String } })

type H = Html.H<typeof MemoryPageMessage.Type>

const Search = (h: H, query: string) =>
  h.form
    .class('memory-search')
    .attr('role', 'search')
    .on('submit', ({ fields }) => MemoryPageMessage.UpdatedQuery({ query: fields['q'] ?? '' }))
    .children(
      h.label(
        Icon(h, 'search', 18),
        h.span.class('sr-only').children('Chercher'),
        h.input
          .attrs({ type: 'search', name: 'q', enterkeyhint: 'search', placeholder: 'Chercher' })
          .value(query)
          .on('input', ({ value }) => MemoryPageMessage.UpdatedQuery({ query: value }))
      )
    )

// What is done opens by itself where it stands beside the things
const OpenBeside = Mount.make('OpenBeside', {}, (node: HTMLDetailsElement) =>
  Effect.sync(() => {
    node.open = matchMedia('(min-width: 1024px)').matches
  }).pipe(Effect.as(Component.noop))
)

// A new memory: how a thing finds its day
const Empty = (h: H) =>
  h.div
    .class('empty memory-empty')
    .children(
      h.p(
        'Une chose par ligne. Un jour ou une heure dans la phrase, « dentiste mardi 14h », et elle se range au bon jour.'
      )
    )

export const MemoryPage = Html.component({
  name: 'MemoryPage',
  // The search as typed
  model: Schema.Struct({ query: Schema.String }),
  message: MemoryPageMessage,
  queries: { memory: { query: GetMemory, args: () => ({}) } },
  // Every row is bound to the page, and placed by the list that shows it: a write that moves a
  // thing to another list keeps its row
  children: ($) => ({
    lines: thingLines(Option.getOrNull(AsyncResult.value($.queries.memory))),
  }),
}).make({
  init: () => ({ query: '' }),
  update: { UpdatedQuery: ($, { query }) => $.evolve({ query }) },
  head: () => [Head.title(TITLE)],
  // The heading is the view's, with its sentence: before the first read, the title alone
  view: (h, model) => {
    const rows = (things: Things) =>
      h.ul.class('lines things').children(Arr.map(things, (thing) => h.children.lines(thing.id)))
    const isFirst = Option.isNone(AsyncResult.value(h.queries.memory))
    return h.main.class('memory-page').children(
      isFirst && TitleAlone(h, TITLE),
      isFirst && MemoryTabs(h, 'Memory'),
      lastRead(h, h.queries.memory, 'Ta mémoire ne se charge pas.', (value) => {
        const today = parisWall(value.at).day
        // The sentence says what waits, whatever is searched
        const lead = memoryLead(shelvesOf(value.things, value.at).shelves, today)
        const { shelves, done: allDone } = shelvesOf(matching(value.things, model.query), value.at)
        const done = doneShown(allDone, model.query)
        return [
          h.header
            .class('page-head')
            .children(h.div(h.h1(TITLE), h.p.class('lead').children(lead))),
          MemoryTabs(h, 'Memory'),
          h.div.class('with-pane memory-board').children(
            h.div
              .class('shelves')
              .children(
                MemoryBox(h, { props: { at: value.at } }),
                value.things.length === 0 && Empty(h),
                model.query !== '' &&
                  shelves.length === 0 &&
                  done.length === 0 &&
                  h.p.class('note').children(`Rien ne correspond à « ${model.query} ».`),
                shelves.length > 0 &&
                  h.div
                    .class('shelf-list')
                    .children(
                      Arr.map(shelves, (shelf) =>
                        h.section
                          .key(shelf.key)
                          .class('shelf')
                          .attr('data-shelf', shelf.key)
                          .children(h.h2(shelf.title), rows(shelf.things))
                      )
                    )
              ),
            value.things.length > 0 &&
              h.aside
                .class('pane')
                .attr('aria-label', 'Chercher et retrouver')
                .children(
                  Search(h, model.query),
                  done.length > 0 &&
                    h.details
                      .class('memory-done')
                      .onMount(OpenBeside())
                      .children(
                        h.summary('Déjà fait', h.span.class('muted').children(String(done.length))),
                        rows(done)
                      )
                )
          ),
        ]
      })
    )
  },
})
