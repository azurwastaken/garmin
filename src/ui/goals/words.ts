import { Array as Arr, String as Str } from 'effect'

import { daysBetween } from '../../days.ts'
import { clock, fmt, hours, shortDate, spanWords, withYear } from '../../format.ts'
import { shareOf } from '../../goals/adherence.ts'
import type { DayState, Rate, ShownState, Verdict } from '../../goals/adherence.ts'
import { amountWords } from '../../goals/goal.ts'
import type { ActionInput, Check, Dose, Goal, Metric } from '../../goals/goal.ts'
import type { GoalView, Tried } from '../../goals/plans.ts'
import { whenSaid } from '../map/race-words.ts'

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

// The words before what the data say of today: couché à 23:12, cette nuit 7 h 30
export const nowPrefix = (metric: Metric) => {
  if (metric === 'bedtime') {
    return 'couché à '
  }
  return metric === 'sleep_h' ? 'cette nuit ' : ''
}

// How an action is checked: couché avant 23:30, au moins 8 000 pas
export const checkWords = (check: Check) =>
  check.metric === 'bedtime'
    ? `couché avant ${check.before}`
    : `au moins ${fmt(check.at_least, 1)} ${METRIC_WORDS[check.metric].unit}`

// What to write in a measure's field, its unit said when its name does not say it: Livres finis à
// ce jour, Poids à ce jour, en kg
export const measureFieldWords = (measure: { readonly label: string; readonly unit: string }) =>
  measure.unit === '' || Str.includes(Str.toLowerCase(measure.unit))(Str.toLowerCase(measure.label))
    ? `${measure.label} à ce jour`
    : `${measure.label} à ce jour, en ${measure.unit}`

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

// A verdict in words: its title, then what to do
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
        title: `C’est « ${verdict.action.text} » qui coince.`,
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

// Why it matters, as a sentence: Parce que je dors mieux sans écran.
export const whyWords = (why: string) => `Parce que ${sentence(why)}`

// A closed goal's day: Atteint le 3 février
export const closedWords = (
  state: Extract<Goal['state'], { readonly on: string }>,
  today: string
) =>
  `${state.kind === 'reached' ? 'Atteint' : 'Abandonné'} le ${withYear(shortDate, state.on, today)}`

// A method tried: its days and how much of it was kept
export const triedWords = (tried: Tried, today: string) => {
  const days = Str.capitalize(spanWords(shortDate, tried.from, tried.until, today))
  return tried.share === null
    ? `${days}, trop peu de jours connus pour un taux.`
    : `${days}, tenue à ${fmt(Math.round(tried.share * 100))} %.`
}

// An action of a plan: when, how often, and how the data check it
export const planActionWords = (action: ActionInput) =>
  `${action.cue}. ${action.per_week} fois par semaine${action.check === null ? '' : `, ${checkWords(action.check)}`}`

// What so much of a dose makes of the day, in bold, then what it means
export const notedWords = (
  state: DayState,
  amount: number,
  dose: Dose
): { readonly title: string; readonly note: string } => {
  const so = amountWords(amount, dose.unit)
  if (state === 'kept') {
    return { title: `Fait · ${so}`, note: 'Cible atteinte' }
  }
  return state === 'saved'
    ? { title: `Sauvé · ${so}`, note: 'La journée compte.' }
    : {
        title: `En cours · ${so}`,
        note: `Encore ${amountWords(dose.short - amount, dose.unit)} pour sauver le jour.`,
      }
}

// The same said once to a screen reader, when it is written: Sauvé. 10 min
export const notedSaid = (state: DayState, amount: number, unit: string) => {
  const so = amountWords(amount, unit)
  if (state === 'kept') {
    return `Fait. ${so}`
  }
  return state === 'saved' ? `Sauvé. ${so}` : `Sous le minimum. ${so}`
}

// What to call an amount typed by hand: a time, or so many pages
export const otherWords = (unit: string) => (unit === 'min' ? 'Autre durée' : 'Autre quantité')

// What a day of the week is for an action, for a screen reader
export const STATE_WORDS: Readonly<Record<ShownState, string>> = {
  kept: 'tenu',
  saved: 'sauvé',
  missed: 'pas tenu',
  free: 'pas prévu',
  unknown: 'pas de données',
  open: 'à faire',
  before: 'avant son début',
}

// A goal's state in a few words, for the list beside the detail
export const shortWords = (
  goal: Pick<GoalView, 'followed'>
): { readonly tone: 'good' | 'wait' | 'bad'; readonly word: string } => {
  const verdict = goal.followed?.verdict ?? null
  if (goal.followed === null || verdict === null) {
    return { tone: 'wait', word: 'Sans méthode' }
  }
  switch (verdict.kind) {
    case 'early': {
      return { tone: 'wait', word: 'Vient de commencer' }
    }
    case 'unknown': {
      return { tone: 'wait', word: 'Trop peu de données' }
    }
    case 'keep': {
      return { tone: 'good', word: 'Ça tient' }
    }
    case 'adapt': {
      return { tone: 'wait', word: 'Une action coince' }
    }
    case 'change': {
      return { tone: 'bad', word: 'À changer' }
    }
  }
}

// How an open goal goes, in one sentence: Lire tient bien.
const stateSentence = (goal: Pick<GoalView, 'title' | 'followed'>) => {
  const verdict = goal.followed?.verdict ?? null
  if (goal.followed === null || verdict === null) {
    return `${goal.title} n’a pas encore commencé.`
  }
  switch (verdict.kind) {
    case 'early': {
      return `${goal.title} vient de commencer.`
    }
    case 'unknown': {
      return `${goal.title} manque de jours connus pour juger.`
    }
    case 'keep': {
      return `${goal.title} tient bien.`
    }
    case 'adapt': {
      return `${goal.title} coince sur « ${verdict.action.text} ».`
    }
    case 'change': {
      return verdict.because === 'not-followed'
        ? `${goal.title} ne prend pas.`
        : `${goal.title} est suivi, sans résultat.`
    }
  }
}

const SHOWN = 3

// The page's sentence: how each open goal goes, three at most; null without one
export const goalsLead = (open: ReadonlyArray<Pick<GoalView, 'title' | 'followed'>>) => {
  if (open.length === 0) {
    return null
  }
  const said = Arr.map(Arr.take(open, SHOWN), stateSentence)
  const more = open.length - SHOWN
  return Arr.join(more > 0 ? Arr.append(said, `Et ${more} de plus.`) : said, ' ')
}

// By when, and how far that is: D’ici le 25 avril 2027, dans 4 mois
export const byWords = (by: string, today: string) => {
  const days = daysBetween(today, by)
  const date = `D’ici le ${withYear(shortDate, by, today)}`
  return days < 0 ? `${date}, la date est passée` : `${date}, ${whenSaid(days)}`
}
