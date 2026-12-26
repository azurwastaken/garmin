// cspell:ignore etirement -- typed without its accent, as a search may be
import { assert, describe, test } from '@effect/vitest'

import type { LibraryEntry } from '../../strength/strength.ts'

import { countWords, foundWords, kindCounts, kindsOf, matching, workedWords } from './exercises.ts'

const entry = (
  id: string,
  name: string,
  cue: string,
  where: ReadonlyArray<string>
): LibraryEntry => ({
  id,
  name,
  cue,
  where,
  demo: null,
  video: null,
})

const LUNGE = entry('lunge', 'Fente bulgare', 'Pied arrière sur un banc.', [
  'Séance A · salle',
  'Séance A · maison',
])
const CALF = entry('calf', 'Étirement du mollet', 'Le talon au sol.', [
  'Étirements · Jambes de coureur',
])
const SQUAT = entry('squat', 'Squat sur la chaise', 'Sans les mains.', [
  'Jambes de coureur',
  'Échauffement à la maison',
])
const ALL = [LUNGE, CALF, SQUAT]

describe('the exercises’ choices', () => {
  test('sorts where an exercise is done into kinds, each once', () => {
    assert.deepStrictEqual(kindsOf(LUNGE), ['program'])
    assert.deepStrictEqual(kindsOf(SQUAT), ['home', 'warmup'])
    assert.deepStrictEqual(kindCounts(ALL), { program: 1, home: 1, warmup: 1, stretch: 1 })
  })

  test('finds by every word, in the name or the cue, without case or accents', () => {
    assert.deepStrictEqual(matching(ALL, '', null), ALL)
    assert.deepStrictEqual(matching(ALL, 'etirement', null), [CALF])
    assert.deepStrictEqual(matching(ALL, '  BANC fente ', null), [LUNGE])
    assert.deepStrictEqual(matching(ALL, 'fente chaise', null), [])
  })

  test('keeps a kind, with the words', () => {
    assert.deepStrictEqual(matching(ALL, '', 'warmup'), [SQUAT])
    assert.deepStrictEqual(matching(ALL, 'talon', 'program'), [])
  })

  test('says how many a choice leaves, and how many are listed', () => {
    assert.strictEqual(countWords(0, 4), 'Aucun exercice pour ces choix.')
    assert.strictEqual(countWords(4, 4), '4 exercices')
    assert.strictEqual(countWords(1, 4), '1 exercice sur 4')
    assert.strictEqual(foundWords(0, 0), 'Aucun exercice pour ces choix.')
    assert.strictEqual(foundWords(11, 11), '11 exercices')
    assert.strictEqual(foundWords(697, 200), '697 exercices, les 200 premiers ici')
  })

  test('says what an exercise works, then what it works too', () => {
    assert.strictEqual(workedWords(['Mollets'], []), 'Mollets')
    assert.strictEqual(
      workedWords(['Mollets'], ['Quadriceps', 'Fessiers']),
      'Mollets, aussi Quadriceps, Fessiers'
    )
  })
})
