import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { connected, dayInput, food, night, session } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import type { ListedRace } from '../../races/races.ts'
import { SlugSchema } from '../../races/slug.ts'

import { figuresOf, goalsSaid, pastSaid } from './thread-words.ts'

// What the home as a thread says, on made-up days

const race = (date: string): ListedRace => ({
  _tag: 'Race',
  slug: SlugSchema.make('ronde'),
  name: 'Ronde des Cratères',
  date,
  km: 26.3,
  d_plus: 1100,
  d_minus: 1100,
  km_effort: 37,
  planned: true,
  predicted_s: 10_560,
})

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
        value: '0 min',
        unit: null,
        sub: 'sur 45 min prévues',
        href: '/activities',
      },
    ])
  })

  test('knows a figure the letter gives by its key, not by its text', () => {
    const keys = (view: ReturnType<typeof dayViewOf>) => Arr.map(figuresOf(view), ({ key }) => key)
    const over = food([{ kcal: 2700, protein_g: 140 }])
    // « Tu as dépassé ta cible de 300 kcal »: the energy is in the letter
    expect(keys(dayViewOf(dayInput({ clock: '21:00', food: over })))).toStrictEqual(['night'])
    // « Demain, Ronde des Cratères »: the race is
    expect(
      keys(dayViewOf(dayInput({ clock: '21:00', food: over, races: [race('2026-12-08')] })))
    ).toStrictEqual(['night', 'energy'])
  })

  test('counts down to a race as the race page does, never « 0 jours »', () => {
    const view = dayViewOf(dayInput({ clock: '15:00', races: [race('2026-12-20')] }))
    const on = (days: number) =>
      Arr.findFirst(
        figuresOf({ ...view, race: view.race === null ? null : { ...view.race, days } }),
        ({ key }) => key === 'race'
      )
    expect(on(13)).toMatchObject({ value: { value: '13', unit: 'jours' } })
    expect(on(1)).toMatchObject({ value: { value: 'Demain', unit: null } })
    expect(on(0)).toMatchObject({ value: { value: 'Jour J', unit: null } })
  })

  test('leaves out what is unknown', () => {
    const empty = dayViewOf(dayInput({ clock: '09:00', night: null, planned: [] }))
    expect(figuresOf(empty)).toStrictEqual([])
    const unmeasured = dayViewOf(dayInput({ clock: '15:00', night: night(null) }))
    expect(figuresOf(unmeasured)).toStrictEqual([])
  })
})
