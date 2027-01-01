import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import type { DayView, Moment } from '../../day/day.ts'
import { CoachQueue } from '../coach/queue.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { OutingWeather } from '../weather/outing-weather.ts'

import { CheckInLink, CheckInSection, ComingTimes, isShown, isTimesAlone } from './check-in.ts'
import type { Arranged } from './check-in.ts'
import { DoseRow } from './dose-row.ts'
import {
  CoachWords,
  Greeting,
  Journal,
  PainQuestion,
  SayField,
  Status,
  UnwellButton,
} from './hello.ts'
import { LanternFigure } from './lantern.ts'
import { momentVerb } from './moment-look.ts'
import { dayOf, MomentMark } from './moments-list.ts'
import { figuresOf, goalsSaid, pastSaid } from './thread-words.ts'
import type { Figure } from './thread-words.ts'
import { MomentTick } from './tick.ts'

// The home page as a letter: the coach's words at the knot of now, with the one thing to do
// hanging from them; what is done folded above, what comes down a dotted thread below, what has
// no hour after it; at the end, or beside it from 1024px, a few quiet figures and the journal.

// « En retard », « pas fait », « fait »: what neither the hour in the margin nor the box says
const stateSaid = ({ clock, state, tick }: Moment) => {
  switch (state) {
    case 'late': {
      return 'en retard'
    }
    case 'missed': {
      return 'pas fait'
    }
    case 'done': {
      return clock === null && tick === null ? 'fait' : null
    }
    case 'now':
    case 'ahead': {
      return null
    }
  }
}

const Title = <M>(h: Html.H<M>, moment: Moment) =>
  moment.href === null
    ? h.span.class('thread-title').children(moment.title)
    : h.a.class('thread-title').attr('href', moment.href).children(moment.title)

// A moment on the thread: its hour in the margin, its mark on the thread, its words, its box
const Row = <M>(h: Html.H<M>, moment: Moment, today: string) => {
  const dosed = DoseRow(h, moment, today)
  if (dosed !== null) {
    return dosed
  }
  const state = stateSaid(moment)
  return h.li
    .key(moment.id)
    .class('thread-moment')
    .attrs({ 'data-state': moment.state, 'data-place': moment.place })
    .children(
      h.span.class('thread-dot').attr('aria-hidden', 'true'),
      h.span.class('thread-clock').children(moment.clock ?? ''),
      h.div
        .class('thread-main')
        .children(
          Title(h, moment),
          (moment.detail !== null || state !== null) &&
            h.small(
              state !== null && h.span.class('thread-state').children(state),
              state !== null && moment.detail !== null && ', ',
              moment.detail
            )
        ),
      MomentTick(h, moment, { today, look: 'box' })
    )
}

// The one button of now: the coach's action, else the box of what is now, else its page
const Act = <M>(h: Html.H<M>, view: DayView, now: ReadonlyArray<Moment>) => {
  const { action } = view.brief
  if (action !== null) {
    return h.a
      .class('cta')
      .attr('href', action.href)
      .children(action.label, Icon(h, 'arrow-right', 18))
  }
  const [first] = now
  if (first === undefined) {
    return null
  }
  if (first.tick !== null) {
    return MomentTick(h, first, { today: view.today, look: 'button' })
  }
  return (
    first.href !== null &&
    h.a.class('cta quiet').attr('href', first.href).children(momentVerb(first))
  )
}

// What is now, hanging from the letter with its button
const NowCard = <M>(h: Html.H<M>, view: DayView, now: ReadonlyArray<Moment>) => {
  const act = Act(h, view, now)
  if (now.length === 0) {
    return act !== null && act !== false && h.div.class('thread-act loose').children(act)
  }
  // The box stays on the moment's line when the button is not it
  const boxed = (index: number) => view.brief.action !== null || index > 0
  return h.div.class('card thread-act').children(
    Arr.map(now, (moment, index) =>
      h.div
        .key(moment.id)
        .class('thread-act-moment')
        .attr('data-place', moment.place)
        .children(
          MomentMark(h, moment, 20),
          h.div
            .class('thread-main')
            .children(Title(h, moment), moment.detail !== null && h.small(moment.detail)),
          boxed(index) && MomentTick(h, moment, { today: view.today, look: 'box' })
        )
    ),
    act
  )
}

// Now: the hour, the coach's letter, « Dis-moi », what to do. The connection, while nothing came
// from the watch, is its own button first: what is now keeps its own
const Now = <M>(h: Html.H<M>, page: Arranged, now: ReadonlyArray<Moment>) => {
  const { view } = page
  const { action } = view.brief
  const watch = action !== null && action.href === AppRoute.Garmin.href()
  return h.li
    .key('now')
    .class('thread-now')
    .children(
      h.span.class('thread-dot').attr('aria-hidden', 'true'),
      h.p
        .class('thread-when')
        .children(h.span('Maintenant'), h.span.class('thread-clock').children(view.clock)),
      view.brief.lines.length > 0 && CoachWords(h, view),
      PainQuestion(h, view),
      SayField(h, view),
      OutingWeather(h, { key: 'weather' }),
      CheckInSection(h, page, { times: isTimesAlone(page) }),
      watch && h.div.class('thread-act loose').children(Act(h, view, [])),
      NowCard(h, watch ? { ...view, brief: { ...view.brief, action: null } } : view, now)
    )
}

// What is behind, done or missed, on one line until it is asked for
const Past = <M>(h: Html.H<M>, view: DayView, past: ReadonlyArray<Moment>) =>
  h.li
    .key('done')
    .class('thread-fold')
    .children(
      h.span.class('thread-dot').attr('aria-hidden', 'true'),
      h.details
        .class('thread-done')
        .children(
          h.summary(
            pastSaid(
              Arr.filter(past, (moment) => moment.state === 'done').length,
              Arr.filter(past, (moment) => moment.state === 'missed').length,
              view.clock
            )
          ),
          h.ol.class('thread').children(Arr.map(past, (moment) => Row(h, moment, view.today)))
        )
    )

const FigureLink = <M>(h: Html.H<M>, figure: Figure) =>
  h.li
    .key(figure.key)
    .children(
      h.a
        .attr('href', figure.href)
        .children(
          h.span.class('thread-label').children(figure.label),
          h.span
            .class('thread-figure')
            .children(figure.value, figure.unit !== null && h.small(figure.unit)),
          figure.sub !== null && h.span.class('thread-sub').children(figure.sub)
        )
    )

export const HomeThread = <M>(h: Html.H<M>, page: Arranged) => {
  const { view, features, stage, asking } = page
  // Past midnight, nothing of the check-in's day is to come
  const title = view.check_in.day === view.today ? 'À venir' : 'Cette nuit'
  const times = isShown(stage) && !isTimesAlone(page) && ComingTimes(h, page, title)
  const { timed, free: all } = dayOf(view)
  const behind = (moment: Moment) => moment.state === 'done' || moment.state === 'missed'
  // A session missed is behind, with or without its hour
  const past = [
    ...Arr.filter(timed, behind),
    ...Arr.filter(all, (moment) => moment.state === 'missed'),
  ]
  const now = Arr.filter(timed, (moment) => moment.state === 'now')
  const coming = Arr.filter(timed, (moment) => !behind(moment) && moment.state !== 'now')
  const free = Arr.filter(all, (moment) => moment.state !== 'missed')
  const figures = figuresOf(view)
  const goals = features.includes('goals') ? goalsSaid(view.goals) : null
  return [
    h.div.class('thread-page').children(
      h.div.class('thread-column').children(
        h.header.class('hello').children(...Greeting(h, view), CheckInLink(h, page)),
        CoachQueue(h, { key: 'coach', props: { messages: view.coach } }),
        Status(h, view),
        LanternFigure(h, view.lantern),
        h.ol
          .class('thread')
          .attr('aria-label', 'Le fil du jour')
          .children(
            past.length > 0 && Past(h, view, past),
            Now(h, page, now),
            Arr.map(coming, (moment) => Row(h, moment, view.today))
          ),
        free.length > 0 &&
          h.section
            .class('thread-free')
            .children(
              h.h2('Quand tu veux'),
              h.ol.class('thread').children(Arr.map(free, (moment) => Row(h, moment, view.today)))
            ),
        timed.length + free.length === 0 &&
          !asking &&
          h.p
            .class('note thread-nothing')
            .children('Rien pour l’instant. Dis-moi ce que tu manges, bois ou dois retenir.'),
        UnwellButton(h, view)
      ),
      (times !== false || figures.length > 0 || goals !== null || view.notes.length > 0) &&
        h.aside
          .class('pane thread-pane')
          .attr('aria-label', 'Où tu en es')
          .children(
            times !== false && h.section.class('check-in-aside').children(h.h2(title), times),
            figures.length > 0 &&
              h.ul
                .class('thread-figures')
                .children(Arr.map(figures, (figure) => FigureLink(h, figure))),
            goals !== null &&
              h.a
                .class('thread-goals')
                .attr('href', AppRoute.Goals.href())
                .children(Icon(h, 'goal', 18), h.span(goals), Icon(h, 'chevron-right', 18)),
            Journal(h, view.notes, features.includes('body'))
          )
    ),
  ]
}
