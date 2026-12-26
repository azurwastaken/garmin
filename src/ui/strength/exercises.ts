import { Array as Arr, String as Str } from 'effect'

import { fmt, plural } from '../../format.ts'
import type { LibraryEntry } from '../../strength/strength.ts'

// The exercises page's choices, without I/O: each exercise's kinds from where it is done, a search
// by words that ignores case and accents

export const KINDS = ['program', 'home', 'warmup', 'stretch'] as const
export type Kind = (typeof KINDS)[number]

export const KIND_LABEL: Record<Kind, string> = {
  program: 'Programme',
  home: 'Maison',
  warmup: 'Échauffement',
  stretch: 'Étirements',
}

// Where an exercise is done, as a kind: « Séance A · salle », a warm-up, a stretch, else a home session
const PROGRAM = /^Séance \S+ · (?:salle|maison)$/u

const kindOfPlace = (where: string): Kind => {
  if (PROGRAM.test(where)) {
    return 'program'
  }
  if (Str.startsWith(where, 'Échauffement')) {
    return 'warmup'
  }
  return Str.startsWith(where, 'Étirements') ? 'stretch' : 'home'
}

export const kindsOf = (entry: Pick<LibraryEntry, 'where'>): ReadonlyArray<Kind> =>
  Arr.dedupe(Arr.map(entry.where, kindOfPlace))

// Words as compared: lower case, without accents
const folded = (text: string) =>
  Str.replaceAll(/\p{Diacritic}/gu, '')(Str.toLowerCase(Str.normalize('NFD')(text)))

// The entries of a kind (all with null) whose name or cue holds every word typed
export const matching = (
  entries: ReadonlyArray<LibraryEntry>,
  text: string,
  kind: Kind | null
): ReadonlyArray<LibraryEntry> => {
  const words = Arr.filter(Str.split(folded(Str.trim(text)), /\s+/u), (word) => word !== '')
  return Arr.filter(entries, (entry) => {
    const haystack = folded(`${entry.name} ${entry.cue}`)
    return (
      (kind === null || kindsOf(entry).includes(kind)) &&
      Arr.every(words, (word) => Str.includes(haystack, word))
    )
  })
}

// How many entries each kind holds
export const kindCounts = (entries: ReadonlyArray<LibraryEntry>): Record<Kind, number> => ({
  program: Arr.filter(entries, (entry) => kindsOf(entry).includes('program')).length,
  home: Arr.filter(entries, (entry) => kindsOf(entry).includes('home')).length,
  warmup: Arr.filter(entries, (entry) => kindsOf(entry).includes('warmup')).length,
  stretch: Arr.filter(entries, (entry) => kindsOf(entry).includes('stretch')).length,
})

// How many exercises a choice leaves, out of how many
export const countWords = (found: number, total: number) => {
  if (found === 0) {
    return 'Aucun exercice pour ces choix.'
  }
  return found === total
    ? plural(found, 'exercice')
    : `${plural(found, 'exercice')} sur ${fmt(total)}`
}

// How many exercises a library search found, and how many of them are listed
export const foundWords = (count: number, shown: number) => {
  if (count === 0) {
    return 'Aucun exercice pour ces choix.'
  }
  return shown < count
    ? `${plural(count, 'exercice')}, les ${fmt(shown)} premiers ici`
    : plural(count, 'exercice')
}

// What an exercise works: its muscles, then those it works too
export const workedWords = (muscles: ReadonlyArray<string>, secondary: ReadonlyArray<string>) =>
  secondary.length === 0
    ? Arr.join(muscles, ', ')
    : `${Arr.join(muscles, ', ')}, aussi ${Arr.join(secondary, ', ')}`
