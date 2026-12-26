import { Array as Arr, Option, Order, String as Str } from 'effect'

import { plainArea } from '../../anatomy/area.ts'
import { addDays, daysBetween } from '../../days.ts'
import { dayWords, numberWord, ofWords } from '../../format.ts'
import { painTrend } from '../../journal/history.ts'
import type { StructureTrend } from '../../journal/history.ts'
import { PAIN_CAP, PAIN_DAYS, PAIN_STOP, painLevel, painZone } from '../../morning/decision.ts'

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

// The first of the days the home counts a pain over (PAIN_DAYS)
const countedFrom = (today: string) => addDays(today, 1 - PAIN_DAYS)

// The days since the last note of a pain still there, once that note is older than the days the
// home counts: its advice then waits for a fresh one. Null within them, and for a pain closed at 0,
// which asks for nothing.
export const noteAge = (
  trend: Pick<StructureTrend, 'last_day' | 'latest_pain'>,
  today: string
): number | null =>
  trend.latest_pain > 0 && trend.last_day < countedFrom(today)
    ? daysBetween(trend.last_day, today)
    : null

// What hurts first, then what waits for a fresh note, then what no longer hurts, each part in its
// order (the worst now first)
export const openFirst = <T extends Pick<StructureTrend, 'last_day' | 'latest_pain'>>(
  structures: ReadonlyArray<T>,
  today: string
): Array<T> => {
  const rank = (trend: T) => {
    if (trend.latest_pain === 0) {
      return 2
    }
    return noteAge(trend, today) === null ? 0 : 1
  }
  return Arr.sort(structures, Order.mapInput(Order.Number, rank))
}

// The page's sentence: the area that hurts most now, how it goes, and how many others there are;
// an area whose last note is old is asked about instead
export const bodyLead = (
  structures: ReadonlyArray<LeadTrend>,
  days: number,
  today: string
): string => {
  const [worst, ...others] = openFirst(structures, today)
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

// What an area does to a run, as the home decides it (morning/decision.ts): its latest note, and
// its worst of the days that count
const levelOf = (
  trend: Pick<StructureTrend, 'latest_pain' | 'series'>,
  region: string | null,
  today: string
) =>
  painLevel({
    zone: painZone(region),
    latest: trend.latest_pain,
    worst: Arr.reduce(
      Arr.filter(trend.series, (note) => note.day >= countedFrom(today)),
      0,
      (worst, note) => Math.max(worst, note.pain)
    ),
  })

// The same in a word or two, for a row of the list: what it allows a run
export const physioShort = (
  trend: Pick<StructureTrend, 'latest_pain' | 'series'>,
  region: string | null,
  today: string
): string => {
  if (trend.latest_pain === 0) {
    return 'Reprends en douceur'
  }
  if (painZone(region) === 'unloaded') {
    return 'Sans effet sur la course'
  }
  switch (levelOf(trend, region, today)) {
    case 'stop': {
      return 'Pas de course'
    }
    case 'cap': {
      return 'Course en facile'
    }
    case 'watch':
    case 'none': {
      return 'Tu peux courir'
    }
  }
}

// What a physio's rule of thumb makes of an area, by what a run does to its region: the home page's
// rules (levelOf, the pain-monitoring model). Never a diagnosis.
export const physioSays = (
  trend: Pick<StructureTrend, 'latest_pain' | 'series'>,
  region: string | null,
  today: string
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
  const zone = painZone(region)
  if (zone === 'unloaded') {
    return `Sans effet sur la course. En renfo, évite ce qui la réveille.${watch}`
  }
  switch (levelOf(trend, region, today)) {
    case 'stop': {
      return `Pas de course tant qu’elle est à ${PAIN_STOP} ou plus. Si elle ne baisse pas en une semaine, montre-la à un kiné.`
    }
    case 'cap': {
      return zone === 'trunk'
        ? 'Course en facile seulement. Si elle ne baisse pas en une semaine, montre-la à un kiné.'
        : `Course en facile seulement, arrête si elle dépasse ${PAIN_CAP}. Elle doit être retombée le lendemain matin.${watch}`
    }
    case 'watch':
    case 'none': {
      return `Tu peux courir. Arrête si elle dépasse ${PAIN_CAP} pendant l’effort.${watch}`
    }
  }
}
