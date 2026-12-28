import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { WeekView } from '../../api/views.ts'
import { METHOD } from '../../coach/week.ts'
import type {
  Change,
  Figure,
  GoalFigure,
  SessionState,
  WeekDay,
  WeekSession,
} from '../../coach/week.ts'
import { addDays } from '../../days.ts'
import { longDay, sessionName, shortDate, unbroken, withYear } from '../../format.ts'
import { StackedColumns } from '../charts/stacked-columns.ts'
import { MoveForm } from '../coach/move-form.ts'
import { FIGURES, dayParts, heroOf, sessionFigures, weekSpan } from '../coach/week-words.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetWeek } from '../queries/get-week.ts'
import { AppRoute } from '../routes.ts'

// « Semaine », the coach's page, what a coach shows an athlete on a Sunday evening: what the week
// means (the coach's sentences) and its hours against the usual, then the drawing, its seven days
// with each session a block whose height is its length and whose look is its state, then the one
// thing to change next week, the other figures against the usual, and twelve weeks of volume, each
// column its week. coach/week.ts computes it all; the page only writes it.

const TITLE = 'Semaine'

const STATE_LABEL: Record<SessionState, string> = {
  done: 'Faite',
  planned: 'Prévue',
  missed: 'Manquée',
  extra: 'En plus',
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

// The dates, and the weeks around by two chevrons while there are some (a dead one keeps the other
// in its place)
const WeekNav = <M>(h: Html.H<M>, view: WeekView) => {
  const step = (to: string | null, rel: 'prev' | 'next') => {
    const icon = Icon(h, rel === 'prev' ? 'chevron-left' : 'chevron-right', 22)
    if (view.previous === null && view.next === null) {
      return null
    }
    return to === null
      ? h.span.key(rel).class('icon-button', 'off').attr('aria-hidden', 'true').children(icon)
      : h.a
          .key(rel)
          .class('icon-button')
          .attrs({
            href: weekHref(to),
            rel,
            'aria-label': rel === 'prev' ? 'Semaine précédente' : 'Semaine suivante',
          })
          .children(icon)
  }
  return h.nav
    .class('kicker', 'week-nav')
    .attr('aria-label', 'Semaines')
    .children(
      h.span.class('week-dates').children(weekSpan(view.week, view.today)),
      step(view.previous, 'prev'),
      step(view.next, 'next')
    )
}

const Hero = <M>(h: Html.H<M>, view: WeekView) => {
  const hero = heroOf(view)
  return (
    hero !== null &&
    h.div
      .class('week-hero')
      .children(
        h.p.class('week-hero-label').children(hero.label),
        h.p.class('hero').children(hero.value),
        hero.against !== null && h.p.class('sub').children(hero.against)
      )
  )
}

// The session's name, a link to the activity that did it or to today's strength session
const SessionName = <M>(h: Html.H<M>, session: WeekSession) => {
  const name = unbroken(sessionName(session.name))
  if (session.activity !== null) {
    return h.a
      .class('week-session-name')
      .attr('href', AppRoute.Activity.href({ params: { id: String(session.activity) } }))
      .children(name)
  }
  if (session.player !== null) {
    return h.a.class('week-session-name').attr('href', session.player).children(name)
  }
  return h.span.class('week-session-name').children(name)
}

const Session = <M>(
  h: Html.H<M>,
  session: WeekSession,
  day: string,
  moveDays: ReadonlyArray<string>
) => {
  const days = Arr.filter(moveDays, (other) => other !== day)
  const figures = sessionFigures(session)
  return (
    h.li
      .key(session.key)
      .class('session')
      .attr('data-state', session.state)
      // Its length draws its height: the sheet reads it
      .style({ '--minutes': String(Math.min(session.minutes ?? 30, 180)) })
      .children(
        h.span.class('session-state').children(STATE_LABEL[session.state]),
        SessionName(h, session),
        figures.length > 0 &&
          h.span
            .class('week-session-figures')
            .children(Arr.map(figures, (figure) => h.span.key(figure).children(figure))),
        session.state === 'planned' &&
          session.schedule !== null &&
          days.length > 0 &&
          MoveForm(h, {
            key: `move:${session.key}`,
            props: { schedule: session.schedule, name: session.name, from: day, days },
          })
      )
  )
}

const Day = <M>(h: Html.H<M>, day: WeekDay, view: WeekView) => {
  const { name, date } = dayParts(day.day)
  return h.li
    .key(day.day)
    .class('week-day', day.today && 'today')
    .attr('aria-current', day.today ? 'date' : undefined)
    .children(
      h.h3
        .class('week-day-head')
        .attr('aria-label', day.today ? `Aujourd’hui, ${longDay(day.day)}` : longDay(day.day))
        .children(
          h.span.class('week-day-name').children(day.today ? 'Aujourd’hui' : name),
          h.span.class('week-day-date').children(date)
        ),
      h.div
        .class('week-day-body')
        .children(
          day.decision !== null && h.p.class('week-decision').children(unbroken(day.decision)),
          day.sessions.length === 0
            ? h.p.class('week-rest').children(day.day < view.today ? 'Repos' : 'Rien de prévu')
            : h.ul
                .class('week-sessions')
                .children(
                  Arr.map(day.sessions, (session) => Session(h, session, day.day, view.move_days))
                )
        )
    )
}

const changeLink = (link: NonNullable<Change['link']>, week: string) => {
  switch (link) {
    case 'next': {
      return { label: 'Voir la semaine prochaine', href: weekHref(addDays(week, 7)) }
    }
    case 'sleep': {
      return { label: 'Voir tes nuits', href: AppRoute.Sleep.href() }
    }
    case 'strength': {
      return { label: 'Ouvrir le renfo', href: AppRoute.Strength.href() }
    }
    case 'food': {
      return { label: 'Voir tes repas', href: AppRoute.Food.href() }
    }
    default: {
      return { label: 'Voir l’objectif', href: AppRoute.Goals.href({ search: link }) }
    }
  }
}

const ChangeLink = <M>(h: Html.H<M>, link: NonNullable<Change['link']>, week: string) => {
  const { label, href } = changeLink(link, week)
  return h.a
    .class('cta')
    .attr('href', href)
    .children(label, Icon(h, 'arrow-right', 18))
}

const ChangeCard = <M>(h: Html.H<M>, change: Change, week: string) =>
  h.section
    .class('change', 'card', 'tinted')
    .children(
      h.h2(change.kind === 'go_on' ? 'La semaine prochaine' : 'À changer la semaine prochaine'),
      h.p.class('change-text').children(unbroken(change.text)),
      h.p.class('note').children(unbroken(change.why)),
      change.link !== null && ChangeLink(h, change.link, week)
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

const GoalFigureItem = <M>(h: Html.H<M>, { name, value, word }: GoalFigure, index: number) =>
  h.li
    .key(`goal ${index}`)
    .class('figure')
    .children(
      h.span.class('figure-name').children(name),
      h.strong.class('figure-value').children(value),
      h.span.class('figure-word').children(word)
    )

// A goal's figure is held against no other week
const figuresTitle = ({ reference_weeks: weeks, goal_figures }: WeekView) => {
  if (weeks === 0 || goal_figures.length > 0) {
    return 'Les chiffres de la semaine'
  }
  return weeks === 1 ? 'Face à la semaine d’avant' : `Face aux ${weeks} semaines d’avant`
}

// The figures but the hours, which the hero shows; none for a week to come, nothing is measured
const Figures = <M>(h: Html.H<M>, view: WeekView) =>
  view.when !== 'future' &&
  h.section.class('week-figures').children(
    h.h2(figuresTitle(view)),
    view.when === 'current' &&
      h.p.class('sub').children('La semaine est en cours, ses chiffres montent jusqu’à dimanche.'),
    h.ul.children(
      Arr.map(
        Arr.filter(view.figures, (figure) => figure.key !== 'hours'),
        (figure) => FigureItem(h, figure)
      ),
      Arr.map(view.goal_figures, (figure, index) => GoalFigureItem(h, figure, index))
    )
  )

const Volume = <M>(h: Html.H<M>, view: WeekView) =>
  h.section.class('week-volume').children(
    h.h2('Douze semaines'),
    h.p.class('sub').children('Heures en mouvement par sport. Chaque colonne ouvre sa semaine.'),
    StackedColumns(h, {
      key: 'volume',
      props: {
        columns: Arr.map(view.volume, (week) => ({
          key: week.week,
          values: [week.run_h, week.bike_h, week.other_h],
          ...(week.week === view.week ? {} : { href: weekHref(week.week) }),
        })),
        series: WEEK_SERIES,
        unit: 'h',
        title: 'Heures en mouvement par semaine et par sport',
        lit: view.week,
        height: 200,
      },
    })
  )

const Method = <M>(h: Html.H<M>) =>
  h.div.class('card', 'folds', 'week-method').children(
    h.details.children(
      h.summary('Comment c’est calculé'),
      Arr.map(METHOD, (sentence, index) => h.p.key(String(index)).children(sentence))
    )
  )

const WeekHead = <M>(h: Html.H<M>, view: WeekView) =>
  h.header.class('page-head').children(
    h.div.children(
      WeekNav(h, view),
      h.h1(titleOf(view)),
      // Empty, the box under it says what comes
      !view.empty &&
        view.says.length > 0 &&
        h.p.class('lead').children(unbroken(Arr.join(view.says, ' ')))
    ),
    !view.empty && Hero(h, view)
  )

// Nothing measured nor planned: what comes here, and the one thing to do
const Empty = <M>(h: Html.H<M>, view: WeekView) =>
  h.div
    .class('empty')
    .children(
      view.when === 'current'
        ? [
            h.p
              .key('what')
              .children(
                'Ta semaine se dessine ici dès que ta montre envoie une séance ou une nuit.'
              ),
            h.a
              .key('do')
              .class('cta')
              .attr('href', AppRoute.Garmin.href())
              .children('Connecter Garmin'),
          ]
        : [
            h.p.key('what').children('Rien n’est enregistré pour cette semaine-là.'),
            h.a
              .key('do')
              .class('cta', 'quiet')
              .attr('href', AppRoute.Week.href())
              .children('Revenir à cette semaine'),
          ]
    )

const Loaded = <M>(h: Html.H<M>, view: WeekView) =>
  view.empty
    ? [WeekHead(h, view), Empty(h, view)]
    : [
        WeekHead(h, view),
        h.section
          .class('week-days')
          .attr('aria-labelledby', 'week-days-title')
          .children(
            h.h2.class('sr-only').attr('id', 'week-days-title').children('Les sept jours'),
            h.ol.children(Arr.map(view.days, (day) => Day(h, day, view)))
          ),
        h.div
          .class('week-next')
          .children(
            view.change !== null && ChangeCard(h, view.change, view.week),
            Figures(h, view)
          ),
        Volume(h, view),
        Method(h),
      ]

export const WeekPage = Html.component({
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
    h.main(
      Option.isNone(AsyncResult.value(h.queries.week)) && TitleAlone(h, TITLE),
      lastRead(h, h.queries.week, 'La semaine ne se charge pas.', (view) => Loaded(h, view))
    ),
})
