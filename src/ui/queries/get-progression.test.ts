import { Query } from 'effect/ui'
import { expect, test } from 'vitest'

import { GetProgression } from './get-progression.ts'
import { SettingsTag } from './get-settings.ts'
import { FoodTag, GarminTag, GoalsTag, MealsTag, StatusTag, StrengthTag } from './tags.ts'

test.for([GoalsTag, GarminTag, FoodTag, MealsTag, StatusTag, StrengthTag, SettingsTag])(
  'the levels are read again after a change of $name',
  (tag) => {
    expect(Query.invalidatesEntry({ invalidates: [tag] }, GetProgression, {})).toBe(true)
  }
)
