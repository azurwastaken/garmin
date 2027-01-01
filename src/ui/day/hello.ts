import { Array as Arr, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import type { DayView, Part, Span } from '../../day/day.ts'
import { dayLabel, longDay, unbroken } from '../../format.ts'
import { StatusLine, statusKey, Unwell } from '../home/status-line.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

import { CheckInLink } from './check-in.ts'
import type { Arranged } from './check-in.ts'
import { PainAskCard } from './pain-ask.ts'

// What every arrangement of the home page says first, the day and the coach's words, and last, the
// journal.

// A line of the brief, its figures the way to their pages and kept with their unit
const Words = <M>(h: Html.H<M>, spans: ReadonlyArray<Span>) =>
  Arr.map(spans, (span) =>
    typeof span === 'string'
      ? unbroken(span)
      : h.a.attr('href', span.href).children(unbroken(span.text))
  )

// The day and the hello, the page's title
export const Greeting = <M>(h: Html.H<M>, view: DayView) => [
  h.p.class('kicker').children(Str.capitalize(longDay(view.today))),
  h.h1(view.brief.hello),
]

// The brief as one paragraph
export const CoachWords = <M>(h: Html.H<M>, view: DayView) =>
  h.p
    .class('coach-words')
    .children(
      Arr.map(view.brief.lines, (line, index) =>
        h.span.key(String(index)).children(index > 0 && ' ', Words(h, line))
      )
    )

// What « Dis-moi » asks for at this part of the day, short enough for a phone's field, whole
const SAY_WORDS: Record<Part, string> = {
  morning: 'Dis-moi un repas, une douleur…',
  afternoon: 'Dis-moi ce que tu as mangé…',
  evening: 'Dis-moi à quoi penser demain…',
  night: 'Dis-moi ce que tu veux retenir…',
}

// « Dis-moi » under the coach's words: a field that is a button, it opens the sheet (ui/say), which
// takes a text or a photo. From 1200px the sidebar has its own (styles/home.css)
export const SayField = <M>(h: Html.H<M>, view: DayView) =>
  h.button
    .class('home-say')
    .attrs({ type: 'button', popovertarget: 'say', 'aria-keyshortcuts': '/ Control+K' })
    .children(h.span(SAY_WORDS[view.part]), Icon(h, 'camera', 20))

// After a session run with a pain, the coach's question (pain-ask.ts)
export const PainQuestion = <M>(h: Html.H<M>, view: DayView) =>
  view.ask_pain !== null &&
  PainAskCard(h, { key: `pain ${view.ask_pain.key}`, props: { ask: view.ask_pain } })

// Ill, injured, away: said, and ended from here
export const Status = <M>(h: Html.H<M>, view: DayView) =>
  view.status !== null &&
  StatusLine(h, {
    key: statusKey(view.status),
    props: { status: view.status, today: view.today },
  })

// « Je ne me sens pas bien », in every arrangement, while no status is said
export const UnwellButton = <M>(h: Html.H<M>, view: DayView) =>
  view.status === null && Unwell(h, { key: `unwell ${view.today}`, props: { today: view.today } })

export const Hello = <M>(h: Html.H<M>, { view, stage }: Pick<Arranged, 'view' | 'stage'>) => [
  h.header.class('hello').children(Greeting(h, view)),
  h.div
    .class('coach')
    .children(
      CoachWords(h, view),
      PainQuestion(h, view),
      SayField(h, view),
      CheckInLink(h, { view, stage }),
      Status(h, view)
    ),
]

// What was noted in the last two weeks, folded
export const Journal = <M>(h: Html.H<M>, notes: DayView['notes'], body: boolean) =>
  notes.length > 0 &&
  h.details
    .class('card journal')
    .children(
      h.summary('Ton journal des 14 derniers jours'),
      h.ul
        .class('lines')
        .children(
          Arr.map(notes, (note) =>
            h.li
              .key(note.time)
              .children(
                h.span.class('when').children(dayLabel(note.day)),
                h.span
                  .class('line-main')
                  .children(
                    note.text,
                    note.where !== null &&
                      h.small(
                        body
                          ? h.a.attr('href', AppRoute.Body.href()).children(note.where)
                          : note.where
                      )
                  )
              )
          )
        )
    )
