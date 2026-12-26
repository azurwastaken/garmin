import { Array as Arr, String as Str } from 'effect'
import type { Html } from 'effect/ui/html'

import { PLACE_LABEL } from '../../../strength/dose.ts'
import type { Place, Variant } from '../../../strength/program.ts'
import { Icon } from '../../kit/icons.ts'
import { AppRoute } from '../../routes.ts'

import { firstSentence } from './words.ts'

// What the Renfo page's sections share: the muscles in words, the player's links, where a session
// is best done

export const WATCH_HOW =
  'Ici, « Commencer » te guide série par série et note tes charges. Sur la montre, lance l’activité Renfo (Musculation), puis Entraînements et la séance du jour. Elle compte les répétitions, corrige-les après chaque série.'

// The structure's name without its side: the lists name a muscle once for both legs
const sideless = (label: string) => Str.replace(label, /, côté (?:gauche|droit)$/u, '')
export const muscles = (ids: ReadonlyArray<string>, labels: Readonly<Record<string, string>>) =>
  Arr.join([...new Set(Arr.map(ids, (id) => sideless(labels[id] ?? id)))], ', ')

export const startHref = (source: 'program' | 'home', id: string, variant: Variant) =>
  AppRoute.StrengthSession.href({ search: { source, id, variant } })

// The player's link for a programme session or a home one: filled, or framed for the other place
export const Start = <M>(
  h: Html.H<M>,
  options: {
    readonly source: 'program' | 'home'
    readonly id: string
    readonly variant: Variant
    readonly label: string
    readonly quiet?: boolean
  }
) =>
  h.a
    .attr('href', startHref(options.source, options.id, options.variant))
    .class('cta', options.quiet === true && 'quiet')
    .children(options.quiet === true ? null : Icon(h, 'play', 18), options.label)

// Where a session is best done, and why; `short`, its reason's first sentence, the whole of it
// in the card's fold
export const PlaceNote = <M>(
  h: Html.H<M>,
  place: Place | undefined,
  options?: { readonly short: boolean }
) =>
  place !== undefined &&
  h.p
    .class('note place')
    .children(
      h.strong(`${PLACE_LABEL[place.best]}.`),
      ` ${options?.short === true ? firstSentence(place.why) : place.why}`
    )
