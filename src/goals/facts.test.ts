import { layer } from '@effect/vitest'
import { Array as Arr, Effect, Record as Rec } from 'effect'
import { describe, expect, test } from 'vitest'

import { testLayer } from '../../test/fixtures.ts'
import { Database } from '../db.ts'
import { FEATURES } from '../features.ts'
import type { StatusPeriod } from '../morning/status.ts'
import type { DatedSession } from '../nutrition/nutrition.ts'

import { awayDays, factsBetween, factsOf, hardDays, metricsOf, restingDays } from './facts.ts'
import type { Facts, FactRows } from './facts.ts'
import { METRICS } from './goal.ts'

// What the app's data say of a day: a watch not worn, a night not slept, a day nothing was noted,
// a food without its protein, a hard day

const SPAN = { from: '2026-12-01', to: '2026-12-03' }

const watchDay = (day: string, extra: Partial<FactRows['daily'][number]> = {}) => ({
  day,
  steps: 9000,
  sleep_s: 27_000,
  // 23:30 in Paris
  sleep_start: `${day}T22:30:00.000Z`,
  intensity_moderate_min: 20,
  intensity_vigorous_min: null,
  ...extra,
})

const plain = (facts: Facts) =>
  Rec.fromEntries(
    Arr.map(Arr.fromIterable(facts), ([metric, days]) => [metric, Rec.fromEntries(days)])
  )

describe('factsOf', () => {
  test('reads a day of each kind, a day without data absent, never 0', () => {
    const facts = factsOf(
      {
        daily: [
          watchDay('2026-12-01'),
          // The watch not worn: no step at all, its active minutes unknown too; no night
          watchDay('2026-12-02', { steps: 0, sleep_s: 0, sleep_start: '2026-12-01T23:40:00.000Z' }),
          watchDay('2026-12-03', { steps: null, sleep_s: null, sleep_start: null }),
          // Outside the span
          watchDay('2026-12-04'),
        ],
        meals: [
          { day: '2026-12-01', meals: 3, protein_g: 92.5 },
          { day: '2026-12-03', meals: 1, protein_g: null },
        ],
      },
      SPAN,
      METRICS
    )
    expect(plain(facts)).toStrictEqual({
      steps: { '2026-12-01': 9000 },
      sleep_h: { '2026-12-01': 7.5 },
      // On the noon axis: 23:30 is 690, 00:40 is 760
      bedtime: { '2026-12-01': 690, '2026-12-02': 760 },
      active_min: { '2026-12-01': 20 },
      // Not noting is the miss
      meals_logged: { '2026-12-01': 3, '2026-12-02': 0, '2026-12-03': 1 },
      protein_g: { '2026-12-01': 92.5 },
    })
  })

  test('builds only the metrics of the parts on: no meal is missed while nutrition is off', () => {
    const facts = factsOf(
      { daily: [watchDay('2026-12-01')], meals: [] },
      SPAN,
      metricsOf(['goals'])
    )
    expect(Arr.fromIterable(facts.keys())).toStrictEqual([
      'steps',
      'sleep_h',
      'bedtime',
      'active_min',
    ])
  })

  test('offers no meal metric while nutrition is off', () => {
    expect(metricsOf(FEATURES)).toStrictEqual([
      'steps',
      'sleep_h',
      'bedtime',
      'active_min',
      'meals_logged',
      'protein_g',
    ])
    expect(metricsOf(['goals', 'sleep'])).toStrictEqual([
      'steps',
      'sleep_h',
      'bedtime',
      'active_min',
    ])
  })

  test('rests every goal on a day ill, one that needs the body on a day injured; away is no rest', () => {
    const cold = { from: '2026-11-28', to: '2026-12-01', kind: 'ill', note: 'rhume' } as const
    const trip = { from: '2026-12-02', kind: 'travel', note: 'voyage' } as const
    const ankle = { from: '2026-12-03', kind: 'injured', note: 'cheville' } as const
    const days = (needsBody: boolean, statuses: ReadonlyArray<StatusPeriod>) =>
      Arr.fromIterable(restingDays(statuses, SPAN, needsBody))
    expect(days(true, [cold, trip, ankle])).toStrictEqual(['2026-12-01', '2026-12-03'])
    expect(days(false, [cold, trip, ankle])).toStrictEqual(['2026-12-01'])
    // Ill while injured: the illness rests them all
    expect(days(false, [{ ...ankle, from: '2026-11-30' }, cold])).toStrictEqual(['2026-12-01'])
    // Away: a trip or a holiday, whatever else covers the day
    expect(Arr.fromIterable(awayDays([cold, trip, ankle], SPAN))).toStrictEqual([
      ['2026-12-02', 'travel'],
      ['2026-12-03', 'travel'],
    ])
    const holiday = { ...cold, kind: 'holiday' } as const
    expect(Arr.fromIterable(awayDays([holiday, trip], SPAN))).toHaveLength(3)
    expect(Arr.fromIterable(awayDays([holiday, ankle], SPAN))).toStrictEqual([
      ['2026-12-01', 'holiday'],
    ])
  })

  test('calls hard a day after a short night, or with a hard or a long session', () => {
    const run = (day: string, extra: Partial<DatedSession> = {}): DatedSession => ({
      day,
      sport: 'running',
      minutes: 40,
      km: 7,
      z45_minutes: 0,
      calories: null,
      ...extra,
    })
    const nights = new Map([
      ['2026-12-01', 6.4],
      ['2026-12-02', 6.5],
      ['2026-12-03', 8],
      ['2026-12-04', 8],
      // Out of the span
      ['2026-12-08', 5],
    ])
    const sessions = [
      run('2026-12-02'),
      run('2026-12-03', { z45_minutes: 25 }),
      // Two short ones make a long day of running
      run('2026-12-04', { minutes: 45 }),
      run('2026-12-04', { minutes: 45 }),
      // Nobody knows the night before: its run alone says a hard day, never an easy one
      run('2026-12-05', { km: 16 }),
      run('2026-12-06'),
    ]
    const span = { from: '2026-12-01', to: '2026-12-07' }
    expect(Rec.fromEntries(hardDays(nights, sessions, span))).toStrictEqual({
      '2026-12-01': true,
      '2026-12-02': false,
      '2026-12-03': true,
      '2026-12-04': true,
      '2026-12-05': true,
    })
  })
})

layer(testLayer(Database.layer))('factsBetween', (test) => {
  test.effect('counts the meals of the food diary and the meal log once a kind', () =>
    Effect.gen(function* () {
      const { sql } = yield* Database
      yield* sql`INSERT INTO daily (day, steps, sleep_s) VALUES ('2026-12-01', 0, 25200)`
      yield* sql`INSERT INTO food (day, id, time, meal, name, kcal, protein_g) VALUES
        ('2026-12-01', 'a', '2026-12-01 08:00:00', 'breakfast', 'Skyr', 96, 15),
        ('2026-12-01', 'b', '2026-12-01 12:30:00', 'lunch', 'Riz', 286, 6.5),
        ('2026-12-02', 'c', '2026-12-02 12:30:00', 'lunch', 'Soupe', 120, NULL)`
      yield* sql`INSERT INTO meals (time, day, kind) VALUES
        ('2026-12-01T11:30:00.000Z', '2026-12-01', 'lunch'),
        ('2026-12-03T19:00:00.000Z', '2026-12-03', 'dinner')`
      const facts = yield* factsBetween(SPAN, METRICS)
      expect(plain(facts)).toStrictEqual({
        steps: {},
        sleep_h: { '2026-12-01': 7 },
        bedtime: {},
        active_min: {},
        meals_logged: { '2026-12-01': 2, '2026-12-02': 1, '2026-12-03': 1 },
        // The soup gives no protein: the 2nd is unknown; the 3rd has no food at all
        protein_g: { '2026-12-01': 21.5 },
      })
    })
  )
})
