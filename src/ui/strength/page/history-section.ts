import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, longDay, unbroken } from '../../../format.ts'
import type { LastSession } from '../../../strength/history.ts'
import type { StrengthView } from '../../../strength/strength.ts'
import { StackedColumns } from '../../charts/stacked-columns.ts'

import { plannedWords } from './words.ts'

// The sessions done, folded: a week's count against the target over twelve weeks, the last session in
// full. Those noted here have a page of their own (pages/strength-log-page.ts)

const LastWatch = <M>(h: Html.H<M>, last: LastSession) =>
  h.div.class('renfo-last').children(
    // A session of the logbook has no activity of the watch's
    h.h3(
      `Dernière séance${last.activity.id > 0 ? ' sur la montre' : ''}, ${longDay(last.activity.day)}`
    ),
    h.p
      .class('note')
      .children(
        `${last.activity.workout_name ?? last.activity.name ?? 'Renfo'}${
          last.activity.minutes === null ? '' : ` · ${fmt(last.activity.minutes)} min`
        }`
      ),
    // A fixed list: an exercise may come back later in the session
    h.ul.class('lines').children(
      Arr.map(last.exercises, (exercise) =>
        // Its sets under its name, every row alike whatever their number
        h.li(h.span.class('line-main').children(exercise.name, h.small(unbroken(exercise.summary))))
      )
    )
  )

export const HistorySection = <M>(h: Html.H<M>, view: StrengthView) => {
  const { history } = view
  if (history.total === 0 && view.logged.length === 0) {
    return null
  }
  const done = history.weeks.at(-1)?.sessions ?? 0
  const weeksTitle = `Séances par semaine, ${fmt(done)} sur ${plannedWords(history.target)} cette semaine`
  return h.details.class('renfo-fold').children(
    h.summary.children(
      h.h2('Historique'),
      h.span.class('muted').children(`${fmt(history.weeks.length)} semaines`)
    ),
    h.div.class('renfo-weeks').children(
      h.h3(weeksTitle),
      StackedColumns(h, {
        key: 'weeks',
        props: {
          columns: Arr.map(history.weeks, (week) => ({ key: week.week, values: [week.sessions] })),
          series: [{ key: 'sessions', label: 'Séances', color: 'var(--series-1)' }],
          unit: 'séances',
          digits: 0,
          title: weeksTitle,
        },
      })
    ),
    history.last !== null && LastWatch(h, history.last)
  )
}
