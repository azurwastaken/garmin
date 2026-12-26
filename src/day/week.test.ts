import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { activity, session } from './testing.ts'
import { weekOf } from './week.ts'

const WEDNESDAY = '2026-12-09'

describe('the week', () => {
  test('puts each day’s sessions done, missed or planned, Monday to Sunday', () => {
    const week = weekOf({
      today: WEDNESDAY,
      activities: [
        activity(1, '07:00', { day: '2026-12-07', minutes: 44.6 }),
        activity(2, '12:00', {
          day: WEDNESDAY,
          sport: 'cycling',
          name: 'Vélo midi',
          minutes: 60.8,
        }),
      ],
      planned: [
        session('Footing', { day: '2026-12-07' }),
        session('Seuil', { day: '2026-12-08', kind: 'quality', minutes: 50 }),
        session('Renfo A', {
          day: WEDNESDAY,
          sport: 'strength_training',
          kind: 'strength',
          minutes: 40,
        }),
        session('Sortie longue', { day: '2026-12-13', kind: 'long', minutes: 100, km: 20 }),
      ],
      load: { last7: 300, before7: 350 },
    })
    expect(Arr.map(week.days, (day) => day.day)).toStrictEqual([
      '2026-12-07',
      '2026-12-08',
      WEDNESDAY,
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ])
    expect(
      Arr.map(week.days, (day) => Arr.map(day.sessions, (one) => `${one.name} ${one.state}`))
    ).toStrictEqual([
      ['Course à pied done'],
      ['Seuil missed'],
      ['Vélo midi done', 'Renfo A planned'],
      [],
      [],
      [],
      ['Sortie longue planned'],
    ])
    expect(week.days[2]?.today).toBe(true)
    expect(week.days[0]?.sessions[0]).toStrictEqual({
      name: 'Course à pied',
      kind: null,
      sport: 'running',
      minutes: 45,
      km: 8.2,
      state: 'done',
      href: '/activities/1',
    })
    expect(week.days[6]?.sessions[0]).toMatchObject({ kind: 'long', km: 20, href: '/semaine' })
    expect(week).toMatchObject({
      done_min: 105,
      planned_min: 140,
      load: { last7: 300, before7: 350 },
    })
  })
})
