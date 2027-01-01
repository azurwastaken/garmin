import { Query } from 'effect/ui'
import { expect, test } from 'vitest'

import { GetGoals } from './get-goals.ts'
import { FoodTag, GarminTag, GoalsTag, MealsTag } from './tags.ts'

test.for([GoalsTag, GarminTag, FoodTag, MealsTag])(
  'the goals are read again after a change of $name',
  (tag) => {
    expect(Query.invalidatesEntry({ invalidates: [tag] }, GetGoals, {})).toBe(true)
  }
)
