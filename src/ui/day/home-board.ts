import { Array as Arr, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import type { DayView, Span } from '../../day/day.ts'
import type { Feature } from '../../features.ts'
import { longDay } from '../../format.ts'

import { DayBand } from './board-day.ts'
import { BoardTiles } from './board-tiles.ts'
import { Journal, Status } from './hello.ts'

// The home page as a board, for whoever likes their data: everything at a glance. A compact head
// (the hello, the coach's first sentence, the one thing to do), the day as a band of 24 hours, then
// the tiles, their size their weight.

const Words = <M>(h: Html.H<M>, spans: ReadonlyArray<Span>) =>
  Arr.map(spans, (span) =>
    typeof span === 'string' ? span : h.a.attr('href', span.href).children(span.text)
  )

const capitalized = (text: string) =>
  `${Str.toUpperCase(Str.slice(text, 0, 1))}${Str.slice(text, 1)}`

// The first sentence in the voice, the others under it, smaller: a caution is never dropped
const Head = <M>(h: Html.H<M>, view: DayView) => {
  const [first, ...rest] = view.brief.lines
  const { action } = view.brief
  return h.header
    .class('board-head')
    .children(
      h.div
        .class('board-hello')
        .children(
          h.p.class('kicker').children(capitalized(longDay(view.today))),
          h.h1(view.brief.hello)
        ),
      h.div
        .class('board-coach')
        .children(
          first !== undefined && h.p.class('board-words').children(Words(h, first)),
          rest.length > 0 &&
            h.p
              .class('board-more')
              .children(
                Arr.map(rest, (line, index) =>
                  h.span.key(String(index)).children(index > 0 && ' ', Words(h, line))
                )
              ),
          Status(h, view)
        ),
      action !== null && h.a.class('cta').attr('href', action.href).children(action.label)
    )
}

export const HomeBoard = <M>(h: Html.H<M>, view: DayView, features: ReadonlyArray<Feature>) => [
  Head(h, view),
  DayBand(h, { key: 'band', props: { view } }),
  BoardTiles(h, { key: 'tiles', props: { view, features } }),
  Journal(h, view.notes, features.includes('body')),
]
