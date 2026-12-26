import { Array as Arr, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { plainArea } from '../../../anatomy/area.ts'
import { PAIN_COLOR_VAR, painLevel } from '../../../anatomy/catalog.ts'
import { dayLabel, plural, unbroken } from '../../../format.ts'
import type { PainFlag } from '../../../strength/pain.ts'
import type { StrengthView } from '../../../strength/strength.ts'
import { AppRoute } from '../../routes.ts'
import { listed } from '../words.ts'

import { painName } from './words.ts'

// The journal's pains of the window, then what the pain rule makes of them: the exercises that take
// their gentle version, folded (each says it too where the session lists it)

// « Pour ton mollet droit (5 sur 10) et ton genou gauche (4 sur 10). »: the areas an exercise is
// gentle for, the worst first, two muscles of one everyday name said once
const reasonOf = (flag: PainFlag, labels: Readonly<Record<string, string>>) =>
  pipe(
    flag.structures,
    Arr.map(({ structure, pain }) => {
      const label = labels[structure] ?? structure
      return { said: plainArea(label)?.said ?? label, pain }
    }),
    Arr.dedupeWith((a, b) => a.said === b.said),
    Arr.map(({ said, pain }) => unbroken(`${said} (${pain} sur 10)`)),
    (areas) => `Pour ${listed(areas)}.`
  )

const FlagLine = <M>(h: Html.H<M>, flag: PainFlag, labels: Readonly<Record<string, string>>) =>
  h.li
    .key(flag.exercise_id)
    .children(
      h.div
        .class('line-main')
        .children(
          h.strong(flag.exercise),
          h.p.class('note').children(flag.regression),
          h.small(reasonOf(flag, labels))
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
    h.h2(`Tes douleurs, ${days} jours`),
    view.pains.length === 0
      ? h.p.class('note').children('Aucune douleur notée, rien à alléger.')
      : h.ul.class('lines').children(
          Arr.map(view.pains, (pain) => {
            const { name, anatomy } = painName(pain.label)
            return h.li.key(pain.structure).children(
              h.span
                .class('line-main')
                .children(
                  name,
                  h.small(
                    anatomy === null ? dayLabel(pain.day) : `${anatomy} · ${dayLabel(pain.day)}`
                  )
                ),
              h.span
                .class('renfo-score')
                .style({ color: `var(${PAIN_COLOR_VAR[painLevel(pain.pain)]})` })
                .children(`${pain.pain}/10`)
            )
          })
        ),
    view.pains.length > 0 &&
      view.flags.length === 0 &&
      h.p
        .class('note')
        .children(`Rien à alléger, aucune ne touche à ${threshold} sur 10 ce qui travaille.`),
    view.flags.length > 0 &&
      h.details.class('renfo-gentle').children(
        h.summary(`${plural(view.flags.length, 'exercice')} en version douce`),
        h.p
          .class('note')
          .children(`Dès ${threshold} sur 10 sur ce qu’il charge, un exercice s’allège.`),
        h.ul
          .class('lines')
          .attr('aria-label', 'Exercices en version douce')
          .children(Arr.map(view.flags, (flag) => FlagLine(h, flag, view.labels)))
      ),
    options.bodyMap &&
      h.p
        .class('note')
        .children(
          h.a.class('renfo-map').attr('href', AppRoute.Body.href()).children('Carte du corps')
        )
  )
}
