import { describe, expect, test } from 'vitest'

import { periodSaid } from './status.ts'

// A period in words, on Wednesday 23 December 2026

const TODAY = '2026-12-23'

describe('periodSaid', () => {
  test.for([
    ['ill', '2026-12-18', null, 'Malade depuis vendredi 18 décembre'],
    ['ill', TODAY, null, 'Malade depuis aujourd’hui'],
    ['injured', '2026-12-22', '2026-12-24', 'Blessé depuis hier, jusqu’à demain'],
    [
      'travel',
      '2026-12-28',
      '2027-01-03',
      'En voyage du lundi 28 décembre au dimanche 3 janvier 2027',
    ],
    ['travel', '2027-01-04', '2027-01-08', 'En voyage du lundi 4 au vendredi 8 janvier 2027'],
    ['holiday', '2026-12-24', '2026-12-31', 'En vacances de demain au jeudi 31 décembre'],
    ['ill', '2026-12-18', '2026-12-25', 'Malade du vendredi 18 au vendredi 25 décembre'],
    ['ill', '2026-12-18', '2026-12-24', 'Malade depuis vendredi 18 décembre, jusqu’à demain'],
    ['ill', '2026-12-21', '2026-12-22', 'Malade d’avant-hier à hier'],
    ['holiday', '2026-12-24', null, 'En vacances à partir de demain'],
    ['ill', TODAY, TODAY, 'Malade aujourd’hui'],
    ['ill', '2026-12-18', '2026-12-18', 'Malade le vendredi 18 décembre'],
  ] as const)('%s from %s to %s', ([kind, from, to, said]) => {
    expect(periodSaid({ kind, from, to }, TODAY)).toBe(said)
  })
})
