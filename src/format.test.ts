import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  clockSaid,
  dayLabel,
  fmt,
  dayLetter,
  hrvStatus,
  longDay,
  namesSaid,
  nearDay,
  fullDate,
  sessionName,
  shortDate,
  spanWords,
  sport,
  sportSaid,
  unbroken,
} from './format.ts'

test('names one, two or three in a sentence', () => {
  expect(namesSaid([])).toBe('')
  expect(namesSaid(['Withings'])).toBe('Withings')
  expect(namesSaid(['Withings', 'Strava'])).toBe('Withings et Strava')
  expect(namesSaid(['Withings', 'Strava', 'Yazio'])).toBe('Withings, Strava et Yazio')
  expect(namesSaid(['un bilan', 'un objectif'], 'ou')).toBe('un bilan ou un objectif')
})

describe('a clock in a sentence', () => {
  test.for([
    ['13:52', '13\u00A0h\u00A052'],
    ['14:00', '14\u00A0h'],
    ['07:05', '7\u00A0h\u00A005'],
    ['00:05', '0\u00A0h\u00A005'],
  ] as const)('says %s as « %s »', ([clock, said]) => {
    expect(clockSaid(clock)).toBe(said)
  })
})

describe('a near day', () => {
  test('is hier, aujourd’hui or demain, and nothing further', () => {
    expect(nearDay('2026-12-25', '2026-12-26')).toBe('hier')
    expect(nearDay('2026-12-26', '2026-12-26')).toBe('aujourd’hui')
    expect(nearDay('2027-01-01', '2026-12-31')).toBe('demain')
    expect(nearDay('2026-12-24', '2026-12-26')).toBeNull()
  })
})

describe('a day written in French', () => {
  test.for([
    ['2026-10-28', 'mer. 28 oct.', 'mercredi 28 octobre', '28 octobre 2026'],
    ['2027-01-01', 'ven. 1er janv.', 'vendredi 1er janvier', '1er janvier 2027'],
    ['2028-02-29', 'mar. 29 févr.', 'mardi 29 février', '29 février 2028'],
  ] as const)('%s', ([day, short, long, full]) => {
    expect(dayLabel(day)).toBe(short)
    expect(longDay(day)).toBe(long)
    expect(fullDate(day)).toBe(full)
  })

  test.for(['nope', ''])('what is no date (%j) reads as a Date writes it', (day) => {
    expect(dayLabel(day)).toBe('Invalid Date')
    expect(longDay(day)).toBe('Invalid Date')
    expect(fullDate(day)).toBe('Invalid Date')
  })

  test('a week of days, each by its letter', () => {
    const week = ['21', '22', '23', '24', '25', '26', '27']
    expect(Arr.map(week, (day) => dayLetter(`2026-12-${day}`))).toStrictEqual([
      'L',
      'M',
      'M',
      'J',
      'V',
      'S',
      'D',
    ])
  })
})

test('says from a day to another, what both share once', () => {
  const now = '2026-12-26'
  expect(spanWords(shortDate, '2026-12-13', '2026-12-19', now)).toBe('du 13 au 19 décembre')
  expect(spanWords(shortDate, '2026-12-01', '2026-12-07', now)).toBe('du 1er au 7 décembre')
  expect(spanWords(shortDate, '2026-12-28', '2027-01-03', now)).toBe(
    'du 28 décembre au 3 janvier 2027'
  )
  expect(spanWords(shortDate, '2026-12-28', '2027-01-03', '2027-01-03')).toBe(
    'du 28 décembre 2026 au 3 janvier'
  )
  expect(spanWords(longDay, '2027-01-04', '2027-01-08', now)).toBe(
    'du lundi 4 au vendredi 8 janvier 2027'
  )
  expect(spanWords(longDay, '2027-02-22', '2027-03-05', now)).toBe(
    'du lundi 22 février au vendredi 5 mars 2027'
  )
  expect(spanWords(dayLabel, '2026-12-14', '2026-12-20', now)).toBe('du lun. 14 au dim. 20 déc.')
  expect(spanWords(dayLabel, '2026-06-01', '2026-06-07', now)).toBe('du lun. 1er au dim. 7 juin')
})

describe('a session’s name', () => {
  test('loses the day its plan put in the middle', () => {
    expect(sessionName('Reprise - sam 26/12 - Boucle sous 150')).toBe('Reprise · Boucle sous 150')
    expect(sessionName('Renfo A - lun 30/11 - Lourd et lent (maison)')).toBe(
      'Renfo A · Lourd et lent (maison)'
    )
    expect(sessionName('Sortie longue - dim. 3/1')).toBe('Sortie longue')
  })

  test('is left as it is without one', () => {
    expect(sessionName('Footing 50 min et lignes droites')).toBe('Footing 50 min et lignes droites')
    expect(sessionName('Paris-Versailles')).toBe('Paris-Versailles')
  })
})

describe('a figure', () => {
  test.for([
    [1250, 0, '1\u202F250'],
    [-0.14, 1, '−0,1'],
    [-0.04, 1, '0'],
    [3.5, 1, '3,5'],
    [null, 0, '–'],
  ] as const)('writes %o with %d decimals as « %s »', ([value, digits, written]) => {
    expect(fmt(value, digits)).toBe(written)
  })
})

describe('a figure and its unit', () => {
  test.for([
    [
      'Au lit vers 23:10 pour 9 h 05 de sommeil.',
      'Au lit vers 23:10 pour 9\u00A0h\u00A005 de sommeil.',
    ],
    ['Il te manque 45 g de protéines.', 'Il te manque 45\u00A0g de protéines.'],
    ['Il te reste 50 min de course.', 'Il te reste 50\u00A0min de course.'],
    ['7 h 21', '7\u00A0h\u00A021'],
    ['2 heures', '2 heures'],
    ['Vers 69,2 kg, à 80 %', 'Vers 69,2\u00A0kg, à 80\u00A0%'],
    ['3 sur 10, de 58 à 70 ms', '3\u00A0sur\u00A010, de 58\u00A0à\u00A070\u00A0ms'],
    ['8 séances sur 10', '8 séances sur 10'],
    ['encore 64 jours, le 1er mai', 'encore 64\u00A0jours, le 1er\u00A0mai'],
    ['11 avr. ou 26 décembre 2026', '11\u00A0avr. ou 26\u00A0décembre 2026'],
    ['3 × 45 s à 20 kg', '3\u00A0×\u00A045\u00A0s à 20\u00A0kg'],
    ['62 ms, d’habitude 64', '62\u00A0ms, d’habitude\u00A064'],
    ['Encore 4 h 25 pour le niveau 3.', 'Encore 4\u00A0h\u00A025 pour le niveau\u00A03.'],
    ['Tu as atteint 45 min 8 fois sur 10.', 'Tu as atteint 45\u00A0min 8\u00A0fois sur\u00A010.'],
    ['3 × 10 à 12 kg par côté', '3\u00A0×\u00A010\u00A0à\u00A012\u00A0kg par\u00A0côté'],
  ] as const)('keeps « %s » together', ([text, kept]) => {
    expect(unbroken(text)).toBe(kept)
  })
})

describe('the words shown for Garmin’s codes', () => {
  test('says the HRV status in French, never its code', () => {
    expect(hrvStatus('LOW')).toBe('statut bas')
    expect(hrvStatus('BALANCED')).toBe('statut équilibré')
    expect(hrvStatus('SOMETHING_NEW')).toBe('–')
    expect(hrvStatus(null)).toBe('–')
    expect(hrvStatus(undefined)).toBe('–')
  })

  test('calls a run a run, apart from the races', () => {
    expect(sport('running')).toBe('Course à pied')
    expect(sport('treadmill_running')).toBe('Tapis')
    // One without a French name here: Garmin's own, its first letter raised
    expect(sport('table_tennis')).toBe('Table tennis')
    expect(sportSaid('strength_training')).toBe('renfo')
    expect(sportSaid('hiit')).toBe('HIIT')
  })
})
