import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Moment } from '../../day/day.ts'
import { PIANO, PLAY } from '../goals/testing.ts'

import {
  daySaid,
  debtSaid,
  hrvAgainst,
  hrvBand,
  loadAgainst,
  nightAgainst,
  restingAgainst,
  toTick,
  weightAgainst,
} from './board-words.ts'

// What the board's tiles say beside their figures, each case of it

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
  test('hold last night against the usual night of the sleep page', () => {
    expect(nightAgainst(8 * 3600, 7 * 3600)).toBe('1 h 00 de plus que d’habitude, 7 h 00')
    expect(nightAgainst(6.5 * 3600, 7 * 3600)).toBe('30 min de moins que d’habitude, 7 h 00')
    expect(nightAgainst(7 * 3600 + 300, 7 * 3600)).toBe('Comme d’habitude, 7 h 00')
    // 9 min 36 over: as usual on the sleep page, so here too
    expect(nightAgainst(7 * 3600 + 576, 7 * 3600)).toBe('Comme d’habitude, 7 h 00')
    expect(nightAgainst(null, 7 * 3600)).toBeNull()
    expect(nightAgainst(7 * 3600, null)).toBeNull()
  })

  test('hold the HRV against the verdict’s normal and limit', () => {
    expect(hrvBand(40, 35.5)).toStrictEqual({ lo: 36, hi: 45 })
    expect(hrvBand(null, 35.5)).toBeNull()
    expect(hrvAgainst(40, 40, 35.5)).toBe('Comme d’habitude, 40')
    expect(hrvAgainst(37, 40, 35.5)).toBe('3 de moins que d’habitude, 40')
    expect(hrvAgainst(31, 40, 35.5)).toBe('Sous ta normale, 9 de moins que d’habitude, 40')
    expect(hrvAgainst(31, null, null)).toBeNull()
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
    expect(Arr.map(toTick([done, none, late]), ({ id }) => id)).toStrictEqual(['late', 'done'])
    // An action with a dose stays where it was: its « Annuler » is there, once it is noted
    const dosed = moment({
      id: 'dosed',
      kind: 'action',
      state: 'done',
      tick: {
        of: 'action',
        goal: PIANO,
        action: PLAY,
        dose: {
          asked: { unit: 'min', target: 45, short: 10, step: 5 },
          amount: 45,
          state: 'kept',
          since: '2026-11-16',
          ease: null,
          at: 0,
        },
      },
    })
    expect(Arr.map(toTick([done, dosed, late]), ({ id }) => id)).toStrictEqual([
      'dosed',
      'late',
      'done',
    ])
  })

  test('say the day for whoever does not see the band', () => {
    const moments = [
      moment({ id: 'Café', clock: '07:20', state: 'done' }),
      moment({ id: 'Déjeuner', clock: '12:30', state: 'done' }),
      moment({ id: 'Footing', state: 'now' }),
      moment({ id: 'Dîner', clock: '20:00' }),
    ]
    expect(daySaid({ night: { from: '23:10', to: '07:02' }, moments, asking: false })).toBe(
      'Ta journée en 24 heures. Nuit de 23:10 à 07:02. 2 moments faits. Maintenant, Footing. Ensuite, Dîner à 20:00.'
    )
    expect(
      daySaid({ night: { from: null, to: '07:02' }, moments: moments.slice(0, 1), asking: false })
    ).toBe('Ta journée en 24 heures. 1 moment fait.')
    const empty = { night: null, moments: [] }
    expect(daySaid({ ...empty, asking: false })).toBe('Ta journée en 24 heures. Rien de prévu.')
    // What is left to tick is in the evening's check-in
    expect(daySaid({ ...empty, asking: true })).toBe('Ta journée en 24 heures.')
  })
})
