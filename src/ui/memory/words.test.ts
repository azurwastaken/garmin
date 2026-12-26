import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import type { Due } from '../../memory/due.ts'
import type { Thing } from '../../memory/thing.ts'

import type { Shelf, ShelfKey } from './shelves.ts'
import { clockSaid, dueWords, keptWords, memoryLead, rowWhen, whenWords } from './words.ts'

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

describe('clockSaid', () => {
  test.for([
    ['14:00', '14\u00A0h'],
    ['09:30', '9\u00A0h\u00A030'],
    ['00:05', '0\u00A0h\u00A005'],
  ] as const)('says %s as « %s »', ([clock, words]) => {
    expect(clockSaid(clock)).toBe(words)
  })
})

describe('rowWhen', () => {
  test.for([
    [{ day: '2026-12-24', clock: '19:00' }, 'today', '19:00'],
    [{ day: '2026-12-24', clock: null }, 'today', null],
    [{ day: '2026-12-25', clock: null }, 'tomorrow', null],
    [{ day: '2026-12-29', clock: '14:00' }, 'week', 'mardi à 14:00'],
    [{ day: '2026-12-28', clock: null }, 'week', 'lundi'],
    [{ day: '2027-01-12', clock: null }, 'later', 'mardi 12 janvier 2027'],
    [{ day: '2026-12-23', clock: '10:00' }, 'late', 'hier à 10:00'],
    [null, 'undated', null],
  ] as const)('says %o on the shelf %s as %s', ([due, shelf, words]) => {
    expect(rowWhen(due, TODAY, shelf)).toBe(words)
  })
})

describe('memoryLead', () => {
  const dated = (day: string, clock: string | null = null, done = false): Thing => ({
    ...thingOf({ day, clock }),
    done: done ? instantOf(0) : null,
  })
  const shelf = (key: ShelfKey, ...things: Array<Thing>): Shelf => ({ key, title: key, things })
  test.for([
    [[], 'Rien à retenir pour l’instant.'],
    [
      [shelf('today', dated(TODAY), dated(TODAY, '14:00'), dated(TODAY, '19:00'))],
      'Trois choses aujourd’hui, la première à 14\u00A0h.',
    ],
    [[shelf('today', dated(TODAY, '19:30'))], 'Une chose aujourd’hui à 19\u00A0h\u00A030.'],
    [[shelf('today', dated(TODAY), dated(TODAY))], 'Deux choses aujourd’hui.'],
    [
      [shelf('late', dated('2026-12-23')), shelf('today', dated(TODAY, '19:00'))],
      'Une chose en retard, et une aujourd’hui à 19\u00A0h.',
    ],
    [
      [shelf('late', dated('2026-12-23'), dated('2026-12-22'))],
      'Deux choses en retard, rien d’autre aujourd’hui.',
    ],
    [
      [shelf('tomorrow', dated('2026-12-25', '09:00'), dated('2026-12-25'))],
      'Rien aujourd’hui. Demain, deux choses, la première à 9\u00A0h.',
    ],
    [
      [shelf('week', dated('2026-12-29', '14:00')), shelf('later', dated('2027-01-12'))],
      'Rien aujourd’hui ni demain. La prochaine, mardi 29 décembre à 14\u00A0h.',
    ],
    [
      [shelf('undated', thingOf(null), thingOf(null), thingOf(null))],
      'Rien de daté. Tu gardes trois choses sans date.',
    ],
    // A thing ticked a moment ago still on its shelf counts for nothing
    [
      [shelf('today', dated(TODAY, '08:00', true)), shelf('undated', thingOf(null))],
      'Rien de daté. Tu gardes une chose sans date.',
    ],
    [
      [shelf('undated', ...Array.from({ length: 12 }, () => thingOf(null)))],
      'Rien de daté. Tu gardes 12 choses sans date.',
    ],
  ] as const)('says %o as « %s »', ([shelves, words]) => {
    expect(memoryLead(shelves, TODAY)).toBe(words)
  })
})
