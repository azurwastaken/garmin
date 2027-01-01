import { String as Str } from 'effect'
import type { Array as Arr } from 'effect'

import { lengthWords } from '../day/words.ts'
import { longDay, numberWord, quoted, sessionName, unbroken, weekdayName } from '../format.ts'
import type { Action } from '../goals/goal.ts'
import { isSession, outOf } from '../goals/levers.ts'
import { sessionSaid } from '../morning/decision.ts'
import type { Light } from '../today.ts'
import { AppRoute, checkInHref, goalHref } from '../ui/routes.ts'

import type { CoachEvent, MorningEvent, Reason } from './events.ts'
import type { Mode } from './prefs.ts'

// What the coach says of an event, without I/O: the same words in the app, on a phone and to an ntfy
// server. Never a figure of the body, a pain, a status or a note.

// What its button does: it leads somewhere, or applies the change prepared (views.ts's moveWorkout)
type Act =
  | { readonly kind: 'link'; readonly label: string; readonly href: string }
  | {
      readonly kind: 'draft'
      readonly session: string
      readonly move: {
        readonly schedule_id: number
        readonly name: string
        readonly from: string
        readonly to: string
      }
      readonly to: string
      readonly confirm: string
      readonly keep: string
      readonly done: { readonly title: string; readonly text: string }
    }

export interface CoachMessage {
  readonly reason: Reason
  readonly title: string
  readonly text: string
  readonly act: Act
}

type Speaks = Exclude<Mode, 'off'>

const LIGHT: Record<Exclude<Light, 'green'>, string> = { orange: 'orange', red: 'rouge' }

const lengthSaid = (before: string, minutes: number | null) =>
  minutes === null ? '' : `${before}${unbroken(lengthWords(minutes))}`

// Red, and the decision names a day: the move, ready. Else the week's page, which says what to do
const morningMessage = (event: MorningEvent, mode: Speaks): Omit<CoachMessage, 'reason'> => {
  const { alone, day, light, move_to: to, session } = event
  const { id, kind, minutes, name } = session
  const named = `${sessionName(name)}${lengthSaid(' · ', minutes)}`
  return mode === 'drafts' && to !== null
    ? {
        title: 'Brouillon du coach',
        text: `Tu peux décaler la ${sessionSaid(kind)} prévue aujourd’hui.`,
        act: {
          kind: 'draft',
          session: named,
          move: { schedule_id: id, name, from: day, to },
          to: Str.capitalize(longDay(to)),
          confirm: `Confirmer ${weekdayName(to)}`,
          keep: 'Garder aujourd’hui',
          done: {
            title: `Séance déplacée · ${longDay(to)}`,
            // Beside another one left today: which of them has moved
            text: alone ? 'Tu as confirmé le brouillon du coach.' : named,
          },
        },
      }
    : {
        title: 'Séance du jour',
        text: `Ton bilan du matin est ${LIGHT[light]}. Une ${sessionSaid(kind)}${lengthSaid(' de ', minutes)} est prévue aujourd’hui.`,
        act: { kind: 'link', label: 'Revoir la séance', href: AppRoute.Week.href() },
      }
}

const leftSaid = (action: Action, left: number) => {
  if (left > 2) {
    return isSession(action)
      ? 'Il te reste une séance par jour jusqu’à dimanche inclus.'
      : 'Cette action reste à faire chaque jour jusqu’à dimanche inclus.'
  }
  return left === 2 ? 'Il ne te reste qu’aujourd’hui et demain.' : 'Il ne te reste qu’aujourd’hui.'
}

const actionsSaid = (actions: Arr.NonEmptyReadonlyArray<string>) => {
  const [first] = actions
  const count = actions.length
  return count === 1 ? quoted(first) : `${numberWord(count) ?? count} actions`
}

export const messageOf = (event: CoachEvent, mode: Speaks): CoachMessage => {
  switch (event.reason) {
    case 'morning': {
      return { reason: event.reason, ...morningMessage(event, mode) }
    }
    case 'priority': {
      const { action, goal, left, rate } = event
      return {
        reason: event.reason,
        title: 'Objectif de la semaine',
        text: `${quoted(action.text)} · ${outOf(action, rate)} cette semaine. ${leftSaid(action, left)}`,
        act: { kind: 'link', label: 'Voir mon objectif', href: goalHref(goal) },
      }
    }
    case 'evening': {
      return {
        reason: event.reason,
        title: 'Bilan du soir',
        text: `Il te reste ${actionsSaid(event.actions)} à cocher aujourd’hui.`,
        act: { kind: 'link', label: 'Ouvrir le bilan', href: checkInHref(event.day) },
      }
    }
  }
}
