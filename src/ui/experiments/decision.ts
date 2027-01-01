import { Html as HtmlUi } from 'effect/ui/html'
import type { Html } from 'effect/ui/html'

import type { Instant } from '../../caffeine/intake.ts'
import { TOO_LATE } from '../../experiments/experiment.ts'
import type { Decision } from '../../experiments/experiment.ts'
import type { ExperimentView } from '../../experiments/experiments.ts'
import type { Move } from '../../experiments/linked.ts'
import type { Outcome } from '../../experiments/state.ts'
import { quoted } from '../../format.ts'
import { ErrorLine, Fold, held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { goalHref } from '../routes.ts'

import { Status, Sub, Text, ViewLink } from './trial.ts'
import { adviceOf } from './words.ts'

// What one does with a trial: end it before its last day, decide of it, then what follows. Views alone,
// the page writes: a trial ended leaves the page with its controls.

// Where the focus goes when the end is asked, then given up
export const KeepOn = HtmlUi.ref('KeepOn', 'button')
export const EndLine = HtmlUi.ref('EndLine', 'button')

export interface Writing {
  readonly pending: boolean
  readonly error: string | null
}

// Before its last day is over, at the page's end: gone, or among the decided
export const Ending = <M>(
  h: Html.H<M>,
  title: string,
  props: Writing & {
    // Nothing would be left of it
    readonly erases: boolean
    // The page lists others: the line names this one
    readonly isNamed: boolean
    readonly isAsked: boolean
    readonly asked: M
    readonly kept: M
    readonly ended: M
  }
) => {
  const { pending, error, erases, isNamed, isAsked } = props
  const verb = erases ? 'Supprimer' : 'Abandonner'
  if (!isAsked) {
    return h.div
      .key('end')
      .class('trial-end')
      .children(
        h.button
          .ref(EndLine)
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('game-link')
          .on('click', props.asked)
          .children(
            erases && Icon(h, 'trash-2', 18),
            `${verb} ${isNamed ? quoted(title) : 'cet essai'}`
          )
      )
  }
  return h.section
    .key('confirm')
    .class('card trial-part trial-confirm')
    .attrs({ role: 'group', 'aria-labelledby': 'end-title', 'aria-describedby': 'end-info' })
    .on('keydown', (key) => (key.key === 'Escape' ? props.kept : undefined))
    .children(
      h.h2
        .attr('id', 'end-title')
        .children(`${verb} ${quoted(title)}${erases ? '' : ' avant la fin'}\u00A0?`),
      h.p
        .attr('id', 'end-info')
        .class('dose-text')
        .children(
          erases
            ? 'Il ne figurera pas dans tes essais décidés. Tes mesures resteront disponibles.'
            : 'Tu le retrouveras dans tes essais décidés.'
        ),
      ErrorLine(h, error),
      h.div.class('coach-actions').children(
        h.button
          .ref(KeepOn)
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('secondary')
          .on('click', props.kept)
          .children(erases ? 'Annuler' : 'Continuer l’essai'),
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('game-link coach-remove')
          .on('click', props.ended)
          .children(verb)
      )
    )
}

export const ToDecide = <M>(
  h: Html.H<M>,
  result: Outcome,
  props: Writing & {
    // Undefined: none was typed yet
    readonly note: string | undefined
    readonly typed: (note: string) => M
    readonly decided: (to: Decision['to']) => M
  }
) => {
  const { note, pending } = props
  const says = result.kind === 'compared' ? result.says : 'inconclusive'
  const choice = (to: Decision['to'], words: string, isLed: boolean) =>
    h.button
      .key(to)
      .attrs({ type: 'button', 'aria-disabled': held(pending) })
      .class(isLed ? 'primary' : 'secondary')
      .on('click', props.decided(to))
      .children(to === 'kept' && isLed && Icon(h, 'check', 18), words)
  return h.section
    .key('decision')
    .class('card trial-part')
    .children(
      h.h2('Ta décision'),
      Text(h, adviceOf(result)),
      Fold(h, { icon: null, words: 'Ajouter une note', open: note !== undefined }, [
        h.label.class('dose-field').children(
          'Note (facultative)',
          h.textarea
            .attrs({ maxlength: '500', rows: '2', placeholder: 'Ce que j’en retiens…' })
            .value(note ?? '')
            .on('input', ({ value }) => props.typed(value))
        ),
      ]),
      ErrorLine(h, props.error),
      h.div
        .class('coach-actions')
        .children(
          choice('kept', 'Garder', says === 'keep'),
          choice('dropped', 'Abandonner', says === 'drop')
        ),
      Sub(h, 'C’est toi qui décides quand terminer cet essai.')
    )
}

// Kept just now, what it was judged by: its goal, still open, to change or not
export interface Follow<M> extends Writing {
  readonly goal: Instant
  // What became of it; null: not answered yet
  readonly followed: string | null
  readonly changed: (move: Move) => M
  readonly later: M
}

const FollowUp = <M>(h: Html.H<M>, { move }: ExperimentView, props: Follow<M>) => {
  const { followed, pending, goal } = props
  if (followed !== null) {
    return Status(h, 'circle-check', followed)
  }
  return h.div
    .key('follow')
    .class('trial-part')
    .children(
      h.h2('Pour la suite'),
      Text(
        h,
        move === null
          ? 'Tu peux reporter ce changement dans ton objectif.'
          : `Remplacer ${quoted(move.action.cue)} par ${quoted(move.to.cue)} pour ${quoted(move.action.text)}\u00A0?`
      ),
      ErrorLine(h, props.error),
      h.div.class('coach-actions').children(
        move === null
          ? h.a
              .class('cta')
              .attr('href', goalHref(goal))
              .children(Icon(h, 'arrow-right', 18), 'Modifier l’objectif')
          : h.button
              .attrs({ type: 'button', 'aria-disabled': held(pending) })
              .class('primary')
              .on('click', props.changed(move))
              .children('Modifier l’objectif'),
        h.button
          .attrs({ type: 'button', 'aria-disabled': held(pending) })
          .class('game-link')
          .on('click', () => (pending ? undefined : props.later))
          .children('Plus tard')
      )
    )
}

export const Decided = <M>(
  h: Html.H<M>,
  trial: ExperimentView,
  props: {
    readonly note: string | null
    // The one taken here came after it, and was refused
    readonly isTooLate: boolean
    // Why its goal was not changed, the goal gone
    readonly refusal: string | null
    readonly follow: Follow<M> | null
  }
) =>
  h.section
    .key('decision')
    .class('card trial-part')
    .children(
      props.isTooLate ? ErrorLine(h, TOO_LATE) : Status(h, 'circle-check', 'Décision enregistrée'),
      props.note !== null && Text(h, props.note),
      props.follow === null ? ErrorLine(h, props.refusal) : FollowUp(h, trial, props.follow),
      ViewLink(h, {
        icon: 'history',
        words: 'Voir les essais décidés',
        search: { view: 'decided' },
      })
    )
