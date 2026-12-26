import { describe, expect, test } from 'vitest'

import type { Energy } from '../../day/day.ts'

import { eatenSaid, energyFigure, proteinSaid } from './figures.ts'

const energy = (extra: Partial<Energy>): Energy => ({
  eaten_kcal: 2700,
  target_kcal: 2400,
  protein_g: 80,
  protein_target_g: 130,
  partial: [],
  ...extra,
})

describe('the energy in words', () => {
  test('says a total with a food without its kcal « au moins », what is left « environ »', () => {
    expect(energyFigure(energy({ partial: ['kcal'] }))).toStrictEqual({
      value: '300',
      unit: 'kcal de plus, au moins',
    })
    expect(energyFigure(energy({ eaten_kcal: 1200, partial: ['kcal'] }))).toStrictEqual({
      value: '1\u202F200',
      unit: 'kcal à manger, environ',
    })
    expect(eatenSaid(energy({ partial: ['kcal'] }), 2700, 2400)).toBe(
      'au moins 2\u202F700 sur 2\u202F400'
    )
    expect(proteinSaid(energy({ partial: ['protein_g'] }))).toBe('Protéines au moins 80 g sur 130')
  })

  test('says an excess as it is, never as a good long day', () => {
    expect(energyFigure(energy({}))).toStrictEqual({ value: '300', unit: 'kcal de plus' })
    expect(eatenSaid(energy({}), 2700, 2400)).toBe('2\u202F700 sur 2\u202F400')
    expect(energyFigure(energy({ eaten_kcal: null }))).toStrictEqual({
      value: '2\u202F400',
      unit: 'kcal à viser',
    })
    expect(proteinSaid(energy({ protein_g: null }))).toBe('130 g de protéines à viser')
  })
})
