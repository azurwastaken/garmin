import { describe, expect, test } from 'vitest'

import type { Verdict } from '../../goals/adherence.ts'

import { READING } from './testing.ts'
import {
  byWords,
  checkWords,
  closedWords,
  monthWords,
  percentWords,
  planActionWords,
  goalsLead,
  notedSaid,
  notedWords,
  nowPrefix,
  otherWords,
  rateWords,
  measureFieldWords,
  shortWords,
  triedWords,
  valueWords,
  verdictWords,
  whyWords,
} from './words.ts'

// What /objectifs and the home page say, word for word: the sentence of each verdict

const [phone] = READING.method?.actions.slice(1) ?? []

describe('the goals’ words', () => {
  test('say each verdict in its own sentence, its title then what to do', () => {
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
        title: 'C’est « Téléphone hors de la chambre » qui coince.',
        note: 'Rends-la plus facile, ou change son moment.',
      })
    }
  })

  test('count the days kept of the days due, and nothing when nothing was due', () => {
    expect(rateWords({ done: 5, due: 7 })).toBe('5 sur 7')
    expect(rateWords({ done: 0, due: 0 })).toBeNull()
  })

  test('says what to write in a measure’s field, with its unit when its name lacks it', () => {
    expect(measureFieldWords({ label: 'Livres finis', unit: 'livres' })).toBe(
      'Livres finis à ce jour'
    )
    expect(measureFieldWords({ label: 'Poids', unit: 'kg' })).toBe('Poids à ce jour, en kg')
    expect(measureFieldWords({ label: 'Tractions', unit: '' })).toBe('Tractions à ce jour')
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
    expect(nowPrefix('bedtime')).toBe('couché à ')
    expect(nowPrefix('sleep_h')).toBe('cette nuit ')
    expect(nowPrefix('steps')).toBe('')
    expect(checkWords({ metric: 'bedtime', before: '23:30' })).toBe('couché avant 23:30')
    expect(checkWords({ metric: 'sleep_h', at_least: 7.5 })).toBe('au moins 7,5 h')
    expect(
      planActionWords({ text: 'Marcher', cue: 'après le déjeuner', per_week: 5, check: null })
    ).toBe('après le déjeuner. 5 fois par semaine')
  })

  test('write a day with its year only when it is not today’s', () => {
    expect(whyWords('je dors mieux sans écran')).toBe('Parce que je dors mieux sans écran.')
    expect(whyWords('je dors mieux !')).toBe('Parce que je dors mieux !')
    expect(byWords('2026-12-31', '2026-12-24')).toBe('D’ici le 31 décembre, dans 7 jours')
    expect(byWords('2026-12-25', '2026-12-24')).toBe('D’ici le 25 décembre, demain')
    expect(byWords('2026-12-24', '2026-12-24')).toBe('D’ici le 24 décembre, aujourd’hui')
    expect(byWords('2027-01-21', '2026-12-24')).toBe('D’ici le 21 janvier 2027, dans 4 semaines')
    expect(byWords('2027-03-01', '2026-12-24')).toBe('D’ici le 1er mars 2027, dans 2 mois')
    expect(byWords('2026-12-01', '2026-12-24')).toBe('D’ici le 1er décembre, la date est passée')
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
      'Du 2 novembre au 1er décembre, tenue à 64 %.'
    )
    expect(triedWords({ ...tried, share: null }, '2027-01-02')).toBe(
      'Du 2 novembre au 1er décembre 2026, trop peu de jours connus pour un taux.'
    )
  })

  test('say how each open goal goes, three at most, and nothing without one', () => {
    const view = (title: string, verdict: Verdict | null) => ({
      title,
      followed:
        verdict === null
          ? null
          : {
              name: 'La méthode',
              why: null,
              from: '2026-12-01',
              former: [],
              adherence: {
                actions: [],
                week: { done: 0, due: 0 },
                month: { done: 0, due: 0 },
                age: 20,
                settled: 20,
              },
              verdict,
              advice: null,
            },
    })
    expect(goalsLead([])).toBeNull()
    expect(goalsLead([view('Lire', { kind: 'keep' }), view('Cuisiner', null)])).toBe(
      'Lire tient bien. Cuisiner n’a pas encore commencé.'
    )
    expect(phone).toBeDefined()
    if (phone !== undefined) {
      expect(goalsLead([view('Dormir', { kind: 'adapt', action: phone })])).toBe(
        'Dormir coince sur « Téléphone hors de la chambre ».'
      )
    }
    expect(
      goalsLead([
        view('Lire', { kind: 'early' }),
        view('Marcher', { kind: 'unknown' }),
        view('Courir', { kind: 'change', because: 'not-followed' }),
        view('Peser', { kind: 'change', because: 'no-result' }),
      ])
    ).toBe(
      'Lire vient de commencer. Marcher manque de jours connus pour juger. Courir ne prend pas. Et 1 de plus.'
    )
    expect(goalsLead([view('Peser', { kind: 'change', because: 'no-result' })])).toBe(
      'Peser est suivi, sans résultat.'
    )
    expect(shortWords(view('Lire', { kind: 'keep' }))).toStrictEqual({
      tone: 'good',
      word: 'Ça tient',
    })
    expect(shortWords(view('Lire', null))).toStrictEqual({ tone: 'wait', word: 'Sans méthode' })
    expect(shortWords(view('Lire', { kind: 'change', because: 'no-result' }))).toStrictEqual({
      tone: 'bad',
      word: 'À changer',
    })
  })

  test('say what an amount makes of its day, on the page then to a screen reader', () => {
    const dose = { unit: 'min', target: 45, short: 10, step: 5 }
    expect(notedWords('kept', 45, dose)).toStrictEqual({
      title: 'Fait · 45 min',
      note: 'Cible atteinte',
    })
    expect(notedWords('saved', 10, dose)).toStrictEqual({
      title: 'Sauvé · 10 min',
      note: 'La journée compte.',
    })
    expect(notedWords('open', 6, dose)).toStrictEqual({
      title: 'En cours · 6 min',
      note: 'Encore 4 min pour sauver le jour.',
    })
    expect(notedSaid('kept', 45, 'min')).toBe('Fait. 45 min')
    expect(notedSaid('saved', 2.5, 'pages')).toBe('Sauvé. 2,5 pages')
    expect(notedSaid('open', 6, 'min')).toBe('Sous le minimum. 6 min')
    expect([otherWords('min'), otherWords('pages')]).toStrictEqual([
      'Autre durée',
      'Autre quantité',
    ])
  })
})
