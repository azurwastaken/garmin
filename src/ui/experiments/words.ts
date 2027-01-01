import { Array as Arr, String as Str } from 'effect'

import { lengthWords } from '../../day/words.ts'
import { addDays, daysBetween } from '../../days.ts'
import { endOf, LEAST } from '../../experiments/experiment.ts'
import type { ExperimentInput, Metric, Sides } from '../../experiments/experiment.ts'
import type { ExperimentView } from '../../experiments/experiments.ts'
import { GAUGES } from '../../experiments/reading.ts'
import type { Unit } from '../../experiments/reading.ts'
import type { Outcome, State } from '../../experiments/state.ts'
import {
  dayMonth,
  fmt,
  namesSaid,
  numberWord,
  onDay,
  plural,
  shortDate,
  spanWords,
  withYear,
} from '../../format.ts'
import type { IconName } from '../kit/icons.ts'

// What /essais says of a trial: where it is, what its days came to, how to read them. A gap is never
// called an effect.

export type Compared = Extract<Outcome, { readonly kind: 'compared' }>

interface MetricWords {
  readonly icon: IconName
  readonly label: string
  // What its measures are, one a day
  readonly noun: 'jour' | 'nuit' | 'pesée'
  readonly how: string
}

export const METRICS: Record<Metric, MetricWords> = {
  sleep_score: {
    icon: 'moon',
    label: 'Score de sommeil',
    noun: 'nuit',
    how: 'On compare la moyenne des scores de sommeil.',
  },
  sleep_h: {
    icon: 'moon',
    label: 'Durée du sommeil',
    noun: 'nuit',
    how: 'On compare la durée moyenne de sommeil par nuit.',
  },
  hrv: {
    icon: 'heart-pulse',
    label: 'Variabilité cardiaque',
    noun: 'nuit',
    how: 'On compare la variabilité cardiaque moyenne des nuits mesurées.',
  },
  resting_hr: {
    icon: 'heart-pulse',
    label: 'Fréquence cardiaque au repos',
    noun: 'jour',
    how: 'On compare la fréquence cardiaque moyenne au repos sur les jours mesurés.',
  },
  steps: {
    icon: 'footprints',
    label: 'Nombre de pas',
    noun: 'jour',
    how: 'On compare le nombre moyen de pas par jour mesuré.',
  },
  weight_slope: {
    icon: 'weight',
    label: 'Évolution du poids',
    noun: 'pesée',
    how: 'On compare la variation du poids par semaine, estimée à partir des pesées de chaque période.',
  },
  goal_adherence: {
    icon: 'notebook-pen',
    label: 'Régularité d’un objectif',
    noun: 'jour',
    how: 'On compare la part des séances prévues que tu as faites dans chaque période.',
  },
  goal_volume: {
    icon: 'timer',
    label: 'Volume d’un objectif',
    noun: 'jour',
    how: 'On ramène le temps total consacré à ton objectif à une semaine de suivi.',
  },
}

const OF_TIMES =
  'Une durée manque. Pour les deux périodes, on compare le nombre de séances par semaine de suivi.'

// The plural starts at two: « 1,5 point »
const many = (count: number, noun: string) => (count >= 2 ? `${noun}s` : noun)

export const nounsOf = (metric: Metric, count: number) => plural(count, METRICS[metric].noun)

// « 5 nuits mesurées », « un jour mesuré »
const measuredOf = (metric: Metric, count: number, number = fmt(count)) => {
  const { noun } = METRICS[metric]
  const said = noun === 'jour' && number === 'une' ? 'un' : number
  return `${said} ${many(count, noun)} ${many(count, noun === 'jour' ? 'mesuré' : 'mesurée')}`
}

// What follows a figure, then what it is given by
const AFTER: Record<Unit, readonly [unit: string, per: string]> = {
  points: ['/ 100', ''],
  percent: ['%', ''],
  minutes: ['', ''],
  ms: ['ms', ''],
  bpm: ['bpm', ''],
  steps: ['pas', 'par jour'],
  kg_a_week: ['kg', 'par semaine'],
  minutes_a_week: ['', 'par semaine'],
  times_a_week: ['fois', 'par semaine'],
}

const isLength = (unit: Unit) => unit === 'minutes' || unit === 'minutes_a_week'

// A period's figure: « 72 » « / 100 », « 2 h 15 » « par semaine »
export const figureOf = (unit: Unit, value: number) => {
  const [small, per] = AFTER[unit]
  return {
    value: isLength(unit) ? lengthWords(value) : fmt(value, GAUGES[unit].digits),
    small,
    per,
  }
}

// How far apart, unsigned: « 6 points », « 65 min », « 1 h 05 par semaine »
const sizeOf = (unit: Unit, size: number) => {
  const { value, small, per } = figureOf(unit, size)
  if (unit === 'points' || unit === 'percent') {
    return `${value} ${many(size, 'point')}`
  }
  return unit === 'minutes'
    ? `${fmt(size)} min`
    : Arr.join(
        Arr.filter([value, small, per], (part) => part !== ''),
        ' '
      )
}

const signOf = (gap: number) => (gap > 0 ? '+' : '−')
export const gapWords = ({ unit, gap }: Compared) =>
  `${gap === 0 ? '' : signOf(gap)}${sizeOf(unit, Math.abs(gap))}`

const movedBy = (up: boolean, words: string) =>
  `a ${up ? 'augmenté' : 'baissé'} de ${words} pendant l’essai.`

// What the days say, past the threshold: a sentence a unit. words: how far apart they are
const MOVED: Record<
  Unit,
  (said: {
    readonly was: string
    readonly is: string
    readonly words: string
    readonly up: boolean
    readonly during: number
  }) => string
> = {
  points: ({ up, words }) => `Ton score de sommeil ${movedBy(up, words)}`,
  ms: ({ up, words }) => `Ta variabilité cardiaque ${movedBy(up, words)}`,
  bpm: ({ up, words }) => `Ta fréquence cardiaque au repos ${movedBy(up, words)}`,
  minutes: ({ up, words }) =>
    `Tu as dormi en moyenne ${words} de ${up ? 'plus' : 'moins'} par nuit pendant l’essai.`,
  steps: ({ up, words }) =>
    `Tu as fait en moyenne ${Str.replace(' par jour', '')(words)} de ${up ? 'plus' : 'moins'} par jour pendant l’essai.`,
  percent: ({ was, is }) => `Ta régularité est passée de ${was} % à ${is} %.`,
  minutes_a_week: ({ was, is }) =>
    `Le temps consacré à ton objectif est passé de ${was} à ${is} par semaine.`,
  times_a_week: ({ was, is, during }) =>
    `Tu as fait ${is} ${many(during, 'séance')} par semaine pendant l’essai, contre ${was} avant.`,
  kg_a_week: ({ was, is }) =>
    `La variation de ton poids est passée de ${was} à ${is} kg par semaine.`,
}

const comparedLead = ({ unit, before, during, gap }: Compared): string => {
  const words = sizeOf(unit, Math.abs(gap))
  if (gap === 0) {
    return 'Aucun écart entre les deux périodes.'
  }
  // A weight's two slopes are said whatever their gap
  if (Math.abs(gap) < GAUGES[unit].least && unit !== 'kg_a_week') {
    return `${words === '1 point' ? 'Un point' : words} d’écart, c’est trop peu pour trancher.`
  }
  const [was, is] = [figureOf(unit, before).value, figureOf(unit, during).value]
  return MOVED[unit]({ was, is, words, up: gap > 0, during })
}

const TOO_FEW = 'Il manque des mesures pour comparer les deux périodes.'
const SAVED = 'Ton essai est enregistré.'

// The page's first sentence. fresh: it was just decided here
export const leadOf = (
  { measure, state, to }: ExperimentView,
  today: string,
  fresh: boolean
): string => {
  switch (state.kind) {
    case 'planned': {
      return SAVED
    }
    case 'running': {
      const { measured, missing } = state
      if (missing === null) {
        return TOO_FEW
      }
      if (measured.during === 0) {
        return SAVED
      }
      return missing === 0
        ? `Tu pourras décider à partir du ${withYear(shortDate, addDays(to, 1), today)}.`
        : `Encore ${measuredOf(measure.metric, missing, numberWord(missing))} pour comparer les deux périodes.`
    }
    case 'over': {
      return state.result.kind === 'too_few' ? TOO_FEW : comparedLead(state.result)
    }
    case 'decided': {
      const kept = state.to === 'kept'
      return fresh
        ? `Tu as choisi ${kept ? 'de garder' : 'd’abandonner'} ce changement.`
        : `Tu as ${kept ? 'gardé' : 'abandonné'} ce changement ${onDay(state.on, today)}.`
    }
  }
}

const standsOf = (size: number, least: number) => {
  if (size < least) {
    return 'reste sous'
  }
  return size === least ? 'atteint' : 'dépasse'
}

const LEFT_TO_DECIDE = {
  keep: 'Tu peux garder ce changement si tu le souhaites.',
  drop: 'Tu peux abandonner cet essai si tu le souhaites.',
  inconclusive: 'Qu’as-tu ressenti\u00A0?',
}

export const adviceOf = (result: Outcome) => {
  if (result.kind === 'too_few') {
    return 'Tu peux décider en fonction de ton ressenti, même sans comparaison.'
  }
  const { unit, gap, says } = result
  const { least } = GAUGES[unit]
  return `L’écart ${standsOf(Math.abs(gap), least)} le seuil de ${sizeOf(unit, least)}. ${LEFT_TO_DECIDE[says]}`
}

// Under the measure's name, before its last day is over: how many there are, and what is still needed
export const progressOf = (metric: Metric, state: State) => {
  const waits = 'La comparaison commencera quand il y aura assez de mesures.'
  if (state.kind !== 'running') {
    return { count: null, text: waits }
  }
  const { measured, missing } = state
  const count = `${measuredOf(metric, measured.during)} pendant l’essai`
  if (missing !== null && measured.during === 0) {
    return { count, text: waits }
  }
  const { before, during } = LEAST[metric]
  const least =
    before === during
      ? `${nounsOf(metric, before)} de chaque côté`
      : `${nounsOf(metric, before)} avant l’essai et ${during} pendant`
  const still =
    missing === 0
      ? 'Le résultat sera disponible à la fin de l’essai.'
      : `Il faut au moins ${least}.`
  return {
    count,
    text: `La période de référence compte ${nounsOf(metric, measured.before)}. ${still}`,
  }
}

// Too few: what was measured, of what it takes
export const tooFewOf = (metric: Metric, days: number, { before, during }: Sides<number>) => {
  const least = LEAST[metric]
  return {
    title: `${measuredOf(metric, during)} sur ${days}`,
    text: `Il faut au moins ${measuredOf(metric, least.before)} avant l’essai et ${least.during} pendant. Tu en as ${before} avant et ${during} pendant.`,
  }
}

export const illWords = ({ before, during }: Sides<number>) => {
  const days = before + during
  const left = `${plural(days, 'jour')} de maladie ${many(days, 'écarté')}`
  if (before > 0 && during > 0) {
    return `${left}, ${before} avant et ${during} pendant l’essai.`
  }
  return `${left} ${before > 0 ? 'avant' : 'pendant'} l’essai.`
}

// Beside a regularity: less of it to do is no doing better
export const askedWords = (asked: NonNullable<Compared['asked']>) =>
  `Ton objectif demandait ${asked === 'less' ? 'moins' : 'plus'} pendant l’essai qu’avant.`

const WEEKS: Readonly<Record<number, string>> = { 14: 'deux semaines', 28: 'quatre semaines' }

// How the two figures are read, then what they do not say
export const howWords = (metric: Metric, { unit, gap }: Compared, days: number) => {
  const how = unit === 'times_a_week' ? OF_TIMES : METRICS[metric].how
  const chance = gap === 0 ? '' : 'Un écart de cette taille peut aussi venir du hasard. '
  return [
    `${how} Le seuil retenu est de ${sizeOf(unit, GAUGES[unit].least)}.`,
    `${chance}D’autres changements ont pu jouer pendant ces ${WEEKS[days] ?? `${days} jours`}.`,
  ]
}

// The days it was tried: fewer than foreseen when it was dropped on the way
export const triedDays = ({ state, ...one }: ExperimentView) =>
  daysBetween(one.from, endOf({ ...one, decision: state.kind === 'decided' ? state : null })) + 1

const decidedWord = (to: 'dropped' | 'kept') => (to === 'kept' ? 'Gardé' : 'Abandonné')

// Over its name
export const overWords = (one: ExperimentView, today: string) => {
  const { state } = one
  if (state.kind === 'planned' || state.kind === 'running') {
    return Str.capitalize(spanWords(dayMonth, one.from, one.to, today))
  }
  const word = state.kind === 'over' ? 'Essai terminé' : decidedWord(state.to)
  return `${word} · ${plural(triedDays(one), 'jour')}`
}

// Beside its name, in a list
export const rowWords = ({ state, from, to }: ExperimentView, today: string) => {
  const said = (day: string) => withYear(shortDate, day, today)
  switch (state.kind) {
    case 'planned': {
      return startWords(from, today)
    }
    case 'running': {
      return `En cours · jusqu’au ${said(to)}`
    }
    case 'over': {
      return 'À décider'
    }
    case 'decided': {
      return `${decidedWord(state.to)} · ${said(state.on)}`
    }
  }
}

export const startWords = (from: string, today: string) => `Commence ${onDay(from, today)}`

// « 19 oct. au 15 nov. »
export const periodWords = (from: string, to: string, today: string) =>
  Str.replace(/^du /u, '')(spanWords(dayMonth, from, to, today))

// Under the form's days, as they are typed
export const foreseenWords = (
  { from, days, baseline_days }: Pick<ExperimentInput, 'baseline_days' | 'days' | 'from'>,
  today: string
) => {
  const tried = Str.capitalize(spanWords(dayMonth, from, addDays(from, days - 1), today))
  const reference = periodWords(addDays(from, -baseline_days), addDays(from, -1), today)
  return Str.replace(/\.?$/u, '.')(`${tried}, à comparer à la période du ${reference}`)
}

// What leaves for Claude, named before it does
export const leavesWords = (leaves: ReadonlyArray<string>) =>
  `Si tu continues, ${namesSaid(leaves)} seront ${leaves.length > 1 ? 'envoyés' : 'envoyées'} à Anthropic. Tu choisiras ensuite ce que tu veux essayer.`
