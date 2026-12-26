import { Array as Arr, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { dayLabel } from '../../../format.ts'
import type { PainFlag } from '../../../strength/pain.ts'
import type { StrengthView } from '../../../strength/strength.ts'
import { AppRoute } from '../../routes.ts'

import { typographic } from './words.ts'

// The pain rule against the journal's pains: the exercises that take their gentle version, and the
// pains of the window

const FlagLine = <M>(h: Html.H<M>, flag: PainFlag, labels: Readonly<Record<string, string>>) =>
  h.li.key(flag.exercise_id).children(
    h.div.class('line-main').children(
      h.strong(flag.exercise),
      h.p.class('note').children(`Version douce. ${flag.regression}`),
      h.small(
        `Charge ${pipe(
          flag.structures,
          Arr.map(
            (structure) =>
              `${typographic(labels[structure.structure] ?? structure.structure)} (${structure.pain}/10${structure.role === 'secondary' ? ', en secondaire' : ''})`
          ),
          Arr.join(', ')
        )}`
      )
    )
  )

export const PainSection = <M>(
  h: Html.H<M>,
  options: {
    readonly view: StrengthView
    // The body map is an optional part of the app: no link to it while it is off
    readonly bodyMap: boolean
  }
) => {
  const { view } = options
  const { threshold, days } = view.program.pain_rule
  return h.section.class('card renfo-pains').children(
    h.h2(`Règle des ${threshold}/10`),
    view.flags.length === 0
      ? h.p
          .class('note')
          .children(`Rien à alléger, aucune douleur à ${threshold}/10 sur ce qui travaille.`)
      : h.ul
          .class('lines')
          .attr('aria-label', 'Exercices en version douce')
          .children(Arr.map(view.flags, (flag) => FlagLine(h, flag, view.labels))),
    h.h3(`Douleurs, ${days} jours`),
    view.pains.length === 0
      ? h.p.class('note').children('Aucune douleur épinglée.')
      : h.ul
          .class('lines')
          .children(
            Arr.map(view.pains, (pain) =>
              h.li
                .key(pain.structure)
                .children(
                  h.span
                    .class('line-main')
                    .children(typographic(pain.label), h.small(dayLabel(pain.day))),
                  h.span
                    .class('renfo-score', pain.pain >= threshold && 'renfo-warn')
                    .children(`${pain.pain}/10`)
                )
            )
          ),
    options.bodyMap &&
      h.p.class('note').children(h.a.attr('href', AppRoute.Body.href()).children('Carte du corps'))
  )
}
