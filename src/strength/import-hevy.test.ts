import { expect, layer } from '@effect/vitest'
import { Array as Arr, Effect, FileSystem, Layer, Path, Record as Rec } from 'effect'
import { TestClock } from 'effect/testing'

import { dataDir, rows, sql, testLayer } from '../../test/fixtures.ts'
import { Anatomy } from '../anatomy/anatomy.ts'
import type { Instant } from '../caffeine/intake.ts'
import { Storage } from '../ingest.ts'
import { Statuses } from '../morning/statuses.ts'

import { bringHevy, previewHevy } from './import-hevy.ts'
import type { Brought, HevyPreview } from './import-hevy.ts'
import { HEVY_PATH } from './log.ts'
import type { SessionLog } from './log.ts'
import { Logbook } from './logbook.ts'
import { both, DEFAULT_PROGRAM } from './program.ts'
import { Strength } from './strength.ts'
import { WITH_BENCH_PRESS, withExercise } from './testing.ts'

const TestLayer = testLayer(
  Strength.layer.pipe(
    Layer.provideMerge(Statuses.layer),
    Layer.provideMerge(Logbook.layer),
    Layer.provideMerge(Anatomy.layer),
    Layer.provideMerge(Storage)
  )
)

const NOW = Date.parse('2026-12-13T10:00:00.000Z')
const HEADER = 'title,start_time,end_time,exercise_title,set_type,weight_kg,reps,duration_seconds'
const row = (day: string, name: string, kg = '') =>
  `Haut,"${day}, 18:30","${day}, 19:20",${name},normal,${kg},8,`
const file = (...sets: ReadonlyArray<string>) => Arr.join([HEADER, ...sets], '\n')

// A session followed here on 2 November
const MINE: SessionLog = {
  time: '2026-11-02T07:00:00.000Z' as Instant,
  finished: '2026-11-02T07:20:00.000Z' as Instant,
  source: 'home',
  session: 'chaise-jambes',
  title: 'Jambes de coureur',
  variant: null,
  sets: [
    {
      exercise: 'wall_sit',
      name: 'Chaise contre le mur',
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
}

// An exercise Claude may take out again
const WITH_ONE_MORE = withExercise({
  id: 'tirage_portique',
  name: 'Tirage au portique',
  garmin: { category: 'PULL_UP', exercise_name: 'BURPEE_PULL_UP', match: 'exact' },
  dose: { sets: 3, reps: 8, load: 'Poids du corps' },
  primary: both('latissimus_dorsi'),
  secondary: [],
})

const allOf = (names: ReadonlyArray<string>, answer: string | null) =>
  Rec.fromEntries(Arr.map(names, (name) => [name, answer] as const))

const brought = Effect.map(
  rows<{ exercise: string }>(
    sql`SELECT exercise FROM strength_log WHERE source = 'hevy' ORDER BY session_time, idx`
  ),
  Arr.map(({ exercise }) => exercise)
)
const isWritten = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const { join } = yield* Path.Path
  return yield* fs.exists(join(yield* dataDir, HEVY_PATH))
})

layer(TestLayer)('a Hevy file, looked at then brought in', (test) => {
  test.effect('no name is kept that was not asked, whatever the days noted hold of it', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      yield* logbook.save(MINE)
      const seen = yield* Effect.forEach(
        [
          ['', ''],
          ['10', ''],
          ['', '10'],
          ['10', '10'],
        ] as const,
        ([noted, added]) =>
          Effect.gen(function* () {
            const text = file(
              row('2 Nov 2026', 'Pull Up', noted),
              row('9 Nov 2026', 'Pull Up', added)
            )
            const { add, aside, unsure } = yield* previewHevy(text)
            const names = Arr.map(unsure, ({ name }) => name)
            // Nothing said of what it asks, then the name kept, then an exercise
            const answers = [{}, allOf(names, null), allOf(names, 'pull_ups')]
            const written = yield* Effect.forEach(answers, (chosen) =>
              Effect.gen(function* () {
                yield* bringHevy({ text, chosen })
                const exercises = yield* brought
                yield* logbook.takeBack(exercises.length)
                return exercises
              })
            )
            return [add, aside, names, written]
          })
      )
      const asked = [1, 1, ['Pull Up'], [[], ['hevy_pull_up'], ['pull_ups']]]
      const tied = [1, 1, [], [['pull_ups'], ['pull_ups'], ['pull_ups']]]
      expect(seen).toStrictEqual([tied, asked, asked, asked])
      yield* logbook.remove(MINE.time)
    })
  )

  test.effect(
    'looked at, nothing is written; the names asked are those of the sessions to add',
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW)
        const logbook = yield* Logbook
        const before = yield* isWritten
        const old = [
          row('2 Nov 2026', 'Mon tirage maison'),
          row('4 Nov 2026', 'Goblet Squat', '16'),
        ]
        const first = yield* previewHevy(file(...old))
        expect(yield* isWritten).toBe(before)
        expect(yield* brought).toStrictEqual([])
        expect([first.read, first.add, Arr.map(first.unsure, ({ name }) => name)]).toStrictEqual([
          2,
          2,
          ['Mon tirage maison', 'Goblet Squat'],
        ])
        yield* bringHevy({
          text: file(...old),
          chosen: { 'Mon tirage maison': null, 'Goblet Squat': null },
        })
        // The same one: nothing to add, nothing to ask, the two days as the logbook has them
        const again = yield* previewHevy(file(...old))
        expect([again.add, again.aside, again.unsure, again.noted]).toStrictEqual([
          0,
          2,
          [],
          [
            { day: '2026-11-04', title: 'Haut', exercises: 1 },
            { day: '2026-11-02', title: 'Haut', exercises: 1 },
          ],
        ])
        // A newer one: its new day's alone
        const newer = yield* previewHevy(file(...old, row('9 Nov 2026', 'Goblet Squat', '18')))
        expect([newer.add, Arr.map(newer.unsure, ({ name }) => name)]).toStrictEqual([
          1,
          ['Goblet Squat'],
        ])
        yield* logbook.takeBack(2)
      })
  )

  test.effect('an exercise chosen that is no more: nothing written, its name to choose again', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      const text = file(
        row('2 Nov 2026', 'Mon tirage maison'),
        row('4 Nov 2026', 'Goblet Squat', '16'),
        row('6 Nov 2026', 'Mon gainage')
      )
      const others = { 'Goblet Squat': 'dumbbell_goblet_squat', 'Mon gainage': null }
      const gone = { ...others, 'Mon tirage maison': 'tirage_disparu' }
      expect(yield* bringHevy({ text, chosen: gone })).toStrictEqual({
        _tag: 'Asks',
        chosen: others,
        lost: ['Mon tirage maison'],
        preview: yield* previewHevy(text),
      })
      expect(yield* brought).toStrictEqual([])
      // Chosen again, the others as they were
      const chosen = { ...others, 'Mon tirage maison': 'pull_ups' }
      expect(yield* bringHevy({ text, chosen })).toStrictEqual({
        _tag: 'Added',
        added: 3,
        noted: 0,
      })
      expect(yield* brought).toStrictEqual([
        'pull_ups',
        'dumbbell_goblet_squat',
        'hevy_mon_gainage',
      ])
      yield* logbook.takeBack(3)
      // Its one day noted since: nothing is written of it, and nothing asked
      yield* logbook.save(MINE)
      expect(yield* bringHevy({ text, chosen: gone })).toStrictEqual({
        _tag: 'Added',
        added: 2,
        noted: 1,
      })
      yield* logbook.takeBack(2)
      yield* logbook.remove(MINE.time)
    })
  )

  test.effect('the programme changed: each name keeps what was said that its list still has', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      const strength = yield* Strength
      const text = file(
        row('2 Nov 2026', 'Mon tirage au portique'),
        row('4 Nov 2026', 'Mon développé couché à la barre', '60'),
        row('6 Nov 2026', 'Mon gainage')
      )
      // The names whose own list has this exercise
      const offering = ({ unsure }: HevyPreview, exercise: string) =>
        Arr.flatMap(unsure, ({ name, among }) =>
          Arr.some(among, ({ id }) => id === exercise) ? [name] : []
        )
      yield* strength.setProgram(WITH_ONE_MORE)
      const first = yield* previewHevy(text)
      expect(offering(first, 'tirage_portique')).toStrictEqual(['Mon tirage au portique'])
      expect(offering(first, 'barbell_bench_press')).toStrictEqual([
        'Mon développé couché à la barre',
      ])
      // Claude takes the first one out, and puts the second one's movement in
      yield* strength.setProgram(WITH_BENCH_PRESS)
      const again = yield* bringHevy({
        text,
        chosen: {
          'Mon tirage au portique': 'tirage_portique',
          'Mon développé couché à la barre': 'barbell_bench_press',
          'Mon gainage': null,
        },
      })
      const preview = yield* previewHevy(text)
      const kept = { 'Mon développé couché à la barre': 'developpe_couche', 'Mon gainage': null }
      expect(again).toStrictEqual({
        _tag: 'Asks',
        chosen: kept,
        lost: ['Mon tirage au portique'],
        preview,
      })
      expect(offering(preview, 'developpe_couche')).toStrictEqual([
        'Mon développé couché à la barre',
      ])
      expect(yield* brought).toStrictEqual([])
      yield* bringHevy({ text, chosen: { ...kept, 'Mon tirage au portique': 'pull_ups' } })
      expect(yield* brought).toStrictEqual(['pull_ups', 'developpe_couche', 'hevy_mon_gainage'])
      yield* logbook.takeBack(3)
      yield* strength.setProgram(DEFAULT_PROGRAM)
    })
  )

  test.effect('a name nobody was asked of, to ask since: nothing written', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      const strength = yield* Strength
      const text = file(
        row('2 Nov 2026', 'Mon tirage maison'),
        row('4 Nov 2026', 'Tirage au portique')
      )
      const asked = (answer: Brought) =>
        answer._tag === 'Added'
          ? answer
          : [answer.lost, Arr.map(answer.preview.unsure, ({ name }) => name)]
      // The first one's day is noted, the second one is the programme's
      yield* logbook.save(MINE)
      yield* strength.setProgram(WITH_ONE_MORE)
      expect((yield* previewHevy(text)).unsure).toStrictEqual([])
      // The day freed while the import waits for the logbook, then the exercise taken out
      const [, freed] = yield* Effect.all(
        [logbook.remove(MINE.time), bringHevy({ text, chosen: {} })],
        { concurrency: 'unbounded' }
      )
      expect(asked(freed)).toStrictEqual([[], ['Mon tirage maison']])
      yield* strength.setProgram(DEFAULT_PROGRAM)
      expect(asked(yield* bringHevy({ text, chosen: {} }))).toStrictEqual([
        [],
        ['Mon tirage maison', 'Tirage au portique'],
      ])
      expect(yield* brought).toStrictEqual([])
    })
  )

  test.effect('an exercise of the library chosen, in the programme since: the programme’s', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const logbook = yield* Logbook
      const strength = yield* Strength
      const text = file(row('2 Nov 2026', 'Mon développé', '60'))
      const chosen = { 'Mon développé': 'barbell_bench_press' }
      yield* strength.setProgram(WITH_BENCH_PRESS)
      expect(yield* bringHevy({ text, chosen })).toStrictEqual({
        _tag: 'Added',
        added: 1,
        noted: 0,
      })
      expect(yield* brought).toStrictEqual(['developpe_couche'])
      yield* logbook.takeBack(1)
      yield* strength.setProgram(DEFAULT_PROGRAM)
    })
  )

  test.effect('on a day outside every phase, the deadlift is the programme’s', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse('2027-06-28T10:00:00.000Z'))
      yield* bringHevy({
        text: file(row('21 Jun 2027', 'Romanian Deadlift (Barbell)', '60')),
        chosen: {},
      })
      expect(yield* brought).toStrictEqual(['romanian_deadlift'])
      yield* Logbook.use((logbook) => logbook.takeBack(1))
    })
  )
})
