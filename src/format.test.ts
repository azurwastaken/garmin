import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  dayLabel,
  dayLetter,
  hrvStatus,
  longDay,
  numericDay,
  sessionName,
  sport,
} from './format.ts'

describe('a day written in French', () => {
  test.for([
    ['2026-10-28', 'mer. 28 oct.', 'mercredi 28 octobre', '28/10/2026'],
    ['2027-01-01', 'ven. 1 janv.', 'vendredi 1 janvier', '01/01/2027'],
    ['2028-02-29', 'mar. 29 févr.', 'mardi 29 février', '29/02/2028'],
  ] as const)('%s', ([day, short, long, numeric]) => {
    expect(dayLabel(day)).toBe(short)
    expect(longDay(day)).toBe(long)
    expect(numericDay(day)).toBe(numeric)
  })

  test.for(['nope', ''])('what is no date (%j) reads as a Date writes it', (day) => {
    expect(dayLabel(day)).toBe('Invalid Date')
    expect(longDay(day)).toBe('Invalid Date')
    expect(numericDay(day)).toBe('Invalid Date')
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
  })
})
