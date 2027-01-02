import { Html } from 'effect/ui/html'

import { held, linkTo } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { NO_ANSWER, reasonOf } from '../rpc.ts'

// What the pages under /renfo share: their title, which takes the focus when a step shows, the ways
// back, and what a call that failed says

export const Title = Html.ref('Title', 'h1')

export const PageHead = <M>(
  h: Html.H<M>,
  // at: the step it is the title of, where a page has several; asks: a question, whose first answer takes
  // the focus in its place
  head: {
    readonly at?: string
    readonly title: string
    readonly lead: string
    readonly asks?: boolean
  }
) =>
  h.header
    .key(head.at ?? 'head')
    .class('page-head')
    .children(
      h.div(
        h.h1
          .ref(Title)
          .attrs({ tabindex: '-1', autofocus: head.asks === true ? undefined : '' })
          .children(head.title),
        h.p.class('lead').children(head.lead)
      )
    )

// The step before, the history's own
export const Back = <M>(h: Html.H<M>, words: string, pressed: M, pending = false) =>
  h.button
    .attrs({ type: 'button', 'aria-disabled': held(pending) })
    .class('game-link')
    .on('click', pressed)
    .children(Icon(h, 'arrow-left', 18), words)

export const ToRenfo = <M>(h: Html.H<M>, words = 'Retour au renfo') =>
  h.a
    .class('game-link')
    .attr('href', AppRoute.Strength.href())
    .children(Icon(h, 'arrow-left', 18), words)

// What there is to know, with its sign; said, when something went wrong
export const Note = <M>(h: Html.H<M>, icon: IconName, words: string, alert = false) =>
  h.p
    .key(words)
    .class('gym-note')
    .attr('role', alert ? 'alert' : undefined)
    .children(Icon(h, icon, 18), words)

// A row that leads further (.choices), held while a write is under way
export const RowLink = <M>(
  h: Html.H<M>,
  row: { readonly href: string; readonly title: string; readonly about: string },
  pending = false
) =>
  h.a
    .attrs(linkTo(row.href, pending))
    .children(h.span(row.title, h.small(row.about)), Icon(h, 'chevron-right', 18))

// Why the server said no, in its own words when it gave some: a 500 gives none
export const whyOf = (error: unknown) => reasonOf(error) ?? NO_ANSWER
