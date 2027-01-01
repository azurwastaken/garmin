import { UiSchema } from 'effect/ui'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'

import type { Shortened } from './words.ts'

// The small parts the goals' components share (styles/dose.css).

// Held while a write is under way, yet able to take the focus
export const held = (pending: boolean): 'true' | undefined => (pending ? 'true' : undefined)
// The same of a link: one that leads nowhere meanwhile, and still says what it is
export const linkTo = (href: string, pending: boolean) => ({
  href: pending ? undefined : href,
  role: pending ? ('link' as const) : undefined,
  'aria-disabled': held(pending),
})

// A write's failure, beside its control
export const ErrorLine = <M>(h: Html.H<M>, error: string | null) =>
  error !== null && h.p.key('error').class('error').attr('role', 'alert').children(error)

// Words that may be cut short, whole to a screen reader
export const Words = <M>(h: Html.H<M>, words: string | Shortened) =>
  typeof words === 'string'
    ? words
    : [
        h.span.attr('aria-hidden', 'true').children(words.shown),
        h.span.class('sr-only').children(words.said),
      ]

interface Head {
  readonly icon: IconName | null
  readonly words: string | Shortened
  // Where an address may lead
  readonly id?: string
  // Whether it did: its line takes the focus
  readonly asked?: boolean
}

const foldParts = <M, C extends View.Children<M>>(h: Html.H<M>, head: Head, inside: C) =>
  [
    h.summary
      .attrs({ id: head.id, autofocus: head.asked === true ? '' : undefined })
      .children(head.icon !== null && Icon(h, head.icon, 18), Words(h, head.words)),
    h.div.class('dose-inside').children(inside),
  ] as const

// One line of the card, that opens on the rest
export const Fold = <M, C extends View.Children<M>>(h: Html.H<M>, head: Head, inside: C) =>
  h.details.class('dose-fold').children(...foldParts(h, head, inside))

// The same, its component knowing whether it is open
export const KnownFold = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  head: Head & { readonly open: boolean; readonly toggled: (open: boolean) => M },
  inside: C
) =>
  h.details
    .class('dose-fold')
    .open(head.open)
    .on('toggle', ({ open }) => head.toggled(open))
    .children(...foldParts(h, head, inside))

// How a form opened from the card ends
export const FormEvents = UiSchema.TaggedEnum({ Saved: {}, Closed: {} })

// A field is held while its form is sent: an answer never erases what was typed meanwhile
export const textField = <M>(
  h: Html.H<M>,
  field: { readonly label: string; readonly value: string; readonly pending: boolean },
  changed: (value: string) => M,
  attrs: Readonly<Record<string, string>> = {}
) =>
  h.label.class('dose-field').children(
    field.label,
    h.input
      .attrs({ type: 'text', ...attrs })
      .value(field.value)
      .disabled(field.pending)
      .on('input', (event) => changed(event.value))
  )

// What ends a form of the card: its own button, then the way back
export const FormButtons = <M>(
  h: Html.H<M>,
  props: { readonly words: string; readonly pending: boolean; readonly closed: M }
) =>
  h.div
    .class('dose-controls')
    .children(
      h.button
        .attr('type', 'submit')
        .class('primary')
        .disabled(props.pending)
        .children(props.words),
      h.button
        .attr('type', 'button')
        .class('secondary')
        .disabled(props.pending)
        .on('click', props.closed)
        .children('Annuler')
    )
