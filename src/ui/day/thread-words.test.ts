import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { connected, dayInput, night, session } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'

import { figuresOf, goalsSaid, pastSaid, unbroken } from './thread-words.ts'

// What the home as a thread says, on made-up days

describe('pastSaid', () => {
  test.for([
    [4, 0, '14:00', '4 moments depuis ce matin'],
    [1, 0, '08:00', '1 moment depuis ce matin'],
    [2, 0, '01:30', '2 moments depuis minuit'],
    [3, 1, '21:00', '3 moments depuis ce matin, une séance pas faite'],
    [0, 1, '21:00', 'Une séance pas faite'],
    [0, 2, '21:00', '2 séances pas faites'],
  ] as const)('says %i done and %i missed at %s as « %s »', ([done, missed, clock, words]) => {
    expect(pastSaid(done, missed, clock)).toBe(words)
  })
})

describe('unbroken', () => {
  test.for([
    [
      'Au lit vers 23:10 pour 9 h 05 de sommeil.',
      'Au lit vers 23:10 pour 9\u00A0h\u00A005 de sommeil.',
    ],
    ['Il te manque 45 g de protéines.', 'Il te manque 45\u00A0g de protéines.'],
    ['Il te reste 50 min de course.', 'Il te reste 50\u00A0min de course.'],
    ['7 h 21', '7\u00A0h\u00A021'],
    ['2 heures', '2 heures'],
  ] as const)('keeps « %s » together', ([text, kept]) => {
    expect(unbroken(text)).toBe(kept)
  })
})

describe('goalsSaid', () => {
  const goal = (verdict: 'keep' | 'adapt' | 'change' | null) => ({
    id: String(verdict),
    title: 'Lire',
    done: 1,
    due: 2,
    verdict,
  })
  test.for([
    [[], null],
    [[goal('keep'), goal(null)], '2 objectifs en cours'],
    [[goal('keep'), goal('adapt'), goal('change')], '3 objectifs, 2 à revoir'],
    [[goal('adapt')], '1 objectif, 1 à revoir'],
  ] as const)('says %o as %s', ([goals, words]) => {
    expect(goalsSaid(goals)).toBe(words)
  })
})

describe('figuresOf', () => {
  test('gives the night, the week, each to its page, not the night the letter already gives', () => {
    const morning = dayViewOf(
      dayInput({ clock: '07:42', planned: [session('Footing 45’')], garmin: connected })
    )
    // « Tu as bien dormi, 7 h 21 »: the night is in the letter
    expect(Arr.map(figuresOf(morning), ({ key }) => key)).toStrictEqual(['week'])
    const afternoon = dayViewOf(dayInput({ clock: '15:00', planned: [session('Footing 45’')] }))
    expect(figuresOf(afternoon)).toStrictEqual([
      {
        key: 'night',
        label: 'Ta nuit',
        value: '7 h 21',
        unit: null,
        sub: 'de 23:30 à 06:51',
        href: '/sleep',
      },
      {
        key: 'week',
        label: 'Ta semaine',
        value: '0 h 00',
        unit: null,
        sub: 'sur 0 h 45 prévues',
        href: '/activities',
      },
    ])
  })

  test('leaves out what is unknown', () => {
    const empty = dayViewOf(dayInput({ clock: '09:00', night: null, planned: [] }))
    expect(figuresOf(empty)).toStrictEqual([])
    const unmeasured = dayViewOf(dayInput({ clock: '15:00', night: night(null) }))
    expect(figuresOf(unmeasured)).toStrictEqual([])
  })
})
