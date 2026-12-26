import { String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'

import { cafeLead, clockSaid } from './words.ts'

const at = instantOf(0)

const today = (over: Partial<Parameters<typeof cafeLead>[0]> = {}) => ({
  over_day_limit: false,
  cutoff_passed: false,
  cutoff: { at, clock: '14:30' },
  bedtime_mg: 12,
  ...over,
})

describe('clockSaid', () => {
  test.for([
    ['13:52', '13\u00A0h\u00A052'],
    ['14:00', '14\u00A0h'],
    ['07:05', '7\u00A0h\u00A005'],
  ] as const)('says %s as « %s »', ([clock, said]) => {
    expect(clockSaid(clock)).toBe(said)
  })
})

describe('cafeLead', () => {
  test.for([
    [today(), 'Oui, jusqu’à 14 h 30.'],
    [
      today({ cutoff_passed: true }),
      'Non, plus aujourd’hui. Passé 14 h 30, un café serait encore là au coucher.',
    ],
    [
      today({ over_day_limit: true, cutoff_passed: true }),
      'Non, plus aujourd’hui. Tu as passé les 400 mg.',
    ],
    [
      today({ bedtime_mg: 40 }),
      'Mieux vaut pas. Il t’en restera déjà 40 mg au coucher, plus que les 25 mg qui laissent bien dormir.',
    ],
  ] as const)('answers %o with « %s »', ([day, words]) => {
    expect(Str.replaceAll(cafeLead(day), '\u00A0', ' ')).toBe(words)
  })
})
