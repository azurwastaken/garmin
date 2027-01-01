import { Query } from 'effect/ui'
import { expect, test } from 'vitest'

import { GetMeasurements } from './get-measurements.ts'
import { NutritionTag } from './tags.ts'

test('the measurements are read again after a change of theirs', () => {
  expect(Query.invalidatesEntry({ invalidates: [NutritionTag] }, GetMeasurements, {})).toBe(true)
})
