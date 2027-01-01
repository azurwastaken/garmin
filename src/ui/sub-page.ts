import { Schema } from 'effect'
import { UiSchema } from 'effect/ui'
import type { Renderer } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { ErrorLine, held } from './goals/parts.ts'
import { Icon } from './kit/icons.ts'
import type { IconName } from './kit/icons.ts'

// A page opened from another, the lines that lead there, and the form on it: a field, what became of what it
// sends, how it ends; then what the page it goes back to says of it

// The page it is under
export interface Home {
  readonly href: string
  readonly name: string
}

// Its title, and what it is about
export const PageHead = <M>(h: Html.H<M>, title: string, lead: string | null) =>
  h.header
    .key('head')
    .class('page-head')
    .children(h.div(h.h1(title), lead !== null && h.p.class('lead').children(lead)))

// An address with nothing left to show, and the way back
export const Nowhere = <M>(
  h: Html.H<M>,
  {
    title,
    lead,
    home,
  }: { readonly title: string; readonly lead: string | null; readonly home: Home }
) => [
  h.a
    .key('back')
    .class('back')
    .attr('href', home.href)
    .children(Icon(h, 'chevron-left', 20), home.name),
  PageHead(h, title, lead),
]

// Words of a card that lead to another page, after their mark
export const PlateLink = <M>(
  h: Html.H<M>,
  { href, icon, words }: { readonly href: string; readonly icon: IconName; readonly words: string }
) =>
  h.a
    .class('plate-link')
    .attr('href', href)
    .children(Icon(h, icon, 18), words)

// A line of a list that leads to a page: its name, and under it what is there
export const PlateRow = <M>(
  h: Html.H<M>,
  { href, name, words }: { readonly href: string; readonly name: string; readonly words: string },
  icon: IconName = 'chevron-right'
) =>
  h.li.children(
    h.a.attr('href', href).children(h.span(name, ' ', h.small(words)), Icon(h, icon, 18))
  )

// What became of what a form sends: nothing yet, on its way until the next page shows, or refused
export const SentJson = UiSchema.TaggedEnum({
  Typing: {},
  Sending: {},
  Refused: { words: Schema.String },
})

export const FormField = <M>(
  h: Html.H<M>,
  field: {
    readonly label: string
    readonly value: string
    readonly ref: Renderer.Ref<HTMLInputElement>
    readonly attrs: Readonly<Record<string, string>>
    readonly isHeld: boolean
    readonly isWrong: boolean
    readonly typed: (value: string) => M
  }
) =>
  h.label.class('dose-field').children(
    field.label,
    h.input
      .ref(field.ref)
      .attrs({
        // What the browser puts back once the page is alive, nobody hears
        autocomplete: 'off',
        ...field.attrs,
        readonly: field.isHeld ? '' : undefined,
        'aria-invalid': field.isWrong ? 'true' : undefined,
      })
      .value(field.value)
      .on('input', ({ value }) => field.typed(value))
  )

// The button a form is sent by
export const FormSend = Html.ref('FormSend', 'button')

// How a form ends: what is wrong, its button, the way back
export const FormEnd = <M>(
  h: Html.H<M>,
  end: {
    readonly words: string
    readonly icon: IconName
    readonly isHeld: boolean
    readonly error: string | null
    readonly left: M
  }
) => [
  ErrorLine(h, end.error),
  h.div
    .key('end')
    .class('plate-actions')
    .children(
      h.button
        .ref(FormSend)
        .attrs({ type: 'submit', 'aria-disabled': held(end.isHeld) })
        .class('primary small')
        .children(Icon(h, end.icon, 18), end.words),
      h.button
        .attrs({ type: 'button', 'aria-disabled': held(end.isHeld) })
        .class('link')
        .on('click', end.left)
        .children(Icon(h, 'arrow-left', 18), 'Annuler')
    ),
]

// What was just done, said under the page's head: the router gives it the focus, so that it is read
export const Done = <M>(h: Html.H<M>, words: string) =>
  h.p
    .key('done')
    .class('plate-done')
    .attrs({ role: 'status', tabindex: '-1', autofocus: '' })
    .children(Icon(h, 'circle-check', 18), words)
