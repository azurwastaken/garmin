import { String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'

import { cafeLead, lastCoffee } from './words.ts'

const at = instantOf(0)

const today = (over: Partial<Parameters<typeof cafeLead>[0]> = {}) => ({
  over_day_limit: false,
  cutoff_passed: false,
  cutoff: { at, clock: '14:30' },
  one_more: { at, clock: '12:10' },
  bedtime_mg: 12,
  ...over,
})

describe('cafeLead', () => {
  test.for([
    [today(), 'Tu peux en prendre un jusqu’à 12 h 10.'],
    [
      today({ cutoff_passed: true, one_more: null }),
      'Plus de café aujourd’hui. Passé 14 h 30, il serait encore là au coucher.',
    ],
    [
      today({ over_day_limit: true, cutoff_passed: true, one_more: null }),
      'Plus de café aujourd’hui, tu as passé les 400 mg.',
    ],
    [
      today({ bedtime_mg: 40, one_more: null }),
      'Mieux vaut t’en passer. Il t’en restera déjà 40 mg au coucher, plus que les 25 mg qui laissent bien dormir.',
    ],
    // Under the threshold now, over it with one more: no yes the page would regret
    [
      today({ bedtime_mg: 11, one_more: null }),
      'Mieux vaut t’en passer. Avec un café de plus, il t’en resterait plus que les 25 mg qui laissent bien dormir.',
    ],
  ] as const)('answers %o with « %s »', ([day, words]) => {
    expect(Str.replaceAll(cafeLead(day), '\u00A0', ' ')).toBe(words)
  })
})

describe('lastCoffee', () => {
  test.for([
    ['while one more fits, its last moment', today(), '12:10'],
    ['behind now, the cut-off', today({ cutoff_passed: true, one_more: null }), '14:30'],
    ['none when one more would cost the night', today({ one_more: null }), undefined],
  ] as const)('is, %s', ([_, day, clock]) => {
    expect(lastCoffee(day)?.clock).toBe(clock)
  })
})
