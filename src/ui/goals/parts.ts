import { UiSchema } from 'effect/ui'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'

import { DayDot } from './day-dot.ts'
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

// The same words twice are read once: a space more makes them others
export const anew = (was: string | undefined, words: string) =>
  was === words ? `${words}\u00A0` : words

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
  // How many things are inside
  readonly count?: number
  // Where an address may lead
  readonly id?: string
  // Whether it did: its line takes the focus
  readonly asked?: boolean
  // Whether it is open at first
  readonly open?: boolean
}

const foldParts = <M, C extends View.Children<M>>(h: Html.H<M>, head: Head, inside: C) =>
  [
    h.summary
      .attrs({ id: head.id, autofocus: head.asked === true ? '' : undefined })
      .children(
        head.icon !== null && Icon(h, head.icon, 18),
        Words(h, head.words),
        head.count !== undefined && h.small(String(head.count))
      ),
    h.div.class('dose-inside').children(inside),
  ] as const

// One line of the card, that opens on the rest
export const Fold = <M, C extends View.Children<M>>(h: Html.H<M>, head: Head, inside: C) =>
  h.details
    .class('dose-fold')
    // As an attribute: open at first, then as one leaves it
    .attr('open', head.open === true ? '' : undefined)
    .children(...foldParts(h, head, inside))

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

// A sentence beside its icon, for what one has to know before going on
export const Noted = <M>(h: Html.H<M>, icon: IconName, words: string) =>
  h.p
    .key(words)
    .class('screen-note')
    .children(Icon(h, icon, 18), words)

// Where a link leads. To null: it says no to what is being written, and waits for it as the buttons do. Its
// `tabindex` keeps the focus on it without an address, and when that comes back
export const leads = (to: string | null) =>
  to === null
    ? ({ role: 'link', 'aria-disabled': 'true', tabindex: '0' } as const)
    : { href: to, tabindex: '0' }

export const Link = <M>(
  h: Html.H<M>,
  link: { readonly to: string | null; readonly words: string; readonly icon?: IconName },
  look: 'cta quiet' | 'game-link' = 'game-link'
) =>
  h.a
    .class(look)
    .attrs(leads(link.to))
    .children(link.icon !== undefined && Icon(h, link.icon, 18), link.words)

// A line to tick, its date with it when it has one
export const Mark = <M>(
  h: Html.H<M>,
  mark: {
    readonly words: string
    readonly by: { readonly day: string; readonly said: string } | null
    readonly done: boolean
    readonly pending: boolean
    readonly clicked: M
  }
) =>
  h.button
    .attrs({ type: 'button', 'aria-pressed': `${mark.done}`, 'aria-disabled': held(mark.pending) })
    .on('click', mark.clicked)
    .children(
      DayDot(h, mark.done ? 'kept' : 'open'),
      h.span(mark.words),
      mark.by !== null && h.small(' ', h.time.attr('datetime', mark.by.day).children(mark.by.said))
    )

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
