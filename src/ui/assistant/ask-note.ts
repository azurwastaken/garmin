import type { Html } from 'effect/ui/html'

// The sentence beside a button that asks Claude: what leaves for Anthropic and how long it is
// kept, said before anything is sent; without the server's sign-in, how to do without it.

export const AskNote = <M>(
  h: Html.H<M>,
  props: { readonly assistant: boolean; readonly leaves: string; readonly without: string }
) =>
  h.p.class('note ask-sent').children(
    props.assistant
      ? [
          `${props.leaves} Anthropic garde l’échange 30 jours, ou 5 ans si ton compte Claude autorise l’entraînement (`,
          h.a
            .attrs({
              href: 'https://claude.ai/settings/data-privacy-controls',
              target: '_blank',
              rel: 'noreferrer',
            })
            .children('le réglage'),
          ').',
        ]
      : props.without
  )
