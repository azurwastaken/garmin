import { Query } from 'effect/ui'
import { expect, test } from 'vitest'

import { GetProfile } from './get-profile.ts'
import { SettingsTag } from './get-settings.ts'
import { ProfileTag } from './tags.ts'

// The parts on too: the help beside it says what they use it for
test.for([ProfileTag, SettingsTag])('what is kept is read again after a change of $name', (tag) => {
  expect(Query.invalidatesEntry({ invalidates: [tag] }, GetProfile, {})).toBe(true)
})
