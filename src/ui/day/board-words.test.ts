import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Moment } from '../../day/day.ts'

import {
  bandAgainst,
  daySaid,
  debtSaid,
  loadAgainst,
  nightAgainst,
  restingAgainst,
  tickable,
  usualBand,
  weightAgainst,
} from './board-words.ts'

// What the board's tiles say beside their figures, each case of it

const nights = (...hours: ReadonlyArray<number | null>) =>
  Arr.map(hours, (value) => ({ sleep_s: value === null ? null : value * 3600 }))

const moment = (over: Partial<Moment> & Pick<Moment, 'id'>): Moment => ({
  kind: 'thing',
  clock: null,
  state: 'ahead',
  minutes: null,
  sport: null,
  place: 'day',
  title: over.id,
  detail: null,
  href: null,
  tick: null,
  ...over,
})

describe('the tiles’ words', () => {
  test('hold last night against the mean of the nights', () => {
    expect(nightAgainst(8 * 3600, nights(7, 7, null))).toBe(
      '1 h 00 de plus que ta moyenne de 3 nuits'
    )
    expect(nightAgainst(6.5 * 3600, nights(7))).toBe('30 min de moins que ta moyenne de 1 nuit')
    expect(nightAgainst(7 * 3600 + 300, nights(7, 7))).toBe('Comme ta moyenne de 2 nuits')
    expect(nightAgainst(null, nights(7))).toBeNull()
    expect(nightAgainst(7 * 3600, nights(null))).toBeNull()
  })

  test('find the usual band from a week of values before the last', () => {
    expect(usualBand([60, 60, 60, 60, 70, 70, 70, 70, 20])).toStrictEqual({ lo: 60, hi: 70 })
    expect(usualBand([60, 60, null, 60, 60, 60, 60, 99])).toBeNull()
    expect(bandAgainst(65, { lo: 60, hi: 70 })).toBe('Dans ta plage habituelle, 60 à 70')
    expect(bandAgainst(55, { lo: 60, hi: 70 })).toBe('Sous ta plage habituelle, 60 à 70')
    expect(bandAgainst(75, { lo: 60, hi: 70 })).toBe('Au-dessus de ta plage habituelle, 60 à 70')
    expect(bandAgainst(null, { lo: 60, hi: 70 })).toBeNull()
    expect(bandAgainst(65, null)).toBeNull()
  })

  test('say a resting heart rate against its normal', () => {
    expect(restingAgainst(48, 48.6)).toBe('Comme d’habitude, 49')
    expect(restingAgainst(52, 48)).toBe('4 de plus que d’habitude, 48')
    expect(restingAgainst(45, 48)).toBe('3 de moins que d’habitude, 48')
    expect(restingAgainst(null, 48)).toBeNull()
    expect(restingAgainst(48, null)).toBeNull()
  })

  test('say the load against the week before', () => {
    expect(loadAgainst(440, 400)).toBe('10 % de plus que les 7 jours d’avant')
    expect(loadAgainst(300, 400)).toBe('25 % de moins que les 7 jours d’avant')
    expect(loadAgainst(410, 400)).toBe('Comme les 7 jours d’avant')
    expect(loadAgainst(120, 0)).toBe('Rien les 7 jours d’avant')
    expect(loadAgainst(0, 0)).toBeNull()
  })

  test('say the sleep debt, none under ten minutes', () => {
    expect(debtSaid(1.5)).toBe('Dette de sommeil 1 h 30 sur 7 nuits')
    expect(debtSaid(0.1)).toBe('Pas de dette de sommeil sur 7 nuits')
    expect(debtSaid(null)).toBeNull()
  })

  test('say the weight’s trend', () => {
    expect(weightAgainst(-0.32)).toBe('−0,3 kg par semaine')
    expect(weightAgainst(0.25)).toBe('+0,3 kg par semaine')
    expect(weightAgainst(0.02)).toBe('Stable ces 4 semaines')
    expect(weightAgainst(null)).toBeNull()
  })

  test('list what has a box, what is still to do first', () => {
    const tick = { of: 'thing', id: '2026-12-20T08:00:00.000Z' } as unknown as Moment['tick']
    const done = moment({ id: 'done', state: 'done', tick })
    const late = moment({ id: 'late', state: 'late', tick })
    const none = moment({ id: 'none' })
    expect(Arr.map(tickable([done, none, late]), ({ id }) => id)).toStrictEqual(['late', 'done'])
  })

  test('say the day for whoever does not see the band', () => {
    const moments = [
      moment({ id: 'Café', clock: '07:20', state: 'done' }),
      moment({ id: 'Déjeuner', clock: '12:30', state: 'done' }),
      moment({ id: 'Footing', state: 'now' }),
      moment({ id: 'Dîner', clock: '20:00' }),
    ]
    expect(daySaid({ night: { from: '23:10', to: '07:02' }, moments })).toBe(
      'Ta journée en 24 heures. Nuit de 23:10 à 07:02. 2 moments faits. Maintenant, Footing. Ensuite, Dîner à 20:00.'
    )
    expect(daySaid({ night: { from: null, to: '07:02' }, moments: moments.slice(0, 1) })).toBe(
      'Ta journée en 24 heures. 1 moment fait.'
    )
    expect(daySaid({ night: null, moments: [] })).toBe('Ta journée en 24 heures. Rien de prévu.')
  })
})
