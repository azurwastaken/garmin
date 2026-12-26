import { Array as Arr, Option, String as Str } from 'effect'

import { plainArea } from '../../anatomy/area.ts'
import { addDays, daysBetween } from '../../days.ts'
import { dayWords, numberWord, ofWords } from '../../format.ts'
import { painTrend } from '../../journal/history.ts'
import type { StructureTrend } from '../../journal/history.ts'
import { PAIN_CAP, PAIN_DAYS, PAIN_STOP, painZone } from '../../morning/decision.ts'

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

// The note before the latest, when there is one
const previousOf = (trend: Pick<StructureTrend, 'series'>) =>
  Arr.get(trend.series, -2 + trend.series.length)

type Trend = Pick<StructureTrend, 'latest_pain' | 'last_day' | 'series'>

// What an area does since the note before: « va mieux, 4 sur 10 contre 7 lundi 30 novembre »
const trendClause = (trend: Trend, plural: boolean, today: string) =>
  Option.match(previousOf(trend), {
    onNone: () =>
      `${plural ? 'sont' : 'est'} à ${trend.latest_pain} sur 10 depuis ta note ${ofWords(dayWords(trend.last_day, today))}`,
    onSome: (before) => {
      const against = `${trend.latest_pain} sur 10 contre ${before.pain} ${dayWords(before.day, today)}`
      switch (painTrend(trend.series)) {
        case 'better': {
          return `${plural ? 'vont' : 'va'} mieux, ${against}`
        }
        case 'worse': {
          return `${plural ? 'font' : 'fait'} plus mal, ${against}`
        }
        case 'steady': {
          return `${plural ? 'restent' : 'reste'} à ${trend.latest_pain} sur 10 depuis ${dayWords(before.day, today)}`
        }
      }
    },
  })

// « Deux autres zones sont notées, plus légères. »
const othersSaid = (others: ReadonlyArray<Trend>, worst: number) => {
  if (others.length === 0) {
    return ''
  }
  const lighter = Arr.every(others, (other) => other.latest_pain < worst)
  if (others.length === 1) {
    return ` Une autre zone est notée${lighter ? ', plus légère' : ''}.`
  }
  const count = numberWord(others.length)
  const rest = lighter ? ', plus légères' : ''
  return count === undefined
    ? ` Il y a aussi ${others.length} autres zones notées${rest}.`
    : ` ${Str.capitalize(count)} autres zones sont notées${rest}.`
}

// `label` as structureLabel writes it, null for an area the catalog does not name
type LeadTrend = Trend & { readonly label: string | null }

// The days since an area's last note when it is older than the days the home counts (PAIN_DAYS):
// its advice then waits for a fresh note. Null for a note within them.
export const noteAge = (trend: Pick<StructureTrend, 'last_day'>, today: string): number | null =>
  trend.last_day < addDays(today, 1 - PAIN_DAYS) ? daysBetween(trend.last_day, today) : null

// The areas noted within the days the home counts first, each part in its order (the worst now
// first)
export const freshFirst = <T extends Pick<StructureTrend, 'last_day'>>(
  structures: ReadonlyArray<T>,
  today: string
): Array<T> => {
  const fresh = (trend: T) => noteAge(trend, today) === null
  return [...Arr.filter(structures, fresh), ...Arr.filter(structures, (trend) => !fresh(trend))]
}

// The page's sentence: the area that hurts most now, how it goes, and how many others there are;
// an area whose last note is old is asked about instead
export const bodyLead = (
  structures: ReadonlyArray<LeadTrend>,
  days: number,
  today: string
): string => {
  const [worst, ...others] = freshFirst(structures, today)
  if (worst === undefined) {
    return `Rien ne t’a fait mal ces ${days} derniers jours.`
  }
  if (worst.latest_pain === 0) {
    return 'Plus rien ne te fait mal à ta dernière note.'
  }
  // Said as the home says it (plainArea): « ton mollet droit »
  const area = (worst.label === null ? null : plainArea(worst.label)) ?? {
    said: 'une zone hors du modèle',
    plural: false,
    pronoun: 'elle',
  }
  const subject = Str.capitalize(area.said)
  const rest = othersSaid(others, worst.latest_pain)
  if (noteAge(worst, today) !== null) {
    const was = area.plural ? 'étaient' : 'était'
    const is = area.plural ? 'sont' : 'est'
    return `${subject} ${was} à ${worst.latest_pain} sur 10 ${dayWords(worst.last_day, today)}. Où en ${is}-${area.pronoun} ?${rest}`
  }
  return `${subject} ${trendClause(worst, area.plural, today)}.${rest}`
}

// A row's trend in a few words: « En baisse, 7 puis 4 », « Une note »
export const trendWords = (trend: Pick<StructureTrend, 'latest_pain' | 'series'>) =>
  Option.match(previousOf(trend), {
    onNone: () => 'Une note',
    onSome: (before) => {
      switch (painTrend(trend.series)) {
        case 'better': {
          return `En baisse, ${before.pain} puis ${trend.latest_pain}`
        }
        case 'worse': {
          return `En hausse, ${before.pain} puis ${trend.latest_pain}`
        }
        case 'steady': {
          return `Stable à ${trend.latest_pain}`
        }
      }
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
