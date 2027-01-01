import { Array as Arr, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import { dayLabel, fmt, longDay, unbroken } from '../../../format.ts'
import type { LastSession } from '../../../strength/history.ts'
import type { LoggedView, StrengthView } from '../../../strength/strength.ts'
import { StackedColumns } from '../../charts/stacked-columns.ts'
import { Icon } from '../../kit/icons.ts'

import { plannedWords } from './words.ts'

// The sessions done, folded: a week's count against the target over twelve weeks, the watch's last
// session in full, the logbook of the sessions followed here, each removable

// What the page holds of a session being removed from the logbook
export interface LogbookState<M> {
  // The session whose removal is under way, by its time
  readonly busy: string | null
  readonly failed: boolean
  readonly onDelete: (time: string) => M | undefined
}

// « 41 min · 720 kg soulevés », each when there is one
const factsOf = ({ minutes, volume_kg }: LoggedView) =>
  Arr.join(
    [
      ...(minutes === null ? [] : [`${fmt(minutes)} min`]),
      ...(volume_kg > 0 ? [`${fmt(volume_kg)} kg soulevés`] : []),
    ],
    ' · '
  )

const Logbook = <M>(h: Html.H<M>, logged: ReadonlyArray<LoggedView>, state: LogbookState<M>) =>
  h.div.class('renfo-logbook').children(
    h.h3('Carnet'),
    h.p.class('note').children('Les séances suivies ici, série par série.'),
    h.ul.class('lines').children(
      Arr.map(logged, (session) =>
        h.li.key(session.time).children(
          h.div.class('line-main').children(
            h.strong(`${Str.capitalize(dayLabel(session.day))}, ${session.title}`),
            h.small(factsOf(session)),
            // A fixed list: an exercise may come back later in the session
            h.ul
              .class('renfo-sets')
              .children(
                Arr.map(session.exercises, (exercise) =>
                  h.li(
                    h.span(exercise.name),
                    ' ',
                    h.span.class('muted').children(unbroken(exercise.summary))
                  )
                )
              )
          ),
          h.button
            .attr('type', 'button')
            .class('icon-button')
            .on('click', () => state.onDelete(session.time))
            .disabled(state.busy === session.time)
            .attr('aria-label', `Supprimer la séance du ${dayLabel(session.day)}`)
            .children(Icon(h, 'trash-2', 18))
        )
      )
    ),
    state.failed &&
      h.p
        .class('error')
        .attr('role', 'alert')
        .children('La séance n’a pas été supprimée, réessaie.')
  )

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

export const HistorySection = <M>(
  h: Html.H<M>,
  options: { readonly view: StrengthView; readonly logbook: LogbookState<M> }
) => {
  const { view } = options
  const { history } = view
  if (history.total === 0 && view.logged.length === 0) {
    return null
  }
  const done = history.weeks.at(-1)?.sessions ?? 0
  const weeksTitle = `Séances par semaine, ${fmt(done)} sur ${plannedWords(history.target)} cette semaine`
  return h.details.class('renfo-fold').children(
    h.summary.children(
      h.h2('Historique'),
      h.span
        .class('muted')
        .children(
          `${fmt(history.weeks.length)} semaines${view.logged.length > 0 ? ' et le carnet' : ''}`
        )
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
    view.logged.length > 0 && Logbook(h, view.logged, options.logbook),
    history.last !== null && LastWatch(h, history.last)
  )
}
