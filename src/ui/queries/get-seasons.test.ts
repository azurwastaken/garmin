import { Query } from 'effect/ui'
import { expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'

import { GetSeasonReview } from './get-season-review.ts'
import { GetSeasons } from './get-seasons.ts'
import { SettingsTag } from './get-settings.ts'
import {
  FoodTag,
  GarminTag,
  GoalsTag,
  MealsTag,
  RacesTag,
  SeasonsTag,
  StatusTag,
  StrengthTag,
} from './tags.ts'

const READ = [SeasonsTag, GoalsTag, GarminTag, FoodTag, MealsTag, RacesTag, SettingsTag]

test.for(READ)('the seasons are read again after a change of $name', (tag) => {
  expect(Query.invalidatesEntry({ invalidates: [tag] }, GetSeasons, {})).toBe(true)
})

test.for([...READ, StatusTag, StrengthTag])(
  'a review is read again after a change of $name',
  (tag) => {
    const id = instantOf(Date.parse('2026-11-01T09:00:00.000Z'))
    expect(Query.invalidatesEntry({ invalidates: [tag] }, GetSeasonReview, { id })).toBe(true)
  }
)
