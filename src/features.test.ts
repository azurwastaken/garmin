import { describe, expect, test } from 'vitest'

import { homeOf } from './features.ts'

describe('homeOf', () => {
  test('is the arrangement chosen, else the one the theme was drawn around', () => {
    expect(homeOf({ theme: 'classic' })).toBe('dial')
    expect(homeOf({ theme: 'refuge' })).toBe('board')
    expect(homeOf({ theme: 'refuge', home: 'thread' })).toBe('thread')
  })
})
