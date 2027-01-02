import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { adviseLoad, cueKg, equipmentOf, nextSetKg, reserveOf, setsSummary } from './loads.ts'
import type { DoneExercise, DoneSet, Effort, LoadInput } from './loads.ts'

const input = (patch: Partial<LoadInput>): LoadInput => ({
  today: '2026-12-10',
  reps: 10,
  seconds: null,
  load: 'RPE 7 : 3 répétitions en réserve',
  equipment: 'machine',
  step_kg: 5,
  history: [],
  start_bw: null,
  body_kg: null,
  painful: false,
  ...patch,
})

// A set: its reps, its load, how it felt when said
type Done =
  | readonly [number | null, number | null]
  | readonly [number | null, number | null, Effort]

const session = (day: string, sets: ReadonlyArray<Done>): DoneExercise => ({
  day,
  sets: Arr.map(sets, (set) => ({
    reps: set[0],
    weight_kg: set[1],
    seconds: null,
    effort: set[2] ?? null,
    side: null,
  })),
})

describe('the equipment', () => {
  test('is the programme’s, else the cue’s first word for one, else the Garmin key’s', () => {
    const key = (exercise_name: string) => ({ exercise_name })
    expect(equipmentOf({ equipment: 'barbell', load: 'RPE 7', garmin: null })).toBe('barbell')
    expect(equipmentOf({ load: 'Poulie ou élastique moyen', garmin: null })).toBe('cable')
    expect(equipmentOf({ load: 'Poids du corps puis sac à dos', garmin: null })).toBe('bodyweight')
    expect(equipmentOf({ load: 'Haltères 2×6–8 kg, marche de 20 cm', garmin: null })).toBe(
      'dumbbell'
    )
    expect(equipmentOf({ load: 'Machine assise, RPE 8', garmin: null })).toBe('machine')
    expect(
      equipmentOf({ load: 'RPE 8 : 2 en réserve', garmin: key('DUMBBELL_BULGARIAN_SPLIT_SQUAT') })
    ).toBe('dumbbell')
    // A leg curl key is the closest for a Nordic curl: it names no equipment
    expect(equipmentOf({ load: 'Descente freinée', garmin: key('LEG_CURL') })).toBe('bodyweight')
  })

  test('reads the cue’s kg and reps in reserve', () => {
    expect(cueKg('Haltère 8–12 kg, RPE 7')).toBe(8)
    expect(cueKg('Haltères 2×6–8 kg, marche de 20 cm')).toBe(6)
    expect(cueKg('Lest de cheville 1–2 kg')).toBe(1)
    expect(cueKg('Sac à dos de 12 kg')).toBe(12)
    expect(cueKg('RPE 8')).toBeNull()
    expect(reserveOf('RPE 7 : 3 répétitions en réserve')).toBe(3)
    expect(reserveOf('RPE 8 : 2 en réserve, plus lourd')).toBe(2)
    expect(reserveOf('RPE 8')).toBe(2)
    expect(reserveOf('RPE 9')).toBe(1)
    expect(reserveOf('Poids du corps')).toBe(2)
  })
})

describe('the next load', () => {
  test('starts from the cue’s kg, else a share of the body weight, else a test set', () => {
    expect(
      adviseLoad(input({ load: 'Haltère 8–12 kg, RPE 7', equipment: 'dumbbell' }))
    ).toMatchObject({ kg: 8, basis: 'cue', per_hand: true })
    expect(
      adviseLoad(input({ equipment: 'barbell', step_kg: 2.5, start_bw: 0.5, body_kg: 77.4 }))
    ).toMatchObject({ kg: 37.5, basis: 'start' })
    expect(adviseLoad(input({}))).toMatchObject({
      kg: null,
      basis: 'test',
      why: 'Pour ces 10 répétitions, choisis une charge que tu pourrais soulever 13 fois.',
    })
  })

  test('follows a last time of ninety days, not an older one', () => {
    const on = (day: string, patch: Partial<LoadInput> = {}) =>
      adviseLoad(input({ ...patch, history: [session(day, [[10, 40]])] }))
    expect(on('2026-09-11')).toMatchObject({ kg: 45, basis: 'up', last: { old: false } })
    const old = on('2026-09-10')
    expect(old).toMatchObject({ kg: null, basis: 'test' })
    expect(old.last).toStrictEqual({ day: '2026-09-10', summary: '10 à 40 kg', old: true })
    expect(on('2026-09-10', { start_bw: 0.5, body_kg: 70 })).toMatchObject({
      kg: 35,
      why: 'Environ 50 % de ton poids de 70 kg, pour garder 3 répétitions en réserve. Ajuste dès la première série.',
    })
    // Nor does it ask for more without a load
    const easy = [session('2026-09-10', [[12, null, 'easy']])]
    expect(
      adviseLoad(input({ equipment: 'bodyweight', step_kg: null, load: 'Au sol.', history: easy }))
    ).toMatchObject({ reps: 10, why: 'Au sol.', last: { old: true } })
  })

  test('steps up once every set reached the reps without a hard one', () => {
    const done = [
      session('2026-12-03', [
        [10, 40],
        [10, 40],
        [10, 40, 'right'],
      ]),
    ]
    const advice = adviseLoad(input({ history: done }))
    expect(advice).toMatchObject({ kg: 45, basis: 'up' })
    expect(advice.last).toStrictEqual({
      day: '2026-12-03',
      summary: '3 × 10 à 40 kg',
      old: false,
    })
    // The pain rule holds it
    expect(adviseLoad(input({ history: done, painful: true }))).toMatchObject({
      kg: 40,
      basis: 'hold',
    })
  })

  test('holds a set short or a hard one, steps down two reps short', () => {
    const held = adviseLoad(
      input({
        history: [
          session('2026-12-03', [
            [10, 40],
            [9, 40],
            [10, 40],
          ]),
        ],
      })
    )
    expect(held).toMatchObject({ kg: 40, basis: 'hold' })
    const hard = adviseLoad(
      input({
        history: [
          session('2026-12-03', [
            [10, 40],
            [10, 40, 'hard'],
          ]),
        ],
      })
    )
    expect(hard).toMatchObject({ kg: 40, basis: 'hold' })
    const down = adviseLoad(
      input({
        history: [
          session('2026-12-03', [
            [10, 40],
            [8, 40],
            [7, 40],
          ]),
        ],
      })
    )
    expect(down).toMatchObject({ kg: 35, basis: 'down' })
    // Never under one step
    expect(
      adviseLoad(
        input({
          history: [
            session('2026-12-03', [
              [4, 5],
              [3, 5],
            ]),
          ],
        })
      ).kg
    ).toBeGreaterThanOrEqual(5)
  })

  test('carries the load to new reps by the estimated 1RM and the cue’s reserve', () => {
    // 10 × 40 kg: 1RM 53.3 kg; 6 reps + 2 in reserve → 53.3 / (1 + 8/30) = 42.1 → 40
    const advice = adviseLoad(
      input({
        reps: 6,
        load: 'RPE 8',
        history: [
          session('2026-12-03', [
            [10, 40],
            [10, 40],
          ]),
        ],
      })
    )
    expect(advice).toMatchObject({ kg: 40, basis: 'convert' })
  })

  test('follows the heaviest sets, and the user’s own step for the machine', () => {
    const done = [
      session('2026-12-03', [
        [12, 30],
        [10, 35],
        [10, 35],
      ]),
    ]
    expect(adviseLoad(input({ history: done, step_kg: 2.5 }))).toMatchObject({
      kg: 37.5,
      basis: 'up',
    })
  })

  test('adds reps or seconds to an easy body-weight exercise', () => {
    const easy = adviseLoad(
      input({
        equipment: 'bodyweight',
        step_kg: null,
        reps: 12,
        history: [
          session('2026-12-03', [
            [12, null, 'easy'],
            [12, null, 'easy'],
          ]),
        ],
      })
    )
    expect(easy).toMatchObject({ kg: null, reps: 14, basis: 'up' })
    const held = adviseLoad(
      input({
        equipment: 'bodyweight',
        step_kg: null,
        reps: null,
        seconds: 40,
        history: [
          {
            day: '2026-12-03',
            sets: [
              { reps: null, weight_kg: null, seconds: 40, effort: 'easy', side: null },
              { reps: null, weight_kg: null, seconds: 40, effort: 'easy', side: null },
            ],
          },
        ],
      })
    )
    expect(held).toMatchObject({ seconds: 50, basis: 'up' })
    expect(
      adviseLoad(input({ equipment: 'bodyweight', step_kg: null, load: 'Au poids du corps.' }))
    ).toMatchObject({ basis: 'bodyweight', why: 'Au poids du corps.' })
  })

  test('moves the next set’s load with how the last one went', () => {
    expect(nextSetKg(40, { reps: 10, effort: 'easy' }, 10, 5)).toBe(45)
    expect(nextSetKg(40, { reps: 10, effort: 'right' }, 10, 5)).toBe(40)
    expect(nextSetKg(40, { reps: 9, effort: 'hard' }, 10, 5)).toBe(35)
    expect(nextSetKg(40, { reps: 8, effort: null }, 10, 5)).toBe(35)
    expect(nextSetKg(40, { reps: 8, effort: null }, 10, null)).toBe(40)
  })

  test('says a session’s sets in words, a pair of sides once', () => {
    const at12 = (side: DoneSet['side'], reps: number): DoneSet => ({
      reps,
      weight_kg: 12,
      seconds: null,
      effort: null,
      side,
    })
    const even = [at12('left', 10), at12('right', 10), at12('left', 8), at12('right', 8)]
    expect(setsSummary(even)).toBe('10 à 12 kg, 8 à 12 kg par côté')
    // One side short of the other, or alone: each said, neither a set more
    const sides = [at12('left', 10), at12('right', 10), at12('left', 10), at12('right', 8)]
    expect(setsSummary(sides)).toBe('2 × 10 à 12 kg côté gauche · 10 à 12 kg, 8 à 12 kg côté droit')
    expect(setsSummary(Arr.take(sides, 3))).toBe(
      '2 × 10 à 12 kg côté gauche · 10 à 12 kg côté droit'
    )
    expect(setsSummary(Arr.take(sides, 1))).toBe('10 à 12 kg côté gauche')
    expect(
      setsSummary([
        { reps: null, weight_kg: null, seconds: 45, effort: null, side: null },
        { reps: null, weight_kg: null, seconds: 45, effort: null, side: null },
        { ...at12(null, 10), weight_kg: 22.5 },
      ])
    ).toBe('2 × 45 s, 10 à 22,5 kg')
  })
  test('a hold says its load, a set the watch says nothing of a dash', () => {
    const held = { reps: null, weight_kg: 20, seconds: 45, effort: null, side: null }
    expect(setsSummary([held, held, { ...held, weight_kg: null }])).toBe('2 × 45 s à 20 kg, 45 s')
    expect(setsSummary([{ ...held, weight_kg: null, seconds: null }])).toBe('–')
  })
})
