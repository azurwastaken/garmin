import type { Html } from 'effect/ui/html'

import { CoachQueue } from '../coach/queue.ts'
import { OutingWeather } from '../weather/outing-weather.ts'

import { DayBand } from './board-day.ts'
import { BoardTiles } from './board-tiles.ts'
import { CheckInLink, CheckInSection, isShown } from './check-in.ts'
import type { Arranged } from './check-in.ts'
import {
  CoachWords,
  Greeting,
  Journal,
  PainQuestion,
  SayField,
  Status,
  UnwellButton,
} from './hello.ts'
import { LakeCards } from './home-lake.ts'
import { LanternFigure } from './lantern.ts'

// The home page as a board, for whoever likes their data: everything at a glance. A compact head
// (the hello, the coach's words with the one thing to do beside them), the day as a band of 24
// hours, then the tiles, their size their weight; « Je ne me sens pas bien » after them.

const Head = <M>(h: Html.H<M>, { view, stage }: Arranged) => {
  const { action } = view.brief
  return h.header
    .class('board-head')
    .children(
      h.div.class('board-hello').children(Greeting(h, view)),
      h.div
        .class('board-coach')
        .children(
          view.brief.lines.length > 0 && CoachWords(h, view),
          action !== null && h.a.class('cta').attr('href', action.href).children(action.label),
          PainQuestion(h, view),
          SayField(h, view),
          CheckInLink(h, { view, stage }),
          Status(h, view)
        )
    )
}

export const HomeBoard = <M>(h: Html.H<M>, page: Arranged) => {
  const { view, features, theme, stage, asking } = page
  const checking = isShown(stage)
  return [
    Head(h, page),
    LanternFigure(h, view.lantern),
    CoachQueue(h, { key: 'coach', props: { messages: view.coach } }),
    CheckInSection(h, page, { times: true }),
    // Refuge composes its own under the lake: the programme and the reminders on paper
    ...(theme === 'refuge'
      ? [LakeCards(h, { key: 'lake', props: { features, checking } })]
      : [
          OutingWeather(h, { key: 'weather' }),
          DayBand(h, { key: 'band', props: { view, asking } }),
          BoardTiles(h, { key: 'tiles', props: { features, checking } }),
          UnwellButton(h, view),
          Journal(h, view.notes, features.includes('body')),
        ]),
  ]
}
