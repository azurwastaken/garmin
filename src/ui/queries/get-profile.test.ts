import { Query } from 'effect/ui'
import { expect, test } from 'vitest'

import { GetProfile } from './get-profile.ts'
import { SettingsTag } from './get-settings.ts'

// The help beside it says what the parts on use it for; a write of its own is held by the page's tests
test('what is kept is read again after a change of the settings', () => {
  expect(Query.invalidatesEntry({ invalidates: [SettingsTag] }, GetProfile, {})).toBe(true)
})
