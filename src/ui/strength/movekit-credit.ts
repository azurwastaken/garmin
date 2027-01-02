import type { Html } from 'effect/ui/html'

// The data's licence asks for its author, its name and what was changed
export const Credit = <M>(h: Html.H<M>) => {
  const Source = (href: string, label: string) =>
    h.a.attrs({ href, target: '_blank', rel: 'noopener noreferrer' }).children(label)
  return h.p
    .class('note', 'muted', 'library-credit')
    .children(
      'Données : ',
      Source('https://movekit.com', 'MoveKit'),
      ', ',
      Source('https://creativecommons.org/licenses/by/4.0/deed.fr', 'CC BY 4.0'),
      ', abrégées. Les vidéos restent sur leur site.'
    )
}
