import { Result } from 'effect'
import { describe, expect, test } from 'vitest'

import { gainTyped } from './phase-form.ts'

// The two bounds of a gain as typed, or which of them to look at

describe('the bounds of a gain as typed', () => {
  test.for([
    { min: '0,15', max: '0,25', gain: { min: 0.15, max: 0.25 } },
    { min: ' 0.01 ', max: '0.99', gain: { min: 0.01, max: 0.99 } },
    { min: '0,2', max: '0,2', gain: { min: 0.2, max: 0.2 } },
  ])('are read, a comma or a point: $min to $max', ({ min, max, gain }) => {
    expect(gainTyped({ min, max })).toStrictEqual(Result.succeed(gain))
  })

  test.for([
    { of: 'no least', min: '', max: '0,25', field: 'min' },
    { of: 'a least of nothing', min: '0', max: '0,25', field: 'min' },
    { of: 'a comma lost in the least', min: '015', max: '0,25', field: 'min' },
    { of: 'both wrong, the first', min: 'un peu', max: '25', field: 'min' },
    { of: 'no most', min: '0,15', max: '', field: 'max' },
    { of: 'a comma lost in the most', min: '0,15', max: '025', field: 'max' },
    { of: 'the two crossed', min: '0,25', max: '0,15', field: 'max' },
  ])('are to be looked at again: $of', ({ min, max, field }) => {
    expect(gainTyped({ min, max })).toStrictEqual(
      Result.fail({ field, words: 'Vérifie les deux bornes de la phase.' })
    )
  })
})
