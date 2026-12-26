import { Array as Arr, Option } from 'effect'
import { describe, expect, test } from 'vitest'

import { weekOf } from '../../coach/week.ts'
import type { Week, WeekInputs, WeekSession } from '../../coach/week.ts'
import { addDays } from '../../days.ts'

import { FIGURES, dayParts, heroOf, sessionFigures, weekSpan } from './week-words.ts'

const WEEK = '2026-12-14'

const inputs = (over: Partial<WeekInputs> = {}): WeekInputs => ({
  week: WEEK,
  today: '2026-12-17',
  first_day: '2026-09-01',
  last_planned: null,
  planned: [],
  activities: [],
  nights: [],
  statuses: [],
  decision: null,
  player: null,
  strength: null,
  pains: null,
  goals: null,
  weight: null,
  protein: null,
  races: null,
  ...over,
})

const run = (id: number, day: string, minutes: number) => ({
  id,
  day,
  sport: 'running',
  name: 'Footing',
  minutes,
  km: 9,
  z45_minutes: 0,
  load: 60,
  ascent_m: 40,
})

// Four weeks before of 2 h each
const HISTORY = Arr.map([1, 2, 3, 4], (back) => run(back, addDays(WEEK, -7 * back), 120))

const week = (over: Partial<WeekInputs>): Week => weekOf(inputs(over))

describe('weekSpan', () => {
  test.for([
    ['2026-12-14', '2026-12-17', 'Du 14 au 20 décembre'],
    ['2026-12-28', '2026-12-17', 'Du 28 décembre au 3 janvier 2027'],
    ['2026-11-30', '2026-12-17', 'Du 30 novembre au 6 décembre'],
    ['2025-12-01', '2026-12-17', 'Du 1er au 7 décembre 2025'],
  ])('%s', ([monday = '', today = '', said]) => {
    expect(weekSpan(monday, today)).toBe(said)
  })
})

describe('dayParts', () => {
  test('writes a day of the strip as its short name and its date', () => {
    expect(dayParts('2026-12-14')).toStrictEqual({ name: 'lun.', date: '14' })
  })
})

describe('heroOf', () => {
  test('holds a week still going against its usual, as a share', () => {
    expect(week({ activities: [...HISTORY, run(9, WEEK, 60)] })).toMatchObject({ when: 'current' })
    expect(heroOf(week({ activities: [...HISTORY, run(9, WEEK, 60)] }))).toStrictEqual({
      label: 'En mouvement cette semaine',
      value: '1 h 00',
      against: '50 % de tes 2 h 00 habituelles',
    })
  })

  test('says the usual and its word for a week gone, or its word alone without one', () => {
    expect(
      heroOf(week({ today: '2026-12-22', activities: [...HISTORY, run(9, WEEK, 150)] }))
    ).toStrictEqual({
      label: 'En mouvement',
      value: '2 h 30',
      against: 'Moyenne 2 h 00, plus que d’habitude',
    })
    expect(
      heroOf(week({ first_day: WEEK, today: '2026-12-22', activities: [run(9, WEEK, 45)] }))
        ?.against
    ).toBe('sans référence')
  })

  test('adds up what is planned for a week to come, and shows nothing with none', () => {
    const planned = (id: number, minutes: number | null) => ({
      id,
      day: '2026-12-29',
      name: 'Footing',
      description: null,
      sport: 'running',
      steps: null,
      minutes,
      km: null,
    })
    const future = { week: '2026-12-28', activities: HISTORY }
    expect(heroOf(week({ ...future, planned: [planned(1, 50), planned(2, 70)] }))).toStrictEqual({
      label: 'Prévues sur la montre',
      value: '2 h 00',
      // Two of the four weeks before it ran 2 h, the two since none
      against: 'Moyenne 1 h 00',
    })
    expect(heroOf(week({ ...future, planned: [planned(1, null)] }))).toBeNull()
  })
})

describe('the minute', () => {
  test('falls where the raw seconds put it: 10 822 s are 3 h 00, summed exact, rounded once', () => {
    const gone = week({
      today: '2026-12-22',
      activities: [...HISTORY, run(9, WEEK, 6000 / 60), run(10, addDays(WEEK, 2), 4822 / 60)],
      nights: Arr.map([0, 1, 2], (offset) => ({ day: addDays(WEEK, offset), sleep_s: 10_822 })),
    })
    expect(heroOf(gone)?.value).toBe('3 h 00')
    const nights = Arr.findFirst(gone.figures, (figure) => figure.key === 'nights')
    expect(Option.map(nights, (figure) => FIGURES.nights.write(figure.value ?? 0))).toStrictEqual(
      Option.some('3 h 00')
    )
  })
})

describe('sessionFigures', () => {
  const session = (over: Partial<WeekSession>): WeekSession => ({
    key: 'a',
    state: 'done',
    name: 'Footing',
    sport: 'running',
    minutes: 67,
    km: 13.4,
    load: 167,
    activity: 1,
    schedule: null,
    player: null,
    ...over,
  })

  test('writes each fact apart, and leaves out what is missing or nought', () => {
    expect(sessionFigures(session({}))).toStrictEqual(['67 min', '13,4 km', 'charge 167'])
    expect(sessionFigures(session({ km: 0, load: null }))).toStrictEqual(['67 min'])
    expect(sessionFigures(session({ minutes: null, km: null, load: null }))).toStrictEqual([])
  })
})
