import { describe, expect, test } from 'vitest'

import { fieldNumber, median, spread, typedAmount, typedNumber } from './numbers.ts'

describe('number helpers', () => {
  test.for([
    { values: [], expected: null },
    { values: [7], expected: 7 },
    { values: [3, 1, 2], expected: 2 },
    { values: [4, 1, 3, 2], expected: 2.5 },
  ])('takes the median of $values', ({ values, expected }) => {
    expect(median(values)).toBe(expected)
  })

  test.for([
    { values: [], expected: null },
    { values: [5], expected: null },
    { values: [1, 3], expected: 1 },
    { values: [2, 4, 4, 4, 5, 5, 7, 9], expected: 2 },
  ])('takes the population standard deviation of $values', ({ values, expected }) => {
    expect(spread(values)).toBe(expected)
  })

  test.for([
    { text: '14,1', expected: 14.1 },
    { text: ' 8.25 ', expected: 8.25 },
    { text: '-3', expected: -3 },
    { text: '0', expected: 0 },
    { text: '', expected: null },
    { text: '  ', expected: null },
    { text: 'dix', expected: null },
    { text: '1,2,3', expected: null },
    { text: 'Infinity', expected: null },
    // A space between a digit and three digits groups thousands, whichever space it is
    { text: '250 000', expected: 250_000 },
    { text: '250\u202F000', expected: 250_000 },
    { text: '250\u00A0000', expected: 250_000 },
    { text: '250\u2009000', expected: 250_000 },
    { text: '1 234 567,5', expected: 1_234_567.5 },
    { text: '14 1', expected: null },
    { text: '12 3456', expected: null },
  ])('reads « $text » as typed', ({ text, expected }) => {
    expect(typedNumber(text)).toBe(expected)
  })

  test('takes an amount typed never under zero', () => {
    expect(typedAmount('12,5')).toBe(12.5)
    expect(typedAmount('-3')).toBe(0)
    expect(typedAmount('dix')).toBeNull()
  })

  test('writes a number as a field shows it', () => {
    expect(fieldNumber(2.75)).toBe('2,75')
    expect(fieldNumber(12)).toBe('12')
    expect(fieldNumber(null)).toBe('')
  })
})
