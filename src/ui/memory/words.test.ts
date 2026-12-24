import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import type { Due } from '../../memory/due.ts'
import type { Thing } from '../../memory/thing.ts'

import { dueWords, keptWords, whenWords } from './words.ts'

const TODAY = '2026-12-24'

const thingOf = (due: Due | null): Thing => ({
  id: instantOf(0),
  text: 'Dentiste',
  due,
  done: null,
})

describe('whenWords', () => {
  test.for([
    [{ day: '2026-12-23', clock: '10:00' }, 'hier à 10:00'],
    [{ day: '2026-12-24', clock: null }, 'aujourd’hui'],
    [{ day: '2026-12-25', clock: '20:00' }, 'demain à 20:00'],
    [{ day: '2026-12-29', clock: '14:00' }, 'mardi 29 décembre à 14:00'],
    [{ day: '2027-01-12', clock: null }, 'mardi 12 janvier 2027'],
  ] as const)('says %o as « %s »', ([due, words]) => {
    expect(whenWords(due, TODAY)).toBe(words)
  })
})

describe('dueWords', () => {
  test.for([
    [{ day: '2026-12-25', clock: '14:00' }, 'vendredi 25 décembre à 14:00'],
    [{ day: '2027-01-12', clock: null }, 'mardi 12 janvier 2027'],
    [null, 'sans date'],
  ] as const)('says %o as « %s »', ([due, words]) => {
    expect(dueWords(due, TODAY)).toBe(words)
  })
})

describe('keptWords', () => {
  test.for([
    [[thingOf({ day: '2026-12-29', clock: '14:00' })], 'Gardé pour le mardi 29 décembre à 14:00.'],
    [[thingOf({ day: '2027-01-05', clock: null })], 'Gardé pour le mardi 5 janvier 2027.'],
    [[thingOf(null)], 'Gardé, sans date.'],
    [[thingOf(null), thingOf(null), thingOf(null)], '3 choses gardées.'],
  ] as const)('says %o as « %s »', ([kept, words]) => {
    expect(keptWords(kept, TODAY)).toBe(words)
  })
})
