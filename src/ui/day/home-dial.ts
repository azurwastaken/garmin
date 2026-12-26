import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import type { DayView } from '../../day/day.ts'
import type { Feature } from '../../features.ts'
import { Unwell } from '../home/status-line.ts'

import { DayCards } from './day-cards.ts'
import { DayDial } from './dial-turner.ts'
import { Hello, Journal } from './hello.ts'
import { dayOf, DoneFold, MomentRows } from './moments-list.ts'

// The home page as a dial: the coach's words, the day in the hand with the one thing to do now, the
// day as a thread beside it, then the four things it stands on.

// What is done folds past two: the day looks ahead
const FOLD_FROM = 3

const Thread = <M>(h: Html.H<M>, view: DayView) => {
  const { timed, free } = dayOf(view)
  const done = Arr.filter(timed, (moment) => moment.state === 'done')
  const folded = done.length >= FOLD_FROM
  return h.section
    .class('thread')
    .children(
      h.h2('Ta journée'),
      folded && DoneFold(h, done, view.today),
      MomentRows(
        h,
        folded ? Arr.filter(timed, (moment) => moment.state !== 'done') : timed,
        view.today
      ),
      free.length > 0 && [h.h3('Quand tu veux'), MomentRows(h, free, view.today)],
      timed.length + free.length === 0 &&
        h.p
          .class('note')
          .children('Rien pour l’instant. Dis-moi ce que tu manges, bois ou dois retenir.'),
      view.status === null &&
        Unwell(h, { key: `unwell ${view.today}`, props: { today: view.today } })
    )
}

export const HomeDial = <M>(h: Html.H<M>, view: DayView, features: ReadonlyArray<Feature>) => [
  ...Hello(h, view),
  h.div
    .class('day-board')
    .children(DayDial(h, { key: view.today, props: { view } }), Thread(h, view)),
  DayCards(h, view, features),
  Journal(h, view.notes, features.includes('body')),
]
