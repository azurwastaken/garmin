import { Html } from 'effect/ui/html'

import { held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

// What the pages under /renfo share: their title, which takes the focus when a step shows, and the
// ways back

export const Title = Html.ref('Title', 'h1')

export const PageHead = <M>(
  h: Html.H<M>,
  // at: the step it is the title of, where a page has several
  head: { readonly at?: string; readonly title: string; readonly lead: string }
) =>
  h.header
    .key(head.at ?? 'head')
    .class('page-head')
    .children(
      h.div(
        h.h1.ref(Title).attrs({ tabindex: '-1', autofocus: '' }).children(head.title),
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
