import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { structureLabel } from '../../anatomy/catalog.ts'
import { dayWords } from '../../format.ts'

import {
  bodyLead,
  levelWord,
  noteAge,
  openFirst,
  physioSays,
  physioShort,
  trendWords,
} from './words.ts'

// What the body map says, over made-up pains

const TODAY = '2026-12-26'

const series = (...pains: ReadonlyArray<readonly [string, number]>) =>
  Arr.map(pains, ([day, pain]) => ({ day, pain }))

// An area's trend as the history gives it: its last note is its latest pain
const trend = (
  french: string | null,
  side: 'left' | 'right' | 'midline',
  ...pains: ReadonlyArray<readonly [string, number]>
) => {
  const all = series(...pains)
  const last = all.at(-1) ?? { day: TODAY, pain: 0 }
  const label = french === null ? null : structureLabel(french, side)
  return { label, side, latest_pain: last.pain, last_day: last.day, series: all }
}

describe('a pain in words', () => {
  test('names its level as the scale does', () => {
    expect(Arr.map([0, 1, 3, 4, 6, 7, 10], (pain) => levelWord(pain))).toStrictEqual([
      'plus rien',
      'légère',
      'légère',
      'modérée',
      'modérée',
      'forte',
      'forte',
    ])
  })

  test('says a day near today by its name, a far one in full, another year’s with its year', () => {
    expect(dayWords(TODAY, TODAY)).toBe('aujourd’hui')
    expect(dayWords('2026-12-25', TODAY)).toBe('hier')
    expect(dayWords('2026-12-15', TODAY)).toBe('mardi 15 décembre')
    expect(dayWords('2025-12-15', TODAY)).toBe('lundi 15 décembre 2025')
  })

  test('says a row’s trend from the note before', () => {
    expect(trendWords(trend('x', 'left', ['2026-12-01', 7], ['2026-12-07', 4]))).toBe(
      'En baisse, 7 puis 4'
    )
    expect(trendWords(trend('x', 'left', ['2026-12-01', 3], ['2026-12-07', 6]))).toBe(
      'En hausse, 3 puis 6'
    )
    expect(trendWords(trend('x', 'left', ['2026-12-01', 4], ['2026-12-07', 4]))).toBe('Stable à 4')
    expect(trendWords(trend('x', 'left', ['2026-12-07', 4]))).toBe('Une note')
  })
})

describe('the page’s sentence', () => {
  test('says when nothing hurt over the period', () => {
    expect(bodyLead([], 30, TODAY)).toBe('Rien ne t’a fait mal ces 30 derniers jours.')
    expect(bodyLead([], 7, TODAY)).toBe('Rien ne t’a fait mal ces 7 derniers jours.')
  })

  test('says an area better, worse or the same against the note before', () => {
    expect(
      bodyLead(
        [trend('vaste latéral (quadriceps)', 'right', ['2026-12-19', 5], ['2026-12-25', 3])],
        30,
        TODAY
      )
    ).toBe('Ton quadriceps droit va mieux, 3 sur 10 contre 5 samedi 19 décembre.')
    expect(bodyLead([trend('rotule', 'left', ['2026-12-25', 2], [TODAY, 6])], 30, TODAY)).toBe(
      'Ta rotule gauche fait plus mal, 6 sur 10 contre 2 hier.'
    )
    expect(
      bodyLead([trend('ligaments croisés', 'right', ['2026-12-20', 4], [TODAY, 4])], 30, TODAY)
    ).toBe('Tes ligaments croisés droits restent à 4 sur 10 depuis dimanche 20 décembre.')
  })

  test('says an area noted once since its note', () => {
    expect(bodyLead([trend('tendon d’Achille', 'left', ['2026-12-20', 5])], 30, TODAY)).toBe(
      'Ton tendon d’Achille gauche est à 5 sur 10 depuis ta note de dimanche 20 décembre.'
    )
    expect(bodyLead([trend('tendon d’Achille', 'left', ['2026-12-25', 5])], 30, TODAY)).toBe(
      'Ton tendon d’Achille gauche est à 5 sur 10 depuis ta note d’hier.'
    )
  })

  // The home counts the pains of the last 7 days: an older note gives no advice, it is asked about
  test('asks about an area whose last note is older than the days the home counts', () => {
    const achilles = trend('tendon d’Achille', 'left', ['2026-12-15', 5])
    expect(bodyLead([achilles], 30, TODAY)).toBe(
      'Ton tendon d’Achille gauche était à 5 sur 10 mardi 15 décembre. Où en est-il ?'
    )
    expect(bodyLead([trend('ligaments croisés', 'right', ['2026-12-19', 4])], 30, TODAY)).toBe(
      'Tes ligaments croisés droits étaient à 4 sur 10 samedi 19 décembre. Où en sont-ils ?'
    )
    // A lighter area noted within the days comes first
    expect(bodyLead([achilles, trend('rotule', 'right', ['2026-12-24', 2])], 30, TODAY)).toBe(
      'Ta rotule droite est à 2 sur 10 depuis ta note d’avant-hier. Une autre zone est notée.'
    )
  })

  test('tells an old note by its age, and asks nothing more of a pain closed at 0', () => {
    expect(noteAge({ last_day: '2026-12-20', latest_pain: 3 }, TODAY)).toBeNull()
    expect(noteAge({ last_day: '2026-12-15', latest_pain: 3 }, TODAY)).toBe(11)
    expect(noteAge({ last_day: '2026-12-15', latest_pain: 0 }, TODAY)).toBeNull()
  })

  test('puts what hurts first, then what waits for a fresh note, then what is over', () => {
    expect(
      Arr.map(
        openFirst(
          [
            { last_day: '2026-12-15', latest_pain: 5 },
            { last_day: '2026-12-25', latest_pain: 2 },
            { last_day: '2026-12-25', latest_pain: 0 },
            { last_day: '2026-12-01', latest_pain: 1 },
          ],
          TODAY
        ),
        (one) => `${one.last_day} ${one.latest_pain}`
      )
    ).toStrictEqual(['2026-12-25 2', '2026-12-15 5', '2026-12-01 1', '2026-12-25 0'])
  })

  test('says « plus rien » only once no area hurts any more', () => {
    const achilles = trend('tendon d’Achille', 'left', ['2026-12-18', 3])
    const closed = trend('quadriceps', 'right', ['2026-12-20', 6], ['2026-12-25', 0])
    expect(bodyLead([achilles, closed], 30, TODAY)).toMatch(
      /^Ton tendon d’Achille gauche était à 3 sur 10 /u
    )
    expect(bodyLead([closed], 30, TODAY)).toBe('Plus rien ne te fait mal à ta dernière note.')
  })

  test('counts the other areas, lighter or not', () => {
    const worst = trend('rotule', 'right', ['2026-12-20', 5])
    const light = trend('moyen fessier', 'left', ['2026-12-24', 1])
    expect(bodyLead([worst, light], 30, TODAY)).toMatch(
      / Une autre zone est notée, plus légère\.$/u
    )
    expect(bodyLead([worst, light, light], 30, TODAY)).toMatch(
      / Deux autres zones sont notées, plus légères\.$/u
    )
    expect(bodyLead([worst, worst], 30, TODAY)).toMatch(/ Une autre zone est notée\.$/u)
    expect(bodyLead([worst, ...Array.from({ length: 12 }, () => light)], 30, TODAY)).toMatch(
      / Il y a aussi 12 autres zones notées, plus légères\.$/u
    )
  })

  test('says when the latest note has no pain left, and an area the catalog does not know', () => {
    expect(bodyLead([trend('rotule', 'right', ['2026-12-20', 0])], 30, TODAY)).toBe(
      'Plus rien ne te fait mal à ta dernière note.'
    )
    expect(bodyLead([trend(null, 'right', ['2026-12-20', 3])], 30, TODAY)).toBe(
      'Une zone hors du modèle est à 3 sur 10 depuis ta note de dimanche 20 décembre.'
    )
  })
})

describe('what a physio’s rule of thumb says', () => {
  const at = (...pains: ReadonlyArray<readonly [string, number]>) => trend('x', 'right', ...pains)

  test('stops running on a leg at 5 and more, caps it at easy from 3', () => {
    expect(physioSays(at([TODAY, 6]), 'knee', TODAY)).toBe(
      'Pas de course tant qu’elle est à 5 ou plus. Si elle ne baisse pas en une semaine, montre-la à un kiné.'
    )
    expect(physioSays(at([TODAY, 3]), 'leg', TODAY)).toBe(
      'Course en facile seulement, arrête si elle dépasse 3. Elle doit être retombée le lendemain matin.'
    )
    expect(physioSays(at([TODAY, 2]), 'foot', TODAY)).toBe(
      'Tu peux courir. Arrête si elle dépasse 3 pendant l’effort.'
    )
  })

  test('says when a pain rises by two or more', () => {
    expect(physioSays(at(['2026-12-20', 2], [TODAY, 4]), 'thigh', TODAY)).toMatch(
      / Elle monte, montre-la à un kiné si ça continue\.$/u
    )
  })

  test('caps a back’s running at easy from 5, leaves an arm’s alone', () => {
    expect(physioSays(at([TODAY, 5]), 'back', TODAY)).toMatch(/^Course en facile seulement\./u)
    expect(physioSays(at([TODAY, 4]), 'back', TODAY)).toMatch(/^Tu peux courir\./u)
    expect(physioSays(at([TODAY, 7]), 'shoulder', TODAY)).toBe(
      'Sans effet sur la course. En renfo, évite ce qui la réveille.'
    )
  })

  test('says the same in a word or two for a row', () => {
    const short = (pain: number, region: string) => physioShort(at([TODAY, pain]), region, TODAY)
    expect(short(5, 'knee')).toBe('Pas de course')
    expect(short(3, 'knee')).toBe('Course en facile')
    expect(short(2, 'knee')).toBe('Tu peux courir')
    expect(short(5, 'back')).toBe('Course en facile')
    expect(short(4, 'back')).toBe('Tu peux courir')
    expect(short(8, 'hand')).toBe('Sans effet sur la course')
    expect(short(0, 'knee')).toBe('Reprends en douceur')
  })

  // The home's own decision reads the worst of the seven days: the page never allows more
  test('keeps a run easy while a pain coming down was at 3 within the week', () => {
    const down = at(['2026-12-24', 4], [TODAY, 2])
    expect(physioShort(down, 'knee', TODAY)).toBe('Course en facile')
    expect(physioSays(down, 'knee', TODAY)).toMatch(/^Course en facile seulement, /u)
    expect(physioShort(at(['2026-12-19', 4], [TODAY, 2]), 'knee', TODAY)).toBe('Tu peux courir')
  })

  test('says a pain gone is gone, and takes an unknown region for a leg', () => {
    expect(physioSays(at([TODAY, 0]), 'knee', TODAY)).toBe(
      'Plus de douleur à ta dernière note. Reprends en douceur.'
    )
    expect(physioSays(at([TODAY, 5]), null, TODAY)).toMatch(/^Pas de course/u)
  })
})
