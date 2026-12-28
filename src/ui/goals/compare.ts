import { Array as Arr } from 'effect'
import type { Html } from 'effect/ui/html'

import type { Rate } from '../../goals/adherence.ts'
import type { Action } from '../../goals/goal.ts'
import type { FormSeen } from '../../goals/plans.ts'

import { formsCompared } from './coach-words.ts'
import type { Period } from './coach-words.ts'
import { Fold } from './parts.ts'

// What was kept of what was asked, as so many segments (styles/coach.css): for the eye alone, the words
// beside them say the same
export const Track = <M>(h: Html.H<M>, { done, due }: Rate) =>
  h.div
    .class('coach-track')
    .attr('aria-hidden', 'true')
    .children(Arr.makeBy(due, (n) => h.i.key(String(n)).class(n < done && 'hit')))

// Periods of an action side by side, each with its dates and its own count
export const Compare = <M>(h: Html.H<M>, periods: ReadonlyArray<Period>) =>
  h.div.class('coach-compare').children(
    Arr.map(periods, ({ title, note, rate, said }) =>
      h.div
        .key(note)
        .class('coach-period')
        .children(
          h.div
            .class('coach-foot')
            .children(h.strong(title), ' ', h.b(`${rate.done} sur ${rate.due}`)),
          h.p.class('dose-text').children(note),
          Track(h, rate),
          h.p.class('coach-delta').children(said)
        )
    )
  )

const READING =
  'On compare ce que tu as tenu à ce qui était prévu sur chaque période. Les versions courtes comptent, pas les jours où tu étais malade ou en déplacement. Ces écarts ne prouvent pas à eux seuls l’effet du changement.'

// How each action held under each of its last forms, a line of the method's fold; null: none has two
// to hold side by side yet
export const FormsFold = <M>(
  h: Html.H<M>,
  props: {
    readonly forms: ReadonlyArray<FormSeen>
    readonly actions: ReadonlyArray<Action>
    readonly today: string
  }
) => {
  const { forms, actions, today } = props
  const compared = Arr.flatMap(actions, ({ id, text }) => {
    const ofAction = Arr.filter(forms, ({ action }) => action === id)
    const periods = formsCompared(ofAction, today)
    return periods.length === 0 ? [] : [{ id, text, periods }]
  })
  return compared.length === 0
    ? null
    : Fold(h, { icon: 'history', words: 'Avant et après' }, [
        ...Arr.map(compared, ({ id, text, periods }) =>
          h.div.key(id).children(actions.length > 1 && h.h4(text), Compare(h, periods))
        ),
        Fold(h, { icon: null, words: 'Comment lire ces chiffres ?' }, [
          h.p.class('dose-text').children(READING),
        ]),
      ])
}
