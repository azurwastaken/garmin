import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { BloodRow } from '../../blood/analysis.ts'

import { bloodLead, rangeOf, standing } from './words.ts'

// What /bilans says, over made-up rows

type Range = BloodRow['level']['range']

const CALM: BloodRow['level']['urgent'] = { kind: 'no' }

const row = (
  range: Range,
  place: BloodRow['place'] = range === 'normal' ? 'fine' : 'look',
  urgent = CALM
) => ({ level: { range, urgent }, place })

const times = (count: number, made: ReturnType<typeof row>) => Arr.makeBy(count, () => made)

describe('the page’s sentence', () => {
  test('counts the values in the lab’s range, and those to look at first', () => {
    expect(
      bloodLead([...times(13, row('normal')), ...times(3, row('low')), row('none', 'unranked')])
    ).toBe('13 valeurs sur 17 sont dans la norme du labo. Trois sont à regarder d’abord.')
    expect(bloodLead([row('normal'), row('high'), row('none', 'unranked')])).toBe(
      '1 valeur sur 3 est dans la norme du labo. Une est à regarder d’abord.'
    )
  })

  test('says when every value is in the range, and one to look at still', () => {
    expect(bloodLead(times(24, row('normal')))).toBe('Tes 24 valeurs sont dans la norme du labo.')
    expect(bloodLead([row('normal')])).toBe('Ta valeur est dans la norme du labo.')
    expect(bloodLead([row('normal', 'look'), row('normal')])).toBe(
      'Tes 2 valeurs sont dans la norme du labo. Une est quand même à regarder d’abord.'
    )
  })

  test('says when none is in the range', () => {
    expect(bloodLead([row('low'), row('high')])).toBe(
      'Aucune de tes 2 valeurs n’est dans la norme du labo. Deux sont à regarder d’abord.'
    )
    expect(bloodLead([row('none', 'unranked')])).toBe('Ta valeur n’est pas dans la norme du labo.')
  })

  test('says first a value a lab would phone a doctor for', () => {
    expect(bloodLead([row('high', 'look', { kind: 'high' }), row('normal')])).toBe(
      'Une valeur est au niveau où un labo appelle le médecin. 1 valeur sur 2 est dans la norme du labo. Une est à regarder d’abord.'
    )
    expect(
      bloodLead([row('high', 'look', { kind: 'high' }), row('low', 'look', { kind: 'low' })])
    ).toMatch(/^Deux valeurs sont au niveau où un labo appelle le médecin\. /u)
  })

  test('writes a count past nine in figures', () => {
    expect(bloodLead(times(12, row('low')))).toBe(
      'Aucune de tes 12 valeurs n’est dans la norme du labo. 12 sont à regarder d’abord.'
    )
  })
})

describe('a value against the lab’s range', () => {
  test('says the range in words, with one bound or two', () => {
    expect(rangeOf({ low: 30, high: 400 })).toBe('30 à 400')
    expect(rangeOf({ low: 0.7, high: 1.1 })).toBe('0,7 à 1,1')
    expect(rangeOf({ low: 30, high: null })).toBe('au moins 30')
    expect(rangeOf({ low: null, high: 5 })).toBe('au plus 5')
    expect(rangeOf({ low: null, high: null })).toBeNull()
  })

  test('says where it stands, with a word and a kind', () => {
    const at = (range: Range, low: number | null = 1, high: number | null = 2) =>
      standing({ level: { range, urgent: { kind: 'no' } }, marker: { low, high } })
    expect(at('low')).toStrictEqual({ words: 'Sous la norme', kind: 'bad' })
    expect(at('high')).toStrictEqual({ words: 'Au-dessus de la norme', kind: 'bad' })
    expect(at('normal')).toStrictEqual({ words: 'Dans la norme', kind: 'good' })
    expect(at('none', null, null)).toStrictEqual({ words: 'Pas de norme imprimée', kind: 'wait' })
    expect(at('none')).toStrictEqual({ words: 'Pas de chiffre exact', kind: 'wait' })
  })
})
