import { Array as Arr, Number as Num, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { fmt, unbroken } from '../../format.ts'

import { strengthWords } from './associations.ts'
import type { Association, Group, NumberRow, Waiting } from './associations.ts'

// An association as read: its sentence, its strength in words, a small drawing of its groups (each
// mean score and its 95 % interval, the best one in the place's colour) and its numbers folded

// The scale every group shares: from the lowest interval's end to the highest, a point of air
const scaleOf = (groups: Arr.NonEmptyReadonlyArray<Group>) => {
  const ends = Arr.flatMap(groups, (g) => [g.score - (g.ci95 ?? 0), g.score + (g.ci95 ?? 0)])
  const low = Arr.min(ends, Num.Order) - 1
  const high = Arr.max(ends, Num.Order) + 1
  return (value: number) => `${((value - low) / (high - low)) * 100}%`
}

const Dots = <M>(h: Html.H<M>, association: Association) => {
  if (!Arr.isReadonlyArrayNonEmpty(association.groups)) {
    return null
  }
  const x = scaleOf(association.groups)
  return h.ul
    .class('assoc-dots')
    .attr('aria-hidden', 'true')
    .children(
      Arr.map(association.groups, (group) =>
        h.li
          .key(group.key)
          .class(group.best && 'best')
          .children(
            h.span.children(group.label),
            h.span.class('assoc-track').children(
              group.ci95 !== null &&
                h.i.class('assoc-ci').style({
                  left: x(group.score - group.ci95),
                  right: `calc(100% - ${x(group.score + group.ci95)})`,
                }),
              h.b.class('assoc-dot').style({ left: x(group.score) })
            ),
            h.span.class('assoc-value').children(fmt(group.score))
          )
      )
    )
}

const Numbers = <M>(h: Html.H<M>, rows: ReadonlyArray<NumberRow>, title: string) =>
  h.details.class('assoc-numbers').children(
    h.summary('Les chiffres'),
    h.ul
      .class('lines')
      .attr('aria-label', `Les chiffres : ${title}`)
      .children(
        Arr.map(rows, (row) =>
          h.li.key(row.key).children(
            h.div.class('line-main').children(
              h.b(row.label),
              h.small(
                pipe(
                  row.figures,
                  Arr.map(([name, value]) => `${name} ${value}`),
                  Arr.join(', ')
                )
              )
            )
          )
        )
      )
  )

export const AssociationItem = <M>(
  h: Html.H<M>,
  association: Association,
  options: { readonly drawing: boolean }
) =>
  h.article
    .key(association.key)
    .class(`assoc ${association.strength}`)
    .children(
      h.div
        .class('assoc-head')
        .children(
          h.h3(association.title),
          h.span.class('tag').children(strengthWords(association.strength))
        ),
      h.p.class('assoc-sentence').children(unbroken(association.sentence)),
      options.drawing && Dots(h, association),
      Numbers(h, association.numbers, association.title)
    )

// What the drawings show, said once a page above them
export const DotsKey = <M>(h: Html.H<M>) =>
  h.p
    .class('assoc-key')
    .children(
      h.span(h.b.class('assoc-key-dot').attr('aria-hidden', 'true'), 'le score moyen de ces nuits'),
      h.span(
        h.i.class('assoc-key-ci').attr('aria-hidden', 'true'),
        'là où cette moyenne se tient, 95 fois sur 100'
      )
    )

// What waits for more nights, one line each
export const WaitingLines = <M>(h: Html.H<M>, waiting: ReadonlyArray<Waiting>) =>
  h.ul
    .class('lines')
    .attr('aria-label', 'En attente de nuits')
    .children(
      Arr.map(waiting, (w) =>
        h.li
          .key(w.key)
          .children(h.div.class('line-main').children(h.b(w.title), h.small(unbroken(w.reason))))
      )
    )
