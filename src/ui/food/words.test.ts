import { Array as Arr, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { fmt } from '../../format.ts'

import { foodLead, macrosOf, ringOf, targetWords } from './words.ts'

const RUN = { sport: 'running', kcal: 500, estimated: false }
const TARGET = {
  kcal: 2500,
  base_kcal: 2000,
  sessions: [RUN],
  protein_g: 125,
  run_carbs_g_per_h: null,
}

const day = (eaten: Partial<Parameters<typeof foodLead>[0]> = {}) => ({
  logged: true,
  kcal: 1060,
  protein_g: 80,
  carb_g: 104,
  fat_g: 23,
  partial: [],
  ...eaten,
})

// fmt writes a thousand with a narrow space
const said = (text: string) => Str.replaceAll(Str.replaceAll(text, '\u202F', ' '), '\u00A0', ' ')

describe('foodLead', () => {
  test.for([
    [day(), true, 'Il te reste 1 440 kcal, dont 45 g de protéines.'],
    [
      day({ protein_g: 20 }),
      true,
      'Il te reste 1 440 kcal. Il te manque surtout des protéines, 105 g.',
    ],
    [day({ protein_g: 130 }), true, 'Il te reste 1 440 kcal. Tes protéines sont faites.'],
    [
      day({ partial: ['kcal', 'protein_g'] }),
      true,
      'Il te reste environ 1 440 kcal, dont 45 g de protéines.',
    ],
    [
      day({ partial: ['protein_g'] }),
      true,
      'Il te reste 1 440 kcal, dont environ 45 g de protéines.',
    ],
    [day({ kcal: 2620 }), true, 'Tu es 120 kcal au-dessus de ta cible. Demain repart de zéro.'],
    [
      day({ logged: false, kcal: 0, protein_g: 0 }),
      true,
      'Rien de noté aujourd’hui. Note ton premier repas, le compte se fait seul.',
    ],
    [
      day({ logged: false }),
      false,
      'Rien de noté ce jour-là. Un jour sans rien de noté n’est pas un jour sans manger.',
    ],
    [
      day({ kcal: 2380, protein_g: 98, partial: ['kcal'] }),
      false,
      'Ce jour-là, au moins 2 380 kcal sur 2 500, et 98 g de protéines sur 125.',
    ],
  ] as const)('says %o (today: %s) as « %s »', ([eaten, isToday, words]) => {
    expect(said(foodLead(eaten, TARGET, isToday))).toBe(words)
  })
})

describe('targetWords', () => {
  const WEIGHTS = { sport: 'strength_training', kcal: 200, estimated: true }

  test.for([
    [[], 'C’est ta base, sans séance.'],
    [[RUN], 'C’est 2 000 de base, plus 500 pour ta séance.'],
    [[WEIGHTS], 'C’est 2 000 de base, plus 200 estimés pour ta séance.'],
    [[RUN, RUN], 'C’est 2 000 de base, plus 1 000 pour tes séances.'],
    [[RUN, WEIGHTS], 'C’est 2 000 de base, plus 700 pour tes séances, dont 200 estimés.'],
    [[WEIGHTS, WEIGHTS], 'C’est 2 000 de base, plus 400 estimés pour tes séances.'],
  ] as const)('says where the target comes from: %o, « %s »', ([sessions, source]) => {
    const kcal = 2000 + Arr.reduce(sessions, 0, (sum, session) => sum + session.kcal)
    expect(said(targetWords('easy', { ...TARGET, kcal, sessions }))).toBe(
      `Jour facile, ${said(fmt(kcal))} kcal et 125 g de protéines. ${source}`
    )
  })

  test('says what a long run asks on the way', () => {
    expect(said(targetWords('long', { ...TARGET, run_carbs_g_per_h: { min: 60, max: 90 } }))).toBe(
      'Sortie longue, 2 500 kcal et 125 g de protéines. C’est 2 000 de base, plus 500 pour ta séance. Pendant la sortie, 60 à 90 g de glucides par heure.'
    )
  })
})

describe('ringOf', () => {
  test('holds what is left today, what is past the target, what another day ate', () => {
    expect(ringOf(day(), TARGET, true)).toMatchObject({ words: 'kcal restantes', over: false })
    expect(said(ringOf(day(), TARGET, true).figure)).toBe('1 440')
    expect(ringOf(day({ kcal: 2620 }), TARGET, true)).toMatchObject({
      figure: '+120',
      words: 'kcal de trop',
      share: 1,
      over: true,
    })
    expect(said(ringOf(day(), TARGET, false).words)).toBe('kcal sur 2 500')
  })
})

describe('macrosOf', () => {
  test('holds the protein against its target, the others by their share of the kcal', () => {
    const [protein, carbs, fat] = macrosOf(day({ partial: ['fat_g'] }), TARGET)
    expect(protein).toMatchObject({ said: '80 sur 125\u00A0g', share: 0.64 })
    expect(carbs?.said).toBe('104\u00A0g')
    expect(carbs?.share).toBeCloseTo(416 / 1060)
    expect(fat?.said).toBe('≥\u00A023\u00A0g')
    // Nothing eaten: empty bars, not a division by zero
    expect(macrosOf(day({ kcal: 0 }), TARGET)[1]?.share).toBe(0)
  })
})
