import { Array as Arr, Option, Schema, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { fmt, shortDate, spanWords } from '../../format.ts'
import type { MuscleSets, WeekSets } from '../../strength/week-sets.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetStrength } from '../queries/get-strength.ts'
import { PageHead, ToRenfo } from '../strength/gym-parts.ts'
import { seriesWord, unknownSetsWords } from '../strength/words.ts'

// The week's sets by muscle, the most first: what was done, never against a target

const TITLE = 'Séries de la semaine'

const Muscle = <M>(h: Html.H<M>, { group, label, sets }: MuscleSets, most: number) =>
  h.li.key(group).children(
    h.span(label),
    h.span.class('sr-only').children(', '),
    h.b(fmt(sets, 1), h.span.class('sr-only').children(` ${seriesWord(sets)}`)),
    h.span
      .class('bar')
      .attr('aria-hidden', 'true')
      .children(h.i.style({ '--share': `${(100 * sets) / most}%` }))
  )

const Bars = <M>(h: Html.H<M>, { groups, unknown }: WeekSets) => {
  const most = groups[0]?.sets ?? 0
  return h.section
    .class('card gym-card')
    .children(
      h.h2('Séries par muscle'),
      groups.length > 0 &&
        h.ul.class('muscles').children(Arr.map(groups, (each) => Muscle(h, each, most))),
      groups.length === 0 &&
        unknown === 0 &&
        h.p.class('dose-text').children('Pas encore de série cette semaine.'),
      unknown > 0 && h.p.class('gym-note').children(Icon(h, 'info', 18), unknownSetsWords(unknown)),
      groups.length > 0 &&
        h.p
          .class('sub')
          .children(
            'Séries de travail hors séries faciles. Muscle principal · 1\u00A0série. Muscle secondaire · ½\u00A0série.'
          )
    )
}

export const StrengthMusclesPage = Html.component({
  name: 'StrengthMusclesPage',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { strength: { query: GetStrength, args: () => ({ variant: 'gym' as const }) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title(TITLE)],
  view: (h) => {
    const { strength } = h.queries
    return h.main.children(
      Option.isNone(AsyncResult.value(strength)) && TitleAlone(h, TITLE),
      lastRead(h, strength, 'Les séries ne se chargent pas.', ({ today, history: { sets } }) => [
        PageHead(h, {
          title: TITLE,
          lead: Str.capitalize(spanWords(shortDate, sets.from, sets.to, today)),
        }),
        h.div
          .key('sets')
          .class('with-pane gym-pair')
          .children(
            Bars(h, sets),
            h.div
              .class('pane')
              .children(
                h.section
                  .class('card gym-card')
                  .children(
                    h.h2('Comment lire le graphique ?'),
                    h.p
                      .class('dose-text')
                      .children(
                        'Trois séries de tirage comptent pour trois séries pour le dos et une et demie pour les biceps.'
                      ),
                    ToRenfo(h, 'Retour')
                  )
              )
          ),
      ])
    )
  },
})
