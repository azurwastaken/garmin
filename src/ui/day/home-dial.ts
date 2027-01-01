import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { CoachQueue } from '../coach/queue.ts'
import { OutingWeather } from '../weather/outing-weather.ts'

import { CheckInSection } from './check-in.ts'
import type { Arranged } from './check-in.ts'
import { DayCards } from './day-cards.ts'
import { DayDial } from './dial-turner.ts'
import { Hello, Journal, UnwellButton } from './hello.ts'
import { LanternFigure } from './lantern.ts'
import { dayOf, DoneFold, MomentRows } from './moments-list.ts'

// The home page as a dial: the coach's words, the day in the hand with the one thing to do now, the
// day as a thread beside it, then the four things it stands on.

// What is done folds past two: the day looks ahead
const FOLD_FROM = 3

const Thread = <M>(h: Html.H<M>, { view, asking }: Arranged) => {
  const { timed, free } = dayOf(view)
  const done = Arr.filter(timed, (moment) => moment.state === 'done')
  const folded = done.length >= FOLD_FROM
  return h.section
    .class('thread')
    .children(
      h.h2('Ta journée'),
      OutingWeather(h, { key: 'weather' }),
      timed.length > 0 &&
        h.div
          .class('day-timed')
          .children(
            folded && DoneFold(h, done, view),
            MomentRows(
              h,
              folded ? Arr.filter(timed, (moment) => moment.state !== 'done') : timed,
              view.today
            )
          ),
      free.length > 0 &&
        h.div.class('day-free').children(h.h3('Quand tu veux'), MomentRows(h, free, view.today)),
      timed.length + free.length === 0 &&
        !asking &&
        h.p
          .class('note')
          .children('Rien pour l’instant. Dis-moi ce que tu manges, bois ou dois retenir.'),
      UnwellButton(h, view)
    )
}

export const HomeDial = <M>(h: Html.H<M>, page: Arranged) => {
  const { view, features, asking } = page
  return [
    ...Hello(h, page),
    LanternFigure(h, view.lantern),
    CoachQueue(h, { key: 'coach', props: { messages: view.coach } }),
    h.div
      .class('day-board')
      .children(
        CheckInSection(h, page, { times: true }),
        DayDial(h, { key: view.today, props: { view, asking } }),
        Thread(h, page)
      ),
    DayCards(h, view, features),
    Journal(h, view.notes, features.includes('body')),
  ]
}
