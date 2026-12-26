import { Array as Arr, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { dayLabel, fmt, longDay } from '../../../format.ts'
import type { LastSession } from '../../../strength/history.ts'
import type { LoggedView, StrengthView } from '../../../strength/strength.ts'
import { StackedColumns } from '../../charts/stacked-columns.ts'
import { Icon } from '../../kit/icons.ts'

import { capitalized } from './words.ts'

// The sessions done, folded: a week's count against the target over twelve weeks, the watch's last
// session in full, the logbook of the sessions followed here, each removable

// What the page holds of a session being removed from the logbook
export interface LogbookState<M> {
  // The session whose removal is under way, by its time
  readonly busy: string | null
  readonly failed: boolean
  readonly onDelete: (time: string) => M | undefined
}

const Logbook = <M>(h: Html.H<M>, logged: ReadonlyArray<LoggedView>, state: LogbookState<M>) =>
  h.div.class('renfo-logbook').children(
    h.h3('Carnet'),
    h.p.class('note').children('Les séances suivies ici, série par série.'),
    h.ul.class('lines').children(
      Arr.map(logged, (session) =>
        h.li.key(session.time).children(
          h.div.class('line-main').children(
            h.strong(`${capitalized(dayLabel(session.day))}, ${session.title}`),
            h.small(
              `${fmt(session.minutes)} min${session.volume_kg > 0 ? ` · ${fmt(session.volume_kg)} kg soulevés` : ''}`
            ),
            // A fixed list: an exercise may come back later in the session
            h.ul
              .class('renfo-sets')
              .children(
                Arr.map(session.exercises, (exercise) =>
                  h.li(h.span(exercise.name), ' ', h.span.class('muted').children(exercise.summary))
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

// A set in words: "10 × 22,5 kg", "30 s", held together by no-break spaces (a line breaks
// between two sets, never inside one)
const setLabel = (set: LastSession['exercises'][number]['sets'][number]) => {
  const label = pipe(
    [
      set.reps === null ? null : `${set.reps}`,
      set.weight_kg === null ? null : `${fmt(set.weight_kg, 1)}\u00A0kg`,
      set.reps === null && set.duration_s !== null ? `${fmt(set.duration_s)}\u00A0s` : null,
    ],
    Arr.filter((part) => part !== null),
    Arr.join('\u00A0×\u00A0')
  )
  return label === '' ? '–' : label
}

const LastWatch = <M>(h: Html.H<M>, last: LastSession) =>
  h.div.class('renfo-last').children(
    h.h3(`Dernière séance sur la montre, ${longDay(last.activity.day)}`),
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
        h.li(
          h.span.class('line-main').children(exercise.name),
          h.span.class('line-side').children(
            pipe(
              exercise.sets,
              Arr.map((set) => setLabel(set)),
              Arr.join(' · ')
            )
          )
        )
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
  const weeksTitle = `Séances par semaine, objectif ${history.target}`
  return h.details.class('card renfo-fold').children(
    h.summary
      .class('renfo-fold-head')
      .children(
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
