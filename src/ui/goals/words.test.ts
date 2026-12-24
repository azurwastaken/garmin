import { describe, expect, test } from 'vitest'

import { READING } from './testing.ts'
import {
  checkWords,
  closedWords,
  monthWords,
  percentWords,
  planActionWords,
  rateWords,
  reasonWords,
  triedWords,
  valueWords,
  verdictWords,
} from './words.ts'

// What /objectifs and the home page say, word for word: RULES' sentences for the verdicts

const [phone] = READING.method?.actions.slice(1) ?? []

describe('the goals’ words', () => {
  test('say each verdict as RULES words it, its title then what to do', () => {
    expect(verdictWords({ kind: 'early' })).toStrictEqual({
      tone: 'wait',
      title: 'Trop tôt pour juger.',
      note: 'Laisse une semaine à ta méthode.',
    })
    expect(verdictWords({ kind: 'unknown' })).toStrictEqual({
      tone: 'wait',
      title: 'Pas assez de données pour juger.',
      note: null,
    })
    expect(verdictWords({ kind: 'change', because: 'not-followed' })).toStrictEqual({
      tone: 'bad',
      title: 'Cette méthode ne prend pas.',
      note: 'Essaie-en une autre.',
    })
    expect(verdictWords({ kind: 'change', because: 'no-result' })).toStrictEqual({
      tone: 'bad',
      title: 'Tu la suis, mais le chiffre ne bouge pas.',
      note: 'Change de méthode.',
    })
    expect(verdictWords({ kind: 'keep' })).toStrictEqual({
      tone: 'good',
      title: 'Ça tient.',
      note: 'Continue.',
    })
    expect(phone).toBeDefined()
    if (phone !== undefined) {
      expect(verdictWords({ kind: 'adapt', action: phone })).toStrictEqual({
        tone: 'wait',
        title: 'C’est « Téléphone hors de la chambre » qui coince.',
        note: 'Rends-la plus facile, ou change son moment.',
      })
    }
  })

  test('count the days kept of the days due, and nothing when nothing was due', () => {
    expect(rateWords({ done: 5, due: 7 })).toBe('5 sur 7')
    expect(rateWords({ done: 0, due: 0 })).toBeNull()
    expect(percentWords({ done: 13, due: 20 })).toBe('65')
    expect(percentWords({ done: 2, due: 3 })).toBe('67')
    expect(percentWords({ done: 0, due: 0 })).toBe('–')
    // A closed goal's method, as it ended
    expect(monthWords({ done: 28, due: 28 })).toBe('100 % sur ses 28 derniers jours.')
    expect(monthWords({ done: 0, due: 0 })).toBe('trop peu de jours connus pour un taux.')
  })

  test('say what the data say and how an action is checked', () => {
    expect(valueWords('steps', 8240)).toBe('8\u202F240 pas')
    expect(valueWords('sleep_h', 7.5)).toBe('7 h 30')
    // A bedtime in minutes from noon: 672 is 23:12, 750 is 00:30
    expect(valueWords('bedtime', 672)).toBe('23:12')
    expect(valueWords('bedtime', 750)).toBe('00:30')
    expect(valueWords('meals_logged', 3)).toBe('3 repas')
    expect(checkWords({ metric: 'bedtime', before: '23:30' })).toBe('couché avant 23:30')
    expect(checkWords({ metric: 'sleep_h', at_least: 7.5 })).toBe('au moins 7,5 h')
    expect(
      planActionWords({ text: 'Marcher', cue: 'après le déjeuner', per_week: 5, check: null })
    ).toBe('après le déjeuner. 5 fois par semaine')
  })

  test('write a day with its year only when it is not today’s', () => {
    expect(reasonWords({ why: 'je dors mieux sans écran', by: '2026-12-31' }, '2026-12-24')).toBe(
      'Parce que je dors mieux sans écran. D’ici le 31 décembre.'
    )
    expect(reasonWords({ why: 'je dors mieux !', by: '2027-03-01' }, '2026-12-24')).toBe(
      'Parce que je dors mieux ! D’ici le 1 mars 2027.'
    )
    expect(reasonWords({ why: null, by: null }, '2026-12-24')).toBe('')
    expect(closedWords({ kind: 'reached', on: '2026-02-03' }, '2026-12-24')).toBe(
      'Atteint le 3 février'
    )
    expect(closedWords({ kind: 'dropped', on: '2025-02-03' }, '2026-12-24')).toBe(
      'Abandonné le 3 février 2025'
    )
    const tried = {
      name: 'Le soir',
      actions: [],
      former: [],
      from: '2026-11-02',
      until: '2026-12-01',
    }
    expect(triedWords({ ...tried, share: 0.64 }, '2026-12-24')).toBe(
      'Du 2 novembre au 1 décembre, tenue à 64 %.'
    )
    expect(triedWords({ ...tried, share: null }, '2027-01-02')).toBe(
      'Du 2 novembre 2026 au 1 décembre 2026, trop peu de jours connus pour un taux.'
    )
  })
})
