import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import type { DayView } from '../../day/day.ts'
import type { Feature } from '../../features.ts'

import { DayBand } from './board-day.ts'
import { BoardTiles } from './board-tiles.ts'
import { Greeting, Journal, Status, UnwellButton, Words } from './hello.ts'

// The home page as a board, for whoever likes their data: everything at a glance. A compact head
// (the hello, the coach's first sentence, the one thing to do), the day as a band of 24 hours, then
// the tiles, their size their weight.

// The first sentence in the voice, the others under it, smaller: a caution is never dropped
const Head = <M>(h: Html.H<M>, view: DayView) => {
  const [first, ...rest] = view.brief.lines
  const { action } = view.brief
  return h.header
    .class('board-head')
    .children(
      h.div.class('board-hello').children(Greeting(h, view)),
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
      (action !== null || view.status === null) &&
        h.div
          .class('board-acts')
          .children(
            action !== null && h.a.class('cta').attr('href', action.href).children(action.label),
            UnwellButton(h, view)
          )
    )
}

export const HomeBoard = <M>(h: Html.H<M>, view: DayView, features: ReadonlyArray<Feature>) => [
  Head(h, view),
  DayBand(h, { key: 'band', props: { view } }),
  BoardTiles(h, { key: 'tiles', props: { view, features } }),
  Journal(h, view.notes, features.includes('body')),
]
