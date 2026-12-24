import { describe, expect, test } from 'vitest'

import { fold, words } from './words.ts'

describe('fold', () => {
  test.for([
    ['Vaste latéral', 'vaste lateral'],
    ['Cœur de BŒUF', 'coeur de boeuf'],
    ['Curriculum vitæ', 'curriculum vitae'],
  ] as const)('folds « %s » as « %s »', ([text, folded]) => {
    expect(fold(text)).toBe(folded)
  })
})

describe('words', () => {
  test('keeps « œ » inside its word', () => {
    expect(words('ma sœur, son cœur')).toStrictEqual(['ma', 'soeur', 'son', 'coeur'])
  })
})
