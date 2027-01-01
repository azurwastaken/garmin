import { assert, describe, test } from '@effect/vitest'
import { Array as Arr, Option, String as Str } from 'effect'

import { catalogueOf } from './catalogue.ts'
import type { LoggedSession, LogRow } from './log.ts'
import { DEFAULT_PROGRAM } from './program.ts'
import type { StrengthProgram } from './program.ts'
import { WITH_BENCH_PRESS } from './testing.ts'
import { workedByKey, weekSets } from './week-sets.ts'

const WEEK = '2026-12-07'
const CATALOGUE = catalogueOf(DEFAULT_PROGRAM)
const byId = (id: string) => CATALOGUE.get(id)?.worked ?? null
const setOf = (exercise: string, set_no: number, more: Partial<LogRow> = {}): LogRow => ({
  session_time: '' as LogRow['session_time'],
  idx: 0,
  day: '',
  finished: '',
  source: 'program',
  session: 'A',
  title: '',
  exercise,
  name: exercise,
  set_no,
  side: null,
  reps: 8,
  weight_kg: 40,
  seconds: null,
  effort: 'right',
  target_reps: 8,
  target_seconds: null,
  target_kg: 40,
  equipment: 'barbell',
  ...more,
})
const on = (day: string, sets: ReadonlyArray<LogRow>): LoggedSession => ({
  time: `${day}T18:00:00.000Z`,
  day,
  finished: `${day}T19:00:00.000Z`,
  source: 'program',
  session: 'A',
  title: 'Séance A',
  sets,
})
const watchSet = (
  activity_id: number,
  idx: number,
  key: string | null,
  side: LogRow['side'] = null
) => {
  const [category = null, exercise_name = null] = key === null ? [] : Str.split(key, '/')
  return { activity_id, idx, category, exercise_name, reps: 8, weight_kg: 60, duration_s: 40, side }
}
const KEYS = new Map([
  ['SQUAT/BARBELL_BACK_SQUAT', 'barbell_squat'],
  ['LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT', 'split_squat'],
])

describe('weekSets', () => {
  test('counts a week as by hand', () => {
    const logged = [
      // The Monday after: another week
      on('2026-12-14', [setOf('barbell_bench_press', 1)]),
      on(
        '2026-12-09',
        Arr.flatMap([1, 2, 3, 4], (set) => [
          setOf('split_squat', set, { side: 'left' }),
          setOf('split_squat', set, { side: 'right', reps: set === 4 ? 0 : 8 }),
        ])
      ),
      on('2026-12-07', [
        setOf('barbell_bent_over_row_overhand', 1, { effort: 'easy' }),
        setOf('barbell_bent_over_row_overhand', 2),
        setOf('barbell_bent_over_row_overhand', 3, { effort: 'hard' }),
        setOf('barbell_bent_over_row_overhand', 4, { effort: null }),
        setOf('barbell_bench_press', 1),
        setOf('barbell_bench_press', 2),
        setOf('barbell_bench_press', 3, { reps: 0 }),
      ]),
      on('2026-12-06', [setOf('barbell_bench_press', 1)]),
    ]
    const watch = {
      activities: [
        { id: 7, day: '2026-12-11', name: 'Musculation', workout_name: null, minutes: 40 },
        { id: 8, day: '2026-12-05', name: 'Musculation', workout_name: null, minutes: 40 },
      ],
      sets: [
        watchSet(7, 0, 'SQUAT/BARBELL_BACK_SQUAT'),
        watchSet(7, 1, 'SQUAT/BARBELL_BACK_SQUAT'),
        watchSet(7, 2, 'LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT', 'left'),
        watchSet(7, 3, 'LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT', 'right'),
        watchSet(7, 4, 'LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT', 'left'),
        watchSet(7, 5, 'SLED/PUSH'),
        watchSet(7, 6, null),
        watchSet(8, 0, 'SQUAT/BARBELL_BACK_SQUAT'),
      ],
    }
    const read = weekSets({
      week: WEEK,
      logged,
      watch,
      byId,
      byKey: (key) => {
        const id = KEYS.get(key)
        return id === undefined ? null : byId(id)
      },
    })
    // Rows 3 × (back, trapezius; biceps, shoulders, core, forearms), bench 2 × (chest; triceps,
    // shoulders), split squats 4 then 2 × (quadriceps, glutes; adductors), squats 2 × (quadriceps;
    // glutes, hamstrings)
    assert.deepStrictEqual(
      Arr.map(read.groups, ({ label, sets }) => [label, sets]),
      [
        ['Quadriceps', 8],
        ['Fessiers', 7],
        ['Adducteurs', 3],
        ['Dos', 3],
        ['Trapèzes', 3],
        ['Épaules', 2.5],
        ['Pectoraux', 2],
        ['Avant-bras', 1.5],
        ['Biceps', 1.5],
        ['Sangle abdominale', 1.5],
        ['Ischio-jambiers', 1],
        ['Triceps', 1],
      ]
    )
    assert.strictEqual(read.to, '2026-12-13')
    assert.strictEqual(read.unknown, 2)
  })

  test('what the app sends the watch under another movement’s key counts as what it is', () => {
    const worked = workedByKey(DEFAULT_PROGRAM, CATALOGUE)
    assert.deepStrictEqual(
      Arr.map(DEFAULT_PROGRAM.exercises, ({ garmin }) =>
        worked.get(`${garmin.category}/${garmin.exercise_name}`)
      ),
      Arr.map(DEFAULT_PROGRAM.exercises, ({ id }) => byId(id) ?? undefined)
    )
  })

  test('a side alone is a set begun, and two of two days are two', () => {
    const alone = (day: string, side: 'left' | 'right') =>
      on(day, [setOf('split_squat', 1, { side })])
    const read = weekSets({
      week: WEEK,
      logged: [alone('2026-12-09', 'right'), alone('2026-12-07', 'left')],
      watch: { activities: [], sets: [] },
      byId,
      byKey: () => null,
    })
    assert.deepStrictEqual(
      Arr.map(read.groups, ({ label, sets }) => [label, sets]),
      [
        ['Fessiers', 2],
        ['Quadriceps', 2],
        ['Adducteurs', 1],
      ]
    )
  })

  test('what was done freely counts the same once the programme has it', () => {
    const read = (program: StrengthProgram) => {
      const catalogue = catalogueOf(program)
      return weekSets({
        week: WEEK,
        logged: [
          on(
            '2026-12-07',
            Arr.map([1, 2, 3], (set) => setOf('barbell_bench_press', set))
          ),
        ],
        watch: { activities: [], sets: [] },
        byId: (id) => catalogue.get(id)?.worked ?? null,
        byKey: () => null,
      })
    }
    const before = read(DEFAULT_PROGRAM)
    assert.deepStrictEqual(
      Arr.map(before.groups, ({ label, sets }) => [label, sets]),
      [
        ['Pectoraux', 3],
        ['Épaules', 1.5],
        ['Triceps', 1.5],
      ]
    )
    assert.strictEqual(before.unknown, 0)
    assert.deepStrictEqual(read(WITH_BENCH_PRESS), before)
  })

  test('the left side with one exercise, the right one with another: one set', () => {
    const replaced = on('2026-12-07', [
      setOf('split_squat', 1, { side: 'left' }),
      setOf('split_squat', 1, { side: 'right' }),
      setOf('split_squat', 2, { side: 'left' }),
      setOf('step_down', 2, { side: 'right' }),
      setOf('step_down', 3, { side: 'left' }),
      setOf('step_down', 3, { side: 'right' }),
    ])
    const read = weekSets({
      week: WEEK,
      logged: [replaced],
      watch: { activities: [], sets: [] },
      byId,
      byKey: () => null,
    })
    assert.strictEqual(
      Arr.findFirst(read.groups, ({ group }) => group === 'quadriceps').pipe(
        Option.map(({ sets }) => sets),
        Option.getOrNull
      ),
      3
    )
  })
})
