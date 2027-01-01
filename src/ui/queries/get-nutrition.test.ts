import { Query } from 'effect/ui'
import { expect, test } from 'vitest'

import { GetNutrition } from './get-nutrition.ts'
import { FoodTag, GarminTag, NutritionTag } from './tags.ts'

test.for([GarminTag, FoodTag, NutritionTag])(
  'the weight is read again after a change of $name',
  (tag) => {
    expect(Query.invalidatesEntry({ invalidates: [tag] }, GetNutrition, { span: 90 })).toBe(true)
  }
)
