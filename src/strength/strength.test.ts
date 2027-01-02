import { layer } from '@effect/vitest'
import { Array as Arr, Effect, FileSystem, Layer, Path, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { anatomyCatalog, dataDir, testLayer } from '../../test/fixtures.ts'
import { Anatomy } from '../anatomy/anatomy.ts'
import type { Instant } from '../caffeine/intake.ts'
import { Storage } from '../ingest.ts'
import { Statuses } from '../morning/statuses.ts'

import type { DoneSet } from './loads.ts'
import type { LoggedSet, SessionLog } from './log.ts'
import { Logbook } from './logbook.ts'
import { DEFAULT_PROGRAM, PROGRAM_PATH } from './program.ts'
import {
  lastOf,
  proposalOf,
  proposeWeek,
  Strength,
  unknownStructures,
  weekDayOf,
} from './strength.ts'
import { WITH_BENCH_PRESS } from './testing.ts'

const PAIN = [{ structure: 'rectus_femoris_r', day: '2026-11-22', pain: 3 }]

const propose = (week: string, change: Partial<Parameters<typeof proposeWeek>[0]> = {}) =>
  proposeWeek({
    program: DEFAULT_PROGRAM,
    week,
    today: '2026-11-24',
    variant: 'gym',
    days: [],
    lastBefore: () => null,
    pains: [],
    labelOf: (id) => id,
    ...change,
  })

describe('the week’s proposal', () => {
  test('follows the programme’s order after the last session named', () => {
    expect(Arr.map(propose('2026-11-30').sessions, (s) => [s.day, s.session])).toStrictEqual([
      ['2026-11-30', 'A'],
      ['2026-12-03', 'B'],
    ])
    expect(
      Arr.map(propose('2026-11-30', { lastBefore: () => 'A' }).sessions, (s) => s.session)
    ).toStrictEqual(['B', 'A'])
  })

  test('carries the pain rule into the session and onto the watch', () => {
    const [first] = propose('2026-11-30', {
      pains: PAIN,
      labelOf: (id) => (id === 'rectus_femoris_r' ? 'droit fémoral, côté droit' : id),
    }).sessions
    expect(Arr.map(first?.pain ?? [], (flag) => flag.exercise_id)).toStrictEqual([
      'split_squat',
      'step_down',
    ])
    expect(first?.workout.description).toContain(
      'Règle des 3/10 (droit fémoral, côté droit 3/10) : Fente bulgare → Fente statique au poids du corps'
    )
  })

  test('places nothing in the recovery week after the marathon', () => {
    const recovery = propose('2027-04-05', { today: '2027-04-01' })
    expect(recovery.placement.slots).toHaveLength(2)
    expect(recovery.sessions).toStrictEqual([])
  })

  test('answers the coach without the plans’ internals', () => {
    const answer = proposalOf(propose('2026-11-30', { variant: 'maison' }))
    expect(answer.sessions[0]).toMatchObject({
      day: '2026-11-30',
      session: 'A',
      phase: 'Base : réapprendre les mouvements',
      workout_name: 'Renfo A - lun 30/11 - Lourd et lent (maison)',
    })
    expect(answer.sessions[0]?.exercises[0]).toMatchObject({
      id: 'split_squat',
      name: 'Fente bulgare, pied arrière sur la chaise',
      sets: 3,
      reps: 12,
    })
  })
})

describe('what a free session starts from', () => {
  const at = (side: DoneSet['side'], reps = 8, weight_kg = 12): DoneSet => ({
    reps,
    weight_kg,
    seconds: null,
    effort: null,
    side,
  })
  const last = (sets: ReadonlyArray<DoneSet>, day = '2026-12-07') =>
    lastOf([{ day, sets }], '2026-12-13')

  test('the last time’s sets, a side never one, its top load and what was done at it', () => {
    const sides = Arr.flatMap([1, 2, 3], () => [at('left'), at('right')])
    expect(last(sides)).toStrictEqual({ sets: 3, amount: 8, weight_kg: 12 })
    expect(last(Arr.take(sides, 3))?.sets).toBe(2)
    // Hevy's: a row a set
    expect(last(Arr.makeBy(4, () => at(null)))?.sets).toBe(4)
    expect(last([at(null, 10, 10), at(null, 6, 14), at(null, 0, 16)])).toStrictEqual({
      sets: 2,
      amount: 6,
      weight_kg: 14,
    })
  })

  test('nothing after ninety days, nor without a last time', () => {
    expect(last([at(null)], '2026-09-14')?.sets).toBe(1)
    expect(last([at(null)], '2026-09-13')).toBeNull()
    expect(lastOf([], '2026-12-13')).toBeNull()
  })
})

describe('a day for the scheduler', () => {
  const run = {
    name: "Plan - mar 24/11 - Reprise 25' EF < 150",
    description: null,
    sport: 'running',
    steps: 'interval 25:00 HR 125-150',
    minutes: 30,
    km: null,
  }

  test('warns of a calendar run still to do, not of one a run done replaced', () => {
    expect(weekDayOf('2026-11-24', [], [run], 160, null)).toMatchObject({
      type: 'easy',
      calendar: [run.name],
      strength: false,
    })
    const treadmill = { sport: 'treadmill_running', minutes: 33, km: 4.3, z45_minutes: 0 }
    expect(weekDayOf('2026-11-24', [treadmill], [run], 160, null)).toMatchObject({
      type: 'easy',
      calendar: [],
    })
  })

  test('says what illness or injury covers the day', () => {
    expect(weekDayOf('2026-11-24', [], [run], 160, 'malade ce jour-là')).toMatchObject({
      blocked: 'malade ce jour-là',
    })
  })

  test('judges the runs alone, and marks a strength session done or planned', () => {
    const renfo = { ...run, name: 'Renfo A', sport: 'strength_training', steps: null }
    expect(weekDayOf('2026-11-30', [], [renfo], 160, null)).toMatchObject({
      type: 'rest',
      calendar: ['Renfo A'],
      strength: true,
    })
    expect(
      weekDayOf(
        '2026-11-30',
        [{ sport: 'strength_training', minutes: 50, km: null, z45_minutes: 0 }],
        [],
        160,
        null
      )
    ).toMatchObject({ type: 'rest', strength: true })
  })
})

describe('the live anatomy model', () => {
  test('refuses a programme muscle its catalog lacks, with the closest ids; none without it', () => {
    expect(unknownStructures(DEFAULT_PROGRAM, anatomyCatalog)).toContain(
      'split_squat : vastus_medialis_l inconnu'
    )
    expect(unknownStructures(DEFAULT_PROGRAM, null)).toBeNull()
    const knee = {
      ...DEFAULT_PROGRAM,
      exercises: [
        {
          ...DEFAULT_PROGRAM.exercises[0],
          id: 'split_squat',
          primary: ['vastus_lateralis_l', 'vastus_lateralis_r'],
          secondary: [],
        },
      ],
    }
    expect(unknownStructures(knee as typeof DEFAULT_PROGRAM, anatomyCatalog)).toBeNull()
  })
})

const TestLayer = testLayer(
  Strength.layer.pipe(
    Layer.provideMerge(Statuses.layer),
    Layer.provideMerge(Logbook.layer),
    Layer.provideMerge(Anatomy.layer),
    Layer.provideMerge(Storage)
  )
)

layer(TestLayer)('the programme’s file', (test) => {
  test.effect('is written indented by two spaces with a final newline, and read back', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const strength = yield* Strength
      yield* strength.setProgram(DEFAULT_PROGRAM)
      const text = yield* fs.readFileString(path.join(yield* dataDir, PROGRAM_PATH))
      const head =
        '{\n  "agreed": "2026-11-24",\n  "sessions_per_week": 2,\n  "min_hours_apart": 48,\n  "pain_rule": {\n    "threshold": 3,\n    "days": 14\n  },\n  "phases": [\n    {\n      "kind": "base",\n'
      const tail = '\n      "maison": null\n    }\n  ]\n}\n'
      expect(Str.slice(text, 0, head.length)).toBe(head)
      expect(Str.slice(text, -tail.length)).toBe(tail)
      // Written down, it is the default all the same
      expect(yield* strength.program).toStrictEqual({ program: DEFAULT_PROGRAM, saved: false })
    })
  )

  test.effect(
    'the number of sessions a week changes alone, and makes nobody’s programme of it',
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const strength = yield* Strength
        const file = path.join(yield* dataDir, PROGRAM_PATH)
        yield* fs.remove(file, { force: true })
        yield* strength.setWeekly(3)
        expect(yield* strength.program).toStrictEqual({
          program: { ...DEFAULT_PROGRAM, sessions_per_week: 3 },
          saved: false,
        })
        // Claude's, its exercise's cue alone another: its own, before the number changes and after
        const [first, ...others] = DEFAULT_PROGRAM.exercises
        const own = {
          ...DEFAULT_PROGRAM,
          exercises:
            first === undefined ? others : [{ ...first, cue: 'Plus lentement.' }, ...others],
        }
        yield* strength.setProgram(own)
        expect((yield* strength.program).saved).toBe(true)
        yield* strength.setWeekly(4)
        expect(yield* strength.program).toStrictEqual({
          program: { ...own, sessions_per_week: 4 },
          saved: true,
        })
        // Two at once: both there
        yield* Effect.all([strength.setWeekly(5), strength.setProgram(DEFAULT_PROGRAM)], {
          concurrency: 'unbounded',
        })
        expect((yield* strength.program).program.exercises).toStrictEqual(DEFAULT_PROGRAM.exercises)
        // One that does not read is left as it is
        yield* fs.writeFileString(file, '{"agreed": ')
        expect((yield* Effect.flip(strength.setWeekly(2)))._tag).toBe('StrengthError')
        expect(yield* fs.readFileString(file)).toBe('{"agreed": ')
        yield* fs.remove(file)
      })
  )
})

layer(TestLayer)('one movement, whatever the id it was noted under', (test) => {
  // Three sets of ten
  const noted = (
    time: string,
    { exercise, name, weight_kg }: Pick<LoggedSet, 'exercise' | 'name' | 'weight_kg'>
  ): SessionLog => ({
    time: time as Instant,
    finished: time as Instant,
    source: 'free',
    session: 'libre',
    title: 'Séance libre',
    variant: null,
    sets: Arr.map([1, 2, 3], (set) => ({
      exercise,
      name,
      set,
      side: null,
      reps: 10,
      weight_kg,
      seconds: null,
      effort: null,
      target_reps: null,
      target_seconds: null,
      target_kg: null,
      equipment: weight_kg === null ? 'bodyweight' : 'barbell',
    })),
  })
  const lineOf = (line: string) =>
    Effect.map(
      Strength.use((strength) => strength.history(12)),
      ({ progressions }) => Arr.filter(progressions, ({ key }) => key === line)
    )

  test.effect('done freely, then in the programme: its line, and the next load', () =>
    Effect.gen(function* () {
      const strength = yield* Strength
      const logbook = yield* Logbook
      const pressed = {
        exercise: 'barbell_bench_press',
        name: 'Développé couché à la barre',
        weight_kg: 60,
      }
      yield* logbook.save(noted('1969-12-22T17:00:00.000Z', pressed))
      yield* logbook.save(noted('1969-12-29T17:00:00.000Z', pressed))
      // What was done comes first, from its last time
      const last = { sets: 3, amount: 10, weight_kg: 60 }
      const firstChoice = Effect.map(strength.choices, ([first]) => [first?.id, first?.last])
      expect(yield* firstChoice).toStrictEqual(['barbell_bench_press', last])
      const before = yield* lineOf('BENCH_PRESS/BARBELL_BENCH_PRESS')
      expect(Arr.map(before, ({ name, points }) => [name, points.length])).toStrictEqual([
        ['Développé couché à la barre', 2],
      ])
      yield* strength.setProgram(WITH_BENCH_PRESS)
      const after = yield* lineOf('BENCH_PRESS/BARBELL_BENCH_PRESS')
      expect(Arr.map(after, ({ name }) => name)).toStrictEqual(['Développé couché'])
      expect(after[0]?.points).toStrictEqual(before[0]?.points)
      expect(yield* firstChoice).toStrictEqual(['developpe_couche', last])
      const run = yield* strength.run('program', 'A', 'gym', null)
      expect(run?.exercises['developpe_couche']?.advice.last).toStrictEqual({
        day: '1969-12-29',
        summary: '3 × 10 à 60 kg',
        old: false,
      })
    })
  )

  test.effect('what stands in for an exercise has its own load, and the reserve asked for', () =>
    Effect.gen(function* () {
      const strength = yield* Strength
      const logbook = yield* Logbook
      yield* logbook.save(
        noted('1969-12-24T17:00:00.000Z', {
          exercise: 'dumbbell_bench_press',
          name: 'Développé couché aux haltères',
          weight_kg: 20,
        })
      )
      yield* strength.setProgram(WITH_BENCH_PRESS)
      const run = yield* strength.run('program', 'A', 'gym', null)
      const replacements = run?.replacements['developpe_couche']
      expect(replacements).toMatchObject({ groups: ['Pectoraux'], spared: false })
      expect(replacements?.offers[0]).toMatchObject({
        id: 'dumbbell_bench_press',
        needs: 'Deux haltères',
        load: '3 répétitions en réserve',
        // Its ten repetitions reached, a step up
        advice: { kg: 22, last: { day: '1969-12-24', summary: '3 × 10 à 20 kg' } },
      })
    })
  )

  test.effect('a home session’s copy of the programme’s, which no key of Garmin names', () =>
    Effect.gen(function* () {
      const logbook = yield* Logbook
      const split = { name: 'Fente bulgare, pied arrière sur une chaise', weight_kg: null }
      yield* logbook.save(
        noted('1969-12-20T17:00:00.000Z', { ...split, exercise: 'chair_split_squat' })
      )
      yield* logbook.save(
        noted('1969-12-27T17:00:00.000Z', { ...split, exercise: 'split_squat_maison' })
      )
      const line = yield* lineOf('JARVIS/SPLIT_SQUAT_MAISON')
      expect(Arr.map(line, ({ points }) => points.length)).toStrictEqual([2])
    })
  )
})
