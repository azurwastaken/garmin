import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { WeekView } from '../../api/views.ts'
import type {
  Change,
  Figure,
  FigureKey,
  SessionState,
  WeekDay,
  WeekSession,
} from '../../coach/week.ts'
import { addDays } from '../../days.ts'
import { dayLabel, fmt, hours, shortDate, withYear } from '../../format.ts'
import { StackedColumns } from '../charts/stacked-columns.ts'
import { MoveForm } from '../coach/move-form.ts'
import { lastRead } from '../last-read.ts'
import { GetWeek } from '../queries/get-week.ts'
import { AppRoute } from '../routes.ts'

// « Semaine », the coach's page: what the week says first, then its seven days (each planned
// session against what was done, a session to come movable), its figures against the weeks
// before, the one thing to change next week, and twelve weeks of volume, each column its week.
// coach/week.ts computes it all; the page only writes it.

const TITLE = 'Semaine'

const STATE_LABEL: Record<SessionState, string> = {
  done: 'Faite',
  planned: 'Prévue',
  missed: 'Manquée',
  extra: 'En plus',
}

// Each figure's name and how its value is written
const FIGURES: Record<
  FigureKey,
  { readonly name: string; readonly write: (value: number) => string }
> = {
  hours: { name: 'Heures', write: (value) => hours(value * 3600) },
  distance: { name: 'Distance à pied', write: (value) => `${fmt(value, 1)} km` },
  load: { name: 'Charge', write: (value) => fmt(value) },
  ascent: { name: 'D+', write: (value) => `${fmt(value)} m` },
  nights: { name: 'Nuits', write: (value) => hours(value * 3600) },
}

const WEEK_SERIES = [
  { key: 'run', label: 'Course', color: 'var(--series-1)' },
  { key: 'bike', label: 'Vélo', color: 'var(--series-2)' },
  { key: 'other', label: 'Autre', color: 'var(--series-3)' },
]

const weekHref = (week: string) => AppRoute.Week.href({ search: { week } })

const titleOf = (view: WeekView) =>
  view.when === 'current'
    ? 'Cette semaine'
    : `Semaine du ${withYear(shortDate, view.week, view.today)}`

// ← and →, to the weeks around while there are some
const WeekNav = <M>(h: Html.H<M>, view: WeekView) =>
  h.nav
    .class('week-nav')
    .attr('aria-label', 'Semaines')
    .children(
      view.previous !== null &&
        h.a
          .key('previous')
          .attrs({ href: weekHref(view.previous), rel: 'prev', 'aria-label': 'Semaine précédente' })
          .children('←'),
      view.next !== null &&
        h.a
          .key('next')
          .attrs({ href: weekHref(view.next), rel: 'next', 'aria-label': 'Semaine suivante' })
          .children('→')
    )

const sessionFigures = (session: WeekSession) =>
  Arr.join(
    [
      ...(session.minutes === null ? [] : [`${fmt(session.minutes)} min`]),
      ...(session.km === null || session.km === 0 ? [] : [`${fmt(session.km, 1)} km`]),
      ...(session.load === null ? [] : [`charge ${fmt(session.load)}`]),
    ],
    ' · '
  )

// The session's name, a link to the activity that did it or to today's strength session
const SessionName = <M>(h: Html.H<M>, session: WeekSession) => {
  if (session.activity !== null) {
    return h.a
      .attr('href', AppRoute.Activity.href({ params: { id: String(session.activity) } }))
      .children(session.name)
  }
  if (session.player !== null) {
    return h.a
      .attr(
        'href',
        AppRoute.StrengthSession.href({
          search: { source: 'program', id: session.player, variant: 'gym' },
        })
      )
      .children(session.name)
  }
  return h.span(session.name)
}

const Session = <M>(
  h: Html.H<M>,
  session: WeekSession,
  day: string,
  moveDays: ReadonlyArray<string>
) => {
  const days = Arr.filter(moveDays, (other) => other !== day)
  const figures = sessionFigures(session)
  return h.li
    .key(session.key)
    .class('session')
    .attr('data-state', session.state)
    .children(
      h.span.class('session-state').children(STATE_LABEL[session.state]),
      SessionName(h, session),
      figures !== '' && h.span.class('session-figures').children(figures),
      session.state === 'planned' &&
        session.schedule !== null &&
        days.length > 0 &&
        MoveForm(h, {
          key: `move:${session.key}`,
          props: { schedule: session.schedule, name: session.name, from: day, days },
        })
    )
}

const Day = <M>(h: Html.H<M>, day: WeekDay, view: WeekView) =>
  h.li
    .key(day.day)
    .class('week-day', day.today && 'today')
    .attr('aria-current', day.today ? 'date' : undefined)
    .children(
      h.h3(day.today ? `Aujourd’hui, ${dayLabel(day.day)}` : dayLabel(day.day)),
      day.decision !== null && h.p.class('week-decision').children(day.decision),
      day.sessions.length === 0
        ? h.p.class('note').children(day.day < view.today ? 'Repos' : 'Rien de prévu')
        : h.ul(Arr.map(day.sessions, (session) => Session(h, session, day.day, view.move_days)))
    )

const FigureItem = <M>(h: Html.H<M>, figure: Figure) => {
  const { name, write } = FIGURES[figure.key]
  return h.li
    .key(figure.key)
    .class('figure')
    .children(
      h.span.class('figure-name').children(name),
      h.strong.class('figure-value').children(figure.value === null ? '–' : write(figure.value)),
      figure.reference !== null &&
        h.span.class('figure-reference').children(`moyenne ${write(figure.reference)}`),
      h.span.class('figure-word').children(figure.word)
    )
}

const figuresTitle = (weeks: number) => {
  if (weeks === 0) {
    return 'Les chiffres de la semaine'
  }
  return weeks === 1 ? 'Face à la semaine d’avant' : `Face aux ${weeks} semaines d’avant`
}

const CHANGE_LINK: Record<
  NonNullable<Change['link']>,
  { readonly label: string; readonly href: (week: string) => string }
> = {
  next: { label: 'La semaine prochaine →', href: (week) => weekHref(addDays(week, 7)) },
  sleep: { label: 'Ton sommeil →', href: () => AppRoute.Sleep.href() },
  strength: { label: 'Le renfo →', href: () => AppRoute.Strength.href() },
  food: { label: 'Tes repas →', href: () => AppRoute.Food.href() },
}

const ChangeSection = <M>(h: Html.H<M>, change: Change, week: string) =>
  h.section
    .class('change')
    .children(
      h.h2(change.kind === 'go_on' ? 'La semaine prochaine' : 'À changer la semaine prochaine'),
      h.p(h.strong(change.text)),
      h.p.class('note').children(change.why),
      change.link !== null &&
        h.a
          .attr('href', CHANGE_LINK[change.link].href(week))
          .children(CHANGE_LINK[change.link].label)
    )

const Volume = <M>(h: Html.H<M>, view: WeekView) =>
  h.section.class('week-volume').children(
    h.h2('Douze semaines'),
    h.p.class('sub').children('Heures en mouvement par sport. Chaque colonne mène à sa semaine.'),
    StackedColumns(h, {
      key: 'volume',
      props: {
        columns: Arr.map(view.volume, (week) => ({
          key: week.week,
          values: [week.run_h, week.bike_h, week.other_h],
          href: weekHref(week.week),
        })),
        series: WEEK_SERIES,
        unit: 'h',
        title: 'Heures en mouvement par semaine et par sport',
      },
    })
  )

const Loaded = <M>(h: Html.H<M>, view: WeekView) => [
  h.header
    .class('page-head')
    .children(
      h.h1(titleOf(view)),
      h.p
        .class('sub')
        .children(`Du ${shortDate(view.week)} au ${shortDate(addDays(view.week, 6))}`),
      WeekNav(h, view)
    ),
  h.div
    .class('coach')
    .children(Arr.map(view.says, (sentence, index) => h.p.key(String(index)).children(sentence))),
  h.section
    .class('week-days')
    .children(h.h2('Les sept jours'), h.ol(Arr.map(view.days, (day) => Day(h, day, view)))),
  h.section
    .class('figures')
    .children(
      h.h2(figuresTitle(view.reference_weeks)),
      h.ul(Arr.map(view.figures, (figure) => FigureItem(h, figure)))
    ),
  view.change !== null && ChangeSection(h, view.change, view.week),
  Volume(h, view),
]

const WeekPageNoDeps = Html.component({
  name: 'WeekPage',
  props: Schema.Struct({ route: AppRoute.subset(['Week']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    week: {
      query: GetWeek,
      args: ({ props }) => {
        const { week } = props.route.search
        return week === undefined ? {} : { week }
      },
    },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  // The heading is the view's, with the week's dates: before the first read, the title alone
  view: (h) =>
    h.main.class('page', 'coach-page').children(
      Option.isNone(AsyncResult.value(h.queries.week)) && h.h1(TITLE),
      lastRead(h, h.queries.week, 'La semaine ne se charge pas.', (view) => Loaded(h, view))
    ),
})

export const WeekPage = WeekPageNoDeps.pipe(Component.provide(GetWeek.layer))
