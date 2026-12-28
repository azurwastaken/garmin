import { Array as Arr, Option, String as Str } from 'effect'

import { minutesSaid } from '../../day/words.ts'
import { daysBetween } from '../../days.ts'
import { clock, fmt, hours, numberWord, shortDate, spanWords, withYear } from '../../format.ts'
import { isHeld, isHolding, shareOf, shortOf } from '../../goals/adherence.ts'
import type {
  ActionAdherence,
  Adherence,
  DayState,
  DoseAdvice,
  Rate,
  Series,
  ShownState,
  Verdict,
  Volume,
} from '../../goals/adherence.ts'
import { isOutOfReach } from '../../goals/challenges.ts'
import type { ChallengeSeen } from '../../goals/challenges.ts'
import { amountWords, doseOf } from '../../goals/goal.ts'
import type { Action, ActionInput, Check, Dose, Goal, Metric } from '../../goals/goal.ts'
import { isSession, timesWords } from '../../goals/levers.ts'
import type { Nudge } from '../../goals/nudge.ts'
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

// What the data say of today: Couché à 23:12, Cette nuit 7 h 30, 8 240 pas
export const nowWords = (metric: Metric, value: number) => {
  const said = valueWords(metric, value)
  if (metric === 'bedtime') {
    return `Couché à ${said}`
  }
  return metric === 'sleep_h' ? `Cette nuit ${said}` : said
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

// A measure's value: 71,5 kg; 4
export const withUnit = (value: number, unit: string) =>
  unit === '' ? fmt(value, 2) : amountWords(value, unit)

// The days kept of the days due: 5 sur 7; null when nothing was due
export const rateWords = (rate: Rate) => (rate.due === 0 ? null : `${rate.done} sur ${rate.due}`)

// A figure of an action's last seven days, and what it is out of; null when nothing was asked
interface Figure {
  readonly figure: string
  readonly of: string | null
}

// The days that held of those due, never more: 4, sur 5
export const regularWords = ({ done, due }: Rate): Figure => {
  if (due === 0) {
    return { figure: done === 0 ? '–' : `${done}`, of: null }
  }
  return { figure: `${Math.min(done, due)}`, of: `sur ${due}` }
}

// How much was done of what was asked: 2 h 25, sur 3 h 45; 35, sur 100 pages
export const volumeWords = ({ done, due, unit }: Volume): Figure => {
  if (unit === 'min') {
    return { figure: minutesSaid(done), of: due === 0 ? null : `sur ${minutesSaid(due)}` }
  }
  return { figure: fmt(done, 1), of: due === 0 ? unit : `sur ${fmt(due, 1)} ${unit}` }
}

// Words cut short for the eye, and whole for a screen reader
export interface Shortened {
  readonly shown: string
  readonly said: string
}

// The finished weeks in a row, over the last of them
export const seriesWords = (weeks: number) => {
  if (weeks === 0) {
    return 'Semaine dernière'
  }
  return weeks === 1 ? '1 semaine tenue' : `${weeks} semaines de suite`
}

// The days and the weeks of an action without a dose, in one line: Régularité · 4 sur 5 · 2 sem. de suite
export const regularLine = (rate: Rate, weeks: number): string | Shortened => {
  const { figure, of } = regularWords(rate)
  const line = `Régularité · ${of === null ? figure : `${figure} ${of}`}`
  return weeks === 0
    ? line
    : {
        shown: `${line} · ${weeks === 1 ? '1 sem. tenue' : `${weeks} sem. de suite`}`,
        said: `${line} · ${seriesWords(weeks)}`,
      }
}

// A step of a dose to propose: what its last days say, and what taking it does
export const adviceWords = ({ way, to, whole }: DoseAdvice, { target, unit }: Dose) => {
  const asked = amountWords(target, unit)
  const said =
    whole.done === 0
      ? `tu n’as pas atteint ${asked}`
      : `tu as atteint ${asked} ${whole.done} fois sur ${whole.due}`
  return {
    why: `Sur les 14 derniers jours, ${said}.`,
    act: `${way === 'up' ? 'Monter' : 'Descendre'} à ${amountWords(to, unit)}`,
  }
}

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

// Where the days of a checked action come from: the food diary, or the watch
export const readWords = (metric: Metric) =>
  metric === 'meals_logged' || metric === 'protein_g'
    ? {
        icon: 'utensils' as const,
        said: 'Lu dans tes repas notés',
        note: 'Les jours suivent les repas que tu notes.',
      }
    : {
        icon: 'watch' as const,
        said: 'Lu sur ta montre',
        note: 'Mesure de la montre. Les jours se mettent à jour à la synchronisation.',
      }

// An action of a plan: when, how often, and how the data check it
export const planActionWords = (action: ActionInput) => {
  const dose = doseOf(action)
  return Arr.join(
    [
      `${action.cue}. ${action.per_week} fois par semaine`,
      ...(action.check === null ? [] : [checkWords(action.check)]),
      ...(dose === null
        ? []
        : [
            `version courte ${amountWords(dose.short, dose.unit)}, pas de ${amountWords(dose.step, dose.unit)}`,
          ]),
    ],
    ', '
  )
}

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
  before: 'pas compté',
}

// What was noted on a day gone by, over the fields that write it again
export const replacedWords = (amount: number | null, unit: string) => {
  const minutes = unit === 'min'
  if (amount === null) {
    return `Aucune ${minutes ? 'durée' : 'quantité'} notée ce jour-là.`
  }
  const so = amountWords(amount, unit)
  if (!minutes) {
    return `Tu as noté ${so}. Une nouvelle saisie remplace ce total.`
  }
  return amount < 2
    ? `${so} déjà notée. La nouvelle durée la remplacera.`
    : `${so} déjà notées. La nouvelle durée les remplacera.`
}

// All a week asked was done: Tu as tenu les cinq séances prévues.
const heldWords = (due: number, unit: string) => {
  if (unit === 'min') {
    return due > 1
      ? `Tu as tenu les ${numberWord(due)} séances prévues.`
      : 'Tu as tenu la séance prévue.'
  }
  return due > 1 ? `Tu as tenu les ${numberWord(due)} jours prévus.` : 'Tu as tenu le jour prévu.'
}

const passedWords = (weeks: number) => {
  if (weeks === 0) {
    return 'Cette semaine ne compte pas dans ta série.'
  }
  return weeks === 1
    ? 'Cette semaine ne compte pas. Ta série reste à une semaine.'
    : `Moins de la moitié des jours sont renseignés. Ta série reste à ${weeks} semaines.`
}

// How the last finished week stands in the row, of an action whose dose has this unit
export const standingWords = (
  {
    weeks,
    last: { rate, stands },
  }: {
    readonly weeks: number
    readonly last: Pick<NonNullable<Series['last']>, 'rate' | 'stands'>
  },
  unit: string
) => {
  switch (stands) {
    case 'held': {
      return heldWords(rate.due, unit)
    }
    case 'joker': {
      return `Un joker a protégé ta série la semaine dernière. Le total reste à ${rate.done} sur ${rate.due}.`
    }
    case 'lost': {
      return 'Tu n’avais plus de joker. Ta série repart de zéro.'
    }
    case 'missed': {
      return 'Ta série commencera à la prochaine semaine tenue.'
    }
    case 'passed': {
      return passedWords(weeks)
    }
  }
}

// tone null: neither held nor to change yet
interface Short {
  readonly tone: 'good' | 'wait' | 'bad' | null
  readonly word: string
}

const HOLDS: Short = { tone: 'good', word: 'Ça tient' }
const TO_ADJUST: Short = { tone: 'wait', word: 'À ajuster' }

const CHALLENGE_SHORT: Readonly<Record<ChallengeSeen['state'], Short>> = {
  active: { tone: null, word: 'Défi en cours' },
  won: HOLDS,
  expired: { tone: null, word: 'Défi terminé' },
}

// What is tried on it, or asked about it, before how its method goes; not on an action that left it, of
// which its card says nothing either, nor of a challenge won once the rhythm is lost again
const nudgeShort = (nudge: Nudge, adherence: Adherence): Short | null => {
  switch (nudge.kind) {
    case 'challenge': {
      const { action: tried, state } = nudge.challenge
      const isThere = Arr.some(adherence.actions, ({ action }) => action.id === tried)
      return isThere && (state !== 'won' || isHolding(adherence)) ? CHALLENGE_SHORT[state] : null
    }
    case 'comeback': {
      return HOLDS
    }
    case 'ask': {
      return TO_ADJUST
    }
    case 'lever':
    case 'step': {
      return null
    }
  }
}

// A goal's state in a few words, for the list beside the detail
export const shortWords = ({ followed }: Pick<GoalView, 'followed'>): Short => {
  const verdict = followed?.verdict ?? null
  if (followed === null || verdict === null) {
    return { tone: 'wait', word: 'Sans méthode' }
  }
  const short = followed.nudge && nudgeShort(followed.nudge, followed.adherence)
  if (short !== null) {
    return short
  }
  switch (verdict.kind) {
    case 'early': {
      return { tone: 'wait', word: 'Vient de commencer' }
    }
    case 'unknown': {
      return { tone: 'wait', word: 'Trop peu de données' }
    }
    case 'keep': {
      return HOLDS
    }
    case 'adapt': {
      return TO_ADJUST
    }
    case 'change': {
      return { tone: 'bad', word: 'À changer' }
    }
  }
}

// How an open goal goes, in one sentence: Lire tient bien.
const stateSentence = (goal: Said) => {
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

// The calendar week of an action ticked by hand: held, or the times still to go; null once the days left
// are too few for them
const weekSentence = ({ action, this_week: week }: ActionAdherence) => {
  const { done, due } = week.rate
  if (isHeld(week.rate)) {
    const many = due > 1 ? `tes ${timesWords(action, due)}` : 'ta séance'
    return isSession(action) ? `Tu as tenu ${many} cette semaine.` : 'Ta semaine est tenue.'
  }
  const left = due - done
  return left > 0 && shortOf(week) <= 0
    ? `Encore ${timesWords(action, left)} pour tenir ta semaine.`
    : null
}

// « atteindre cinq séances », « tenir trois fois »: what can no longer be
export const reachWords = (action: Pick<Action, 'dose'>, count: number) =>
  `${isSession(action) ? 'atteindre' : 'tenir'} ${timesWords(action, count)}`

// « un jour », « quatre jours », « 26 jours »
export const daysWords = (count: number) =>
  count === 1 ? 'un jour' : `${numberWord(count) ?? fmt(count)} jours`

// A week that can no longer be held, and what is left of it
const lostSentence = ({ action, this_week: { days, rate } }: ActionAdherence) => {
  const open = Arr.filter(days, ({ state }) => state === 'open').length
  const lost = `Tu ne peux plus ${reachWords(action, rate.due)} cette semaine.`
  return open === 0 ? lost : `Il reste ${daysWords(open)}. ${lost}`
}

// After the times of a challenge, when only their whole length counts: une séance entière, deux fois à la
// cible
export const wholeWords = (
  { whole }: ChallengeSeen,
  action: Pick<Action, 'dose'>,
  count: number
) => {
  if (!whole) {
    return ''
  }
  return isSession(action) ? ` entière${count > 1 ? 's' : ''}` : ' à la cible'
}

const doneWords = (challenge: ChallengeSeen, action: Action) =>
  `${timesWords(action, challenge.rate.done)}${wholeWords(challenge, action, challenge.rate.done)}`

const activeSentence = (challenge: ChallengeSeen, action: Action, today: string) => {
  const { from, until, rate } = challenge
  if (isOutOfReach(challenge)) {
    return 'Tu peux continuer à ton rythme.'
  }
  if (rate.done > 0) {
    return `Tu as déjà tenu ${doneWords(challenge, action)}.`
  }
  return from === today
    ? 'Ton défi commence aujourd’hui.'
    : `Ton défi se termine le ${withYear(shortDate, until, today)}.`
}

// Seven days of trying, under way or as they ended
const challengeSentence = (challenge: ChallengeSeen, action: Action, today: string) => {
  const { from, rate } = challenge
  if (challenge.state === 'won') {
    const times =
      isSession(action) && rate.due > 1
        ? `tes ${timesWords(action, rate.due)}${wholeWords(challenge, action, rate.due)}`
        : 'ton défi'
    return `Tu as tenu ${times} en ${daysWords(daysBetween(from, challenge.over) + 1)}.`
  }
  if (challenge.state === 'active') {
    return activeSentence(challenge, action, today)
  }
  return rate.done === 0
    ? 'Ton défi de sept jours est terminé.'
    : `${Str.capitalize(doneWords(challenge, action))} sur ${numberWord(rate.due)} en sept jours.`
}

type Said = Pick<GoalView, 'title' | 'followed'>

// What its card says to do next, when that is what matters of a goal; null: how it goes says more
const nudgeSentence = (
  nudge: Nudge,
  actions: ReadonlyArray<ActionAdherence>,
  today: string
): string | null => {
  switch (nudge.kind) {
    case 'challenge': {
      const { challenge } = nudge
      const row = Arr.findFirst(actions, ({ action }) => action.id === challenge.action)
      return Option.match(row, {
        onNone: () => null,
        onSome: ({ action }) => challengeSentence(challenge, action, today),
      })
    }
    case 'comeback': {
      return 'Tes deux dernières semaines tiennent.'
    }
    case 'ask': {
      const [row, ...more] = actions
      return row === undefined || more.length > 0 ? null : lostSentence(row)
    }
    case 'lever':
    case 'step': {
      return null
    }
  }
}

// A goal alone: what is tried or asked, else the week of its one action, unless its method asks for a
// decision
const aloneSentence = (open: ReadonlyArray<Said>, today: string): string | null => {
  const [goal, ...others] = open
  const followed = goal?.followed ?? null
  if (followed === null || others.length > 0) {
    return null
  }
  const {
    nudge,
    adherence: { actions },
  } = followed
  const nudged = nudge && nudgeSentence(nudge, actions, today)
  if (nudged !== null) {
    return nudged
  }
  const [row, ...more] = actions
  const decides = ['adapt', 'change'].includes(followed.verdict?.kind ?? '')
  return row === undefined || more.length > 0 || decides || row.action.check !== null
    ? null
    : weekSentence(row)
}

const SHOWN = 3

// The page's sentence: a goal alone, else how each open goal goes, three at most; null without one
export const goalsLead = (open: ReadonlyArray<Said>, today: string) => {
  if (open.length === 0) {
    return null
  }
  const alone = aloneSentence(open, today)
  if (alone !== null) {
    return alone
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
