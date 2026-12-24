import { Array as Arr, Predicate } from 'effect'

import { clock, fmt, hours, shortDate, withYear } from '../../format.ts'
import { shareOf } from '../../goals/adherence.ts'
import type { DayState, Rate, Verdict } from '../../goals/adherence.ts'
import type { ActionInput, Check, Goal, Metric } from '../../goals/goal.ts'
import type { Tried } from '../../goals/plans.ts'

// What /objectifs and the home page say of a goal, in French: the metrics, a rate, a verdict, a
// closed goal's day. A missed day is a fact, never a reproach.

export const METRIC_WORDS: Readonly<
  Record<Metric, { readonly label: string; readonly unit: string }>
> = {
  steps: { label: 'Pas', unit: 'pas' },
  sleep_h: { label: 'Heures de sommeil', unit: 'h' },
  bedtime: { label: 'Heure de coucher', unit: '' },
  active_min: { label: 'Minutes actives', unit: 'min' },
  meals_logged: { label: 'Repas notés', unit: 'repas' },
  protein_g: { label: 'Protéines', unit: 'g' },
}

// What the data say of a day: 8 240 pas, 7 h 30, 23:12 (a bedtime in minutes from noon)
export const valueWords = (metric: Metric, value: number) => {
  if (metric === 'bedtime') {
    return clock(value)
  }
  return metric === 'sleep_h' ? hours(value * 3600) : `${fmt(value)} ${METRIC_WORDS[metric].unit}`
}

// How an action is checked: couché avant 23:30, au moins 8 000 pas
export const checkWords = (check: Check) =>
  check.metric === 'bedtime'
    ? `couché avant ${check.before}`
    : `au moins ${fmt(check.at_least, 1)} ${METRIC_WORDS[check.metric].unit}`

// The days kept of the days due: 5 sur 7; null when nothing was due
export const rateWords = (rate: Rate) => (rate.due === 0 ? null : `${rate.done} sur ${rate.due}`)

// A rate as a percentage, without its sign: 64; – when nothing was due
export const percentWords = (rate: Rate) => {
  const share = shareOf(rate)
  return share === null ? '–' : fmt(Math.round(share * 100))
}

// A closed goal's method over its last 28 days, as it ended: 100 % sur ses 28 derniers jours.
export const monthWords = (rate: Rate) =>
  rate.due === 0
    ? 'trop peu de jours connus pour un taux.'
    : `${percentWords(rate)} % sur ses 28 derniers jours.`

// A verdict as RULES words it: its title, then what to do
export const verdictWords = (
  verdict: Verdict
): {
  readonly tone: 'good' | 'wait' | 'bad'
  readonly title: string
  readonly note: string | null
} => {
  switch (verdict.kind) {
    case 'early': {
      return {
        tone: 'wait',
        title: 'Trop tôt pour juger.',
        note: 'Laisse une semaine à ta méthode.',
      }
    }
    case 'unknown': {
      return { tone: 'wait', title: 'Pas assez de données pour juger.', note: null }
    }
    case 'keep': {
      return { tone: 'good', title: 'Ça tient.', note: 'Continue.' }
    }
    case 'adapt': {
      return {
        tone: 'wait',
        title: `C’est « ${verdict.action.text} » qui coince.`,
        note: 'Rends-la plus facile, ou change son moment.',
      }
    }
    case 'change': {
      return verdict.because === 'not-followed'
        ? { tone: 'bad', title: 'Cette méthode ne prend pas.', note: 'Essaie-en une autre.' }
        : {
            tone: 'bad',
            title: 'Tu la suis, mais le chiffre ne bouge pas.',
            note: 'Change de méthode.',
          }
    }
  }
}

// A sentence ends with its stop
const sentence = (text: string) => (/[.!?…]$/u.test(text) ? text : `${text}.`)

// Why, then by when: Parce que je dors mieux sans écran. D’ici le 1 mars.
export const reasonWords = (goal: Pick<Goal, 'why' | 'by'>, today: string) =>
  Arr.join(
    Arr.filter(
      [
        goal.why === null ? null : `Parce que ${sentence(goal.why)}`,
        goal.by === null ? null : `D’ici le ${withYear(shortDate, goal.by, today)}.`,
      ],
      Predicate.isNotNull
    ),
    ' '
  )

// A closed goal's day: Atteint le 3 février
export const closedWords = (
  state: Extract<Goal['state'], { readonly on: string }>,
  today: string
) =>
  `${state.kind === 'reached' ? 'Atteint' : 'Abandonné'} le ${withYear(shortDate, state.on, today)}`

// A method tried: its days and how much of it was kept
export const triedWords = (tried: Tried, today: string) => {
  const days = `Du ${withYear(shortDate, tried.from, today)} au ${withYear(shortDate, tried.until, today)}`
  return tried.share === null
    ? `${days}, trop peu de jours connus pour un taux.`
    : `${days}, tenue à ${fmt(Math.round(tried.share * 100))} %.`
}

// An action of a plan: when, how often, and how the data check it
export const planActionWords = (action: ActionInput) =>
  `${action.cue}. ${action.per_week} fois par semaine${action.check === null ? '' : `, ${checkWords(action.check)}`}`

// What a day of the week is for an action, for a screen reader
export const STATE_WORDS: Readonly<Record<DayState, string>> = {
  kept: 'tenu',
  missed: 'pas tenu',
  unknown: 'pas de données',
  open: 'à faire',
  before: 'avant son début',
}
