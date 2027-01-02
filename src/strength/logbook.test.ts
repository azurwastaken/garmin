import { expect, layer } from '@effect/vitest'
import {
  Array as Arr,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Order,
  Path,
  Record as Rec,
} from 'effect'

import { dataDir, put, rows, sql, testLayer } from '../../test/fixtures.ts'
import { Anatomy } from '../anatomy/anatomy.ts'
import type { Instant } from '../caffeine/intake.ts'
import { Storage } from '../ingest.ts'
import { Statuses } from '../morning/statuses.ts'

import { lightSets } from './lighter.ts'
import type { LoggedSet, SessionLog } from './log.ts'
import { Logbook } from './logbook.ts'
import { Strength } from './strength.ts'

const TestLayer = testLayer(
  Strength.layer.pipe(
    Layer.provideMerge(Statuses.layer),
    Layer.provideMerge(Logbook.layer),
    Layer.provideMerge(Anatomy.layer),
    Layer.provideMerge(Storage)
  )
)

const files = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = path.join(yield* dataDir, 'strength', 'log', '1969')
  return (yield* fs.exists(directory))
    ? Arr.sort(yield* fs.readDirectory(directory), Order.String)
    : []
})

// A file of data/strength/ as written, to the byte
const written = (...segments: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* fs.readFileString(path.join(yield* dataDir, 'strength', ...segments))
  })

// The test clock: frozen at 1970-01-01T00:00:00Z
const session = (time: string): SessionLog => ({
  time: time as Instant,
  finished: '1969-12-31T23:50:00.000Z' as Instant,
  source: 'home',
  session: 'chaise-jambes',
  title: 'Jambes de coureur',
  variant: null,
  sets: [
    {
      exercise: 'wall_sit',
      name: 'Chaise contre le mur (isométrique)',
      set: 1,
      side: null,
      reps: null,
      weight_kg: null,
      seconds: 45,
      effort: 'right',
      target_reps: null,
      target_seconds: 45,
      target_kg: null,
      equipment: 'bodyweight',
    },
  ],
})

layer(TestLayer)('Logbook', (test) => {
  test.effect(
    'writes each session to its own file, ingests its sets, and deletes it by its time',
    () =>
      Effect.gen(function* () {
        const logbook = yield* Logbook
        // A session in the future is refused, nothing written
        const ahead = yield* logbook
          .save({
            ...session('1970-01-01T01:00:00.000Z'),
            finished: '1970-01-01T01:30:00.000Z' as Instant,
          })
          .pipe(Effect.exit)
        expect(Exit.isFailure(ahead)).toBe(true)

        const first = yield* logbook.save(session('1969-12-31T23:10:00.000Z'))
        // Sent again, its answer lost on the way: written once, as last sent
        const again = { ...session('1969-12-31T23:10:00.000Z'), note: 'Genou sage' }
        expect(yield* logbook.save(again)).toStrictEqual({ ...first, note: 'Genou sage' })
        // Another of the same instant: the next millisecond, never over the first
        const second = yield* logbook.save({
          ...session('1969-12-31T23:10:00.000Z'),
          session: 'mollets',
        })
        expect(second.time).toBe('1969-12-31T23:10:00.001Z')
        expect(yield* files).toStrictEqual([
          '1969-12-31T23-10-00.000Z.json',
          '1969-12-31T23-10-00.001Z.json',
        ])
        expect(yield* written('log', '1969', '1969-12-31T23-10-00.000Z.json')).toBe(
          '{"time":"1969-12-31T23:10:00.000Z","finished":"1969-12-31T23:50:00.000Z","source":"home","session":"chaise-jambes","title":"Jambes de coureur","variant":null,"sets":[{"exercise":"wall_sit","name":"Chaise contre le mur (isométrique)","set":1,"side":null,"reps":null,"weight_kg":null,"seconds":45,"effort":"right","target_reps":null,"target_seconds":45,"target_kg":null,"equipment":"bodyweight"}],"note":"Genou sage"}'
        )
        expect(
          yield* rows(
            sql`SELECT session_time, day, exercise, seconds, effort FROM strength_log ORDER BY session_time`
          )
        ).toStrictEqual([
          {
            session_time: first.time,
            day: '1970-01-01',
            exercise: 'wall_sit',
            seconds: 45,
            effort: 'right',
          },
          {
            session_time: second.time,
            day: '1970-01-01',
            exercise: 'wall_sit',
            seconds: 45,
            effort: 'right',
          },
        ])

        // The page sees it: in the logbook, and in the home session's next hold
        const view = yield* Strength.use((strength) => strength.view('maison'))
        expect(Arr.map(view.logged, (logged) => logged.title)).toStrictEqual([
          'Jambes de coureur',
          'Jambes de coureur',
        ])
        expect(view.history.total).toBe(2)
        const run = yield* Strength.use((strength) =>
          strength.run('home', 'chaise-jambes', 'maison', null)
        )
        expect(run?.exercises['wall_sit']?.advice.last).toStrictEqual({
          day: '1970-01-01',
          summary: '45 s',
          old: false,
        })
        expect(
          yield* Strength.use((strength) => strength.run('home', 'nope', 'maison', null))
        ).toBeNull()

        yield* logbook.remove(first.time)
        expect(yield* files).toStrictEqual(['1969-12-31T23-10-00.001Z.json'])
        expect(yield* rows(sql`SELECT count(*) AS n FROM strength_log`)).toStrictEqual([{ n: 1 }])
        expect(Exit.isFailure(yield* logbook.remove(first.time).pipe(Effect.exit))).toBe(true)
      })
  )

  test.effect('writes no session over one with more sets, nor over a file it cannot read', () =>
    Effect.gen(function* () {
      const logbook = yield* Logbook
      const one = session('1969-12-29T18:00:00.000Z')
      yield* logbook.save({ ...one, sets: [...one.sets, ...one.sets] })
      expect((yield* logbook.save(one)).time).toBe('1969-12-29T18:00:00.001Z')
      // A free one may have lost an exercise since: sent again, it is the same session
      const free: SessionLog = {
        ...session('1969-12-28T18:00:00.000Z'),
        source: 'free',
        session: 'libre',
      }
      yield* logbook.save({ ...free, sets: [...free.sets, ...free.sets] })
      expect((yield* logbook.save(free)).time).toBe(free.time)

      yield* put('strength/log/1969/1969-12-30T18-00-00.000Z.json', '{')
      const beside = yield* logbook.save(session('1969-12-30T18:00:00.000Z'))
      expect(beside.time).toBe('1969-12-30T18:00:00.001Z')
      expect(yield* written('log', '1969', '1969-12-30T18-00-00.000Z.json')).toBe('{')
    })
  )

  test.effect('keeps a machine’s settings, and forgets them when emptied', () =>
    Effect.gen(function* () {
      const logbook = yield* Logbook
      expect(yield* logbook.machines).toStrictEqual({})
      yield* logbook.setMachine('calf_raise_bent', { note: 'Siège 4', step_kg: 2.5 })
      yield* logbook.setMachine('split_squat', { note: null, step_kg: 1 })
      expect(yield* logbook.machines).toStrictEqual({
        calf_raise_bent: { note: 'Siège 4', step_kg: 2.5 },
        split_squat: { note: null, step_kg: 1 },
      })
      expect(yield* written('machines.json')).toBe(
        '{\n  "calf_raise_bent": {\n    "note": "Siège 4",\n    "step_kg": 2.5\n  },\n  "split_squat": {\n    "note": null,\n    "step_kg": 1\n  }\n}\n'
      )
      // The player's next load takes the machine's own step
      const run = yield* Strength.use((strength) => strength.run('program', 'A', 'gym', null))
      expect(run?.exercises['calf_raise_bent']?.advice.step_kg).toBe(2.5)
      expect(run?.exercises['calf_raise_bent']?.machine?.note).toBe('Siège 4')
      yield* logbook.setMachine('calf_raise_bent', { note: null, step_kg: null })
      expect(yield* logbook.machines).toStrictEqual({ split_squat: { note: null, step_kg: 1 } })
    })
  )
})

layer(TestLayer)('Strength.run', (test) => {
  test.effect(
    'runs the morning’s lightened session: sets halved, the swapped as their regression',
    () =>
      Effect.gen(function* () {
        const strength = yield* Strength
        const full = yield* strength.run('program', 'A', 'gym', null)
        const light = yield* strength.run('program', 'A', 'gym', ['split_squat'])
        const setsOf = (run: typeof full, id: string) =>
          Option.getOrUndefined(
            Arr.findFirst(run?.steps ?? [], (step) => step.logged && step.exercise === id)
          )?.sets ?? 0
        expect(full?.light).toBeNull()
        expect(light?.light).toStrictEqual(['split_squat'])
        expect(light?.subtitle).toMatch(/version allégée$/u)
        for (const id of Rec.keys(full?.exercises ?? {})) {
          expect(setsOf(light, id)).toBe(lightSets(setsOf(full, id)))
        }
        // The step-down is eccentric, the split squat the morning's to regress; the rest as planned
        expect(light?.exercises['step_down']?.swap).toMatchObject({ why: 'eccentric' })
        expect(light?.exercises['split_squat']?.swap?.why).toBe('pain')
        expect(light?.exercises['split_squat']?.swap?.regression).toMatch(/^Fente statique/u)
        expect(light?.exercises['romanian_deadlift']?.swap).toBeNull()
        expect(full?.exercises['step_down']?.swap).toBeNull()
      })
  )
})

// The split squat, three sets a side: whoever wrote them, a side is never read as a set
layer(TestLayer)('An exercise done a side at a time, read back', (test) => {
  const KEY = 'LUNGE/DUMBBELL_BULGARIAN_SPLIT_SQUAT'
  const set = (number: number, side: LoggedSet['side'], reps: number, kg: number): LoggedSet => ({
    exercise: 'split_squat',
    name: 'Fente bulgare',
    set: number,
    side,
    reps,
    weight_kg: kg,
    seconds: null,
    effort: null,
    target_reps: null,
    target_seconds: null,
    target_kg: null,
    equipment: 'dumbbell',
  })
  const noted = (time: string, log: Partial<SessionLog>): SessionLog => ({
    ...session(time),
    finished: time as Instant,
    title: 'Séance',
    ...log,
  })
  const read = Effect.gen(function* () {
    const strength = yield* Strength
    const run = yield* strength.run('program', 'A', 'gym', null)
    const { last, logged, progressions } = yield* strength.history(12)
    const points = Arr.findFirst(progressions, ({ key }) => key === KEY)
    return {
      last: run?.exercises['split_squat']?.advice.last?.summary,
      noted: logged[0]?.exercises[0]?.summary,
      shown: last?.exercises[0]?.summary,
      point: Option.getOrUndefined(Option.flatMap(points, (each) => Arr.last(each.points))),
    }
  })

  test.effect('on the watch, in the player, in a free session', () =>
    Effect.gen(function* () {
      const logbook = yield* Logbook
      yield* rows(sql`INSERT INTO activities (id, sport, start_time, start_local, day, workout_name)
        VALUES (1, 'strength_training', '1969-12-20T17:00:00Z', '1969-12-20T18:00:00', '1969-12-20',
          'Renfo A - sam 20/12 - Lourd et lent')`)
      yield* Effect.forEach([0, 1, 2, 3, 4, 5], (idx) =>
        rows(sql`INSERT INTO strength_sets
          (activity_id, idx, category, exercise_name, reps, weight_kg, duration_s, source)
          VALUES (1, ${idx}, 'LUNGE', 'DUMBBELL_BULGARIAN_SPLIT_SQUAT', 10, 12, 48, 'fit')`)
      )
      const watch = yield* read
      expect([watch.last, watch.shown]).toStrictEqual([
        '3 × 10 à 12 kg par côté',
        '3 × 10 à 12 kg par côté',
      ])
      expect(watch.point).toMatchObject({ sets: 3, reps: 30, seconds: 144 })

      const sides = Arr.flatMap([1, 2, 3], (number) => [
        set(number, 'left', 10, 12),
        set(number, 'right', number === 3 ? 8 : 10, 12),
      ])
      yield* logbook.save(
        noted('1969-12-27T18:00:00.000Z', {
          source: 'program',
          session: 'A',
          variant: 'gym',
          sets: sides,
        })
      )
      const player = yield* read
      const said = '3 × 10 à 12 kg côté gauche · 2 × 10 à 12 kg, 8 à 12 kg côté droit'
      expect([player.last, player.noted, player.shown]).toStrictEqual([said, said, said])
      expect(player.point).toMatchObject({ sets: 3, reps: 30 })

      // Whole sets of it are sets, whatever the programme does a side at a time
      const whole = Arr.map([1, 2, 3, 4], (number) => set(number, null, 10, 16))
      yield* logbook.save(
        noted('1969-12-29T18:00:00.000Z', { source: 'free', session: 'libre', sets: whole })
      )
      const free = yield* read
      const four = '4 × 10 à 16 kg'
      expect([free.last, free.noted, free.shown]).toStrictEqual([four, four, four])
      expect(free.point).toMatchObject({ sets: 4, reps: 40 })
    })
  )
})

// What a record is held against (pr.ts): each exercise's best of the sessions before today
layer(TestLayer)('Strength.run, the best before today', (test) => {
  // A strength session of the watch, its sets under a Garmin key
  const watched = (
    id: number,
    day: string,
    key: readonly [string, string],
    sets: ReadonlyArray<{ readonly reps: number; readonly kg: number }>
  ) =>
    Effect.gen(function* () {
      yield* rows(sql`INSERT INTO activities (id, sport, start_time, start_local, day)
        VALUES (${id}, 'strength_training', ${`${day}T17:00:00Z`}, ${`${day}T18:00:00`}, ${day})`)
      yield* Effect.forEach(sets, ({ reps, kg }, idx) =>
        rows(sql`INSERT INTO strength_sets
          (activity_id, idx, category, exercise_name, reps, weight_kg, duration_s, source)
          VALUES (${id}, ${idx}, ${key[0]}, ${key[1]}, ${reps}, ${kg}, 48, 'fit')`)
      )
    })
  const bestOfRun = (regress: ReadonlyArray<string> | null) =>
    Effect.map(
      Strength.use((strength) => strength.run('program', 'A', 'gym', regress)),
      (run) => (id: string) => run?.exercises[id]?.best
    )

  test.effect('reads the logbook, the session of today left out', () =>
    Effect.gen(function* () {
      const logbook = yield* Logbook
      const held = (time: string, seconds: number): SessionLog => {
        const log = session(time)
        return { ...log, sets: Arr.map(log.sets, (set) => ({ ...set, seconds })) }
      }
      const best = Effect.map(
        Strength.use((strength) => strength.run('home', 'chaise-jambes', 'maison', null)),
        (run) => run?.exercises['wall_sit']?.best
      )
      // Paris is an hour ahead: a session of the evening of the 31st in UTC is one of today
      yield* logbook.save(held('1969-12-31T23:10:00.000Z', 90))
      expect(yield* best).toBeNull()
      yield* logbook.save(held('1969-12-28T18:00:00.000Z', 50))
      yield* logbook.save(held('1969-12-30T18:00:00.000Z', 45))
      expect(yield* best).toStrictEqual({ top_kg: null, e1rm_kg: null, seconds: 50 })
    })
  )

  test.effect(
    'reads the watch’s sets under the exact Garmin key, and nothing for what is done softer',
    () =>
      Effect.gen(function* () {
        const lunge = ['LUNGE', 'DUMBBELL_BULGARIAN_SPLIT_SQUAT'] as const
        yield* watched(1, '1969-12-20', lunge, [
          { reps: 10, kg: 12 },
          { reps: 6, kg: 14 },
        ])
        yield* watched(2, '1970-01-01', lunge, [{ reps: 10, kg: 30 }])
        yield* watched(3, '1969-12-20', ['DEADLIFT', 'ROMANIAN_DEADLIFT'], [{ reps: 8, kg: 60 }])
        // The step-down's key is only the closest: another exercise's sets
        yield* watched(4, '1969-12-20', ['SQUAT', 'PARTIAL_SINGLE_LEG_SQUAT'], [{ reps: 8, kg: 6 }])
        const deadlift = { top_kg: 60, e1rm_kg: 76, seconds: null }

        const full = yield* bestOfRun(null)
        expect(full('split_squat')).toStrictEqual({ top_kg: 14, e1rm_kg: 16.8, seconds: null })
        expect(full('romanian_deadlift')).toStrictEqual(deadlift)
        expect(full('step_down')).toBeNull()

        // The morning's lighter version: none for the exercise swapped, the others keep theirs
        const light = yield* bestOfRun(['split_squat'])
        expect(light('split_squat')).toBeNull()
        expect(light('romanian_deadlift')).toStrictEqual(deadlift)

        // A knee pinned at 5 on the body map: none for the exercises that load it
        yield* rows(sql`INSERT INTO journal (time, day, text, body)
          VALUES ('1969-12-31T08:00:00.000Z', '1969-12-31', 'Genou',
            '{"structure":"patellar_ligament_r","side":"right","pain":5,"kind":"sourde","when":[]}')`)
        const sore = yield* bestOfRun(null)
        expect(sore('split_squat')).toBeNull()
        expect(sore('romanian_deadlift')).toStrictEqual(deadlift)
        const home = yield* Strength.use((strength) =>
          strength.run('home', 'chaise-jambes', 'maison', null)
        )
        expect(home?.exercises['wall_sit']?.flag).not.toBeNull()
        expect(home?.exercises['wall_sit']?.best).toBeNull()
      })
  )
})
