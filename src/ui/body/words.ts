import { Array as Arr, Option, String as Str } from 'effect'

import { areaOf } from '../../anatomy/area.ts'
import { addDays } from '../../days.ts'
import { longDay, withYear } from '../../format.ts'
import type { StructureTrend } from '../../journal/history.ts'
import { PAIN_CAP, PAIN_STOP, painZone } from '../../morning/decision.ts'

// What the body map says in French, without I/O: a pain's level in a word, its trend, the page's
// sentence, and what a physio's rule of thumb makes of it. Never a diagnosis.

// A pain's level in a word, as the scale shows it under its steps
export const levelWord = (pain: number) => {
  if (pain === 0) {
    return 'plus rien'
  }
  if (pain <= 3) {
    return 'légère'
  }
  return pain <= 6 ? 'modérée' : 'forte'
}

// hier, aujourd’hui, else the day in full (its year when not this one)
export const dayWords = (day: string, today: string) => {
  if (day === today) {
    return 'aujourd’hui'
  }
  return day === addDays(today, -1) ? 'hier' : withYear(longDay, day, today)
}

// « de mardi 15 décembre », « d’hier »
const ofDay = (day: string, today: string) => {
  const said = dayWords(day, today)
  return /^[ah]/u.test(said) ? `d’${said}` : `de ${said}`
}

// The note before the latest, when there is one
const previousOf = (trend: Pick<StructureTrend, 'series'>) =>
  Arr.get(trend.series, -2 + trend.series.length)

type Trend = Pick<StructureTrend, 'latest_pain' | 'last_day' | 'series'>

// What an area does since the note before: « va mieux, 4 sur 10 contre 7 lundi 30 novembre »
const trendClause = (trend: Trend, plural: boolean, today: string) =>
  Option.match(previousOf(trend), {
    onNone: () =>
      `${plural ? 'sont' : 'est'} à ${trend.latest_pain} sur 10 depuis ta note ${ofDay(trend.last_day, today)}`,
    onSome: (before) => {
      const against = `${trend.latest_pain} sur 10 contre ${before.pain} ${dayWords(before.day, today)}`
      if (trend.latest_pain < before.pain) {
        return `${plural ? 'vont' : 'va'} mieux, ${against}`
      }
      if (trend.latest_pain > before.pain) {
        return `${plural ? 'font' : 'fait'} plus mal, ${against}`
      }
      return `${plural ? 'restent' : 'reste'} à ${trend.latest_pain} sur 10 depuis ${dayWords(before.day, today)}`
    },
  })

const COUNTS = ['', 'Une', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf']

// « Deux autres zones sont notées, plus légères. »
const othersSaid = (others: ReadonlyArray<Trend>, worst: number) => {
  if (others.length === 0) {
    return ''
  }
  const lighter = Arr.every(others, (other) => other.latest_pain < worst)
  if (others.length === 1) {
    return ` Une autre zone est notée${lighter ? ', plus légère' : ''}.`
  }
  const count = COUNTS[others.length]
  const rest = lighter ? ', plus légères' : ''
  return count === undefined
    ? ` Il y a aussi ${others.length} autres zones notées${rest}.`
    : ` ${count} autres zones sont notées${rest}.`
}

type LeadTrend = Trend & Pick<StructureTrend, 'side'> & { readonly french: string | null }

// The page's sentence: the area that hurts most now, how it goes, and how many others there are
export const bodyLead = (
  structures: ReadonlyArray<LeadTrend>,
  days: number,
  today: string
): string => {
  const [worst, ...others] = structures
  if (worst === undefined) {
    return `Rien ne t’a fait mal ces ${days} derniers jours.`
  }
  if (worst.latest_pain === 0) {
    return 'Plus rien ne te fait mal à ta dernière note.'
  }
  const area =
    worst.french === null
      ? { said: 'une zone hors du modèle', plural: false }
      : areaOf(worst.french, worst.side)
  return `${Str.capitalize(area.said)} ${trendClause(worst, area.plural, today)}.${othersSaid(others, worst.latest_pain)}`
}

// A row's trend in a few words: « En baisse, 7 puis 4 », « Une note »
export const trendWords = (trend: Pick<StructureTrend, 'latest_pain' | 'series'>) =>
  Option.match(previousOf(trend), {
    onNone: () => 'Une note',
    onSome: (before) => {
      if (trend.latest_pain < before.pain) {
        return `En baisse, ${before.pain} puis ${trend.latest_pain}`
      }
      return trend.latest_pain > before.pain
        ? `En hausse, ${before.pain} puis ${trend.latest_pain}`
        : `Stable à ${trend.latest_pain}`
    },
  })

// The same in a word or two, for a row of the list: what it allows a run
export const physioShort = (
  trend: Pick<StructureTrend, 'latest_pain'>,
  region: string | null
): string => {
  const pain = trend.latest_pain
  if (pain === 0) {
    return 'Reprends en douceur'
  }
  switch (painZone(region)) {
    case 'lower_limb': {
      if (pain >= PAIN_STOP) {
        return 'Pas de course'
      }
      return pain >= PAIN_CAP ? 'Course en facile' : 'Tu peux courir'
    }
    case 'trunk': {
      return pain >= PAIN_STOP ? 'Course en facile' : 'Tu peux courir'
    }
    case 'unloaded': {
      return 'Sans effet sur la course'
    }
  }
}

// What a physio's rule of thumb makes of an area's latest pain, by what a run does to its region:
// the home page's rules (morning/decision.ts, the pain-monitoring model). Never a diagnosis.
export const physioSays = (
  trend: Pick<StructureTrend, 'latest_pain' | 'series'>,
  region: string | null
): string => {
  const pain = trend.latest_pain
  const rising = Option.match(previousOf(trend), {
    onNone: () => false,
    onSome: (before) => pain - before.pain >= 2,
  })
  const watch = rising ? ' Elle monte, montre-la à un kiné si ça continue.' : ''
  if (pain === 0) {
    return 'Plus de douleur à ta dernière note. Reprends en douceur.'
  }
  switch (painZone(region)) {
    case 'lower_limb': {
      if (pain >= PAIN_STOP) {
        return `Pas de course tant qu’elle est à ${PAIN_STOP} ou plus. Si elle ne baisse pas en une semaine, montre-la à un kiné.`
      }
      return pain >= PAIN_CAP
        ? `Course en facile seulement, arrête si elle dépasse ${PAIN_CAP}. Elle doit être retombée le lendemain matin.${watch}`
        : `Tu peux courir. Arrête si elle dépasse ${PAIN_CAP} pendant l’effort.${watch}`
    }
    case 'trunk': {
      return pain >= PAIN_STOP
        ? `Course en facile seulement. Si elle ne baisse pas en une semaine, montre-la à un kiné.`
        : `Tu peux courir. Arrête si elle dépasse ${PAIN_CAP} pendant l’effort.${watch}`
    }
    case 'unloaded': {
      return `Sans effet sur la course. En renfo, évite ce qui la réveille.${watch}`
    }
  }
}
