import { String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'

import { cafeLead } from './words.ts'

const at = instantOf(0)

const today = (over: Partial<Parameters<typeof cafeLead>[0]> = {}) => ({
  over_day_limit: false,
  cutoff_passed: false,
  cutoff: { at, clock: '14:30' },
  bedtime_mg: 12,
  ...over,
})

describe('cafeLead', () => {
  const oneMore = { clock: '12:10' }
  test.for([
    [today(), oneMore, 'Tu peux en prendre un jusqu’à 12 h 10.'],
    [
      today({ cutoff_passed: true }),
      null,
      'Plus de café aujourd’hui. Passé 14 h 30, il serait encore là au coucher.',
    ],
    [
      today({ over_day_limit: true, cutoff_passed: true }),
      null,
      'Plus de café aujourd’hui, tu as passé les 400 mg.',
    ],
    [
      today({ bedtime_mg: 40 }),
      null,
      'Mieux vaut t’en passer. Il t’en restera déjà 40 mg au coucher, plus que les 25 mg qui laissent bien dormir.',
    ],
    // Under the threshold now, over it with one more: no yes the page would regret
    [
      today({ bedtime_mg: 11 }),
      null,
      'Mieux vaut t’en passer. Avec un café de plus, il t’en resterait plus que les 25 mg qui laissent bien dormir.',
    ],
  ] as const)('answers %o, %o with « %s »', ([day, more, words]) => {
    expect(Str.replaceAll(cafeLead(day, more), '\u00A0', ' ')).toBe(words)
  })
})
