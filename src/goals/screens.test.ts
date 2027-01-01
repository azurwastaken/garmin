import { expect, layer } from '@effect/vitest'
import { Array as Arr, ConfigProvider, Effect, FileSystem, Layer, Path } from 'effect'
import { TestClock } from 'effect/testing'

import { answered, fakeClaude } from '../../test/claude.ts'
import { dataDir, put, testLayer } from '../../test/fixtures.ts'
import { Assistant } from '../assistant/assistant.ts'
import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { Database } from '../db.ts'
import { ChangeRefused, Unreadable } from '../json-files.ts'
import { Statuses } from '../morning/statuses.ts'
import { Settings } from '../settings.ts'

import { CLOSED } from './goal.ts'
import { Goals } from './goals.ts'
import { MAX_SHOWN, OF_THE_BODY } from './screen.ts'
import type { Block, Blocks } from './screen.ts'
import { Screens } from './screens.ts'
import { PIANO, pianoGoal } from './testing.ts'

// The goals' screens over a temporary data/, with a fake `claude`

// 11:00 in Paris
const NOW = Date.parse('2026-12-01T10:00:00.000Z')
const note: Block = {
  id: instantOf(NOW),
  kind: 'note',
  title: 'À retenir',
  text: 'La main gauche.',
}
const LINE = instantOf(NOW + 1)
const list: Block = {
  id: instantOf(NOW + 2),
  kind: 'list',
  title: 'Avant de jouer',
  lines: [{ id: LINE, text: 'Accorder' }],
}
const question: Block = {
  id: instantOf(NOW + 3),
  kind: 'question',
  title: 'Qu’est-ce qui coince ?',
  cadence: 'daily',
}
const BLOCKS: Blocks = [list, question, note]

const claude = fakeClaude(() => ({
  stdout: answered({ blocks: [{ kind: 'note', title: 'Penser à' }] }),
}))
const signedIn = Assistant.layer.pipe(
  Layer.provide(claude.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/usr/bin' })
    )
  )
)
const service = testLayer(
  Screens.layer.pipe(
    Layer.provideMerge(Goals.layer),
    Layer.provideMerge(Statuses.layer),
    Layer.provideMerge(Settings.layer),
    Layer.provideMerge(signedIn),
    Layer.provideMerge(Database.layer)
  )
)

const onFile = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(yield* dataDir, 'screens.json')
  return (yield* fs.exists(file)) ? yield* fs.readFileString(file) : null
})
// What the page reads, the goals and their screens of one read
const read = Effect.gen(function* () {
  return yield* (yield* Screens).views(yield* (yield* Goals).seen)
})

layer(service)('Screens', (test) => {
  // Closed on the phone while the screen was arranged here
  test.effect('refuses the screen of a goal closed first, and writes nothing', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const arranging = (yield* Screens).arrange(PIANO, { was: null, to: [note] })
      yield* put('goals.json', [pianoGoal({ state: { kind: 'reached', on: '2026-11-30' } })])
      expect(yield* Effect.flip(arranging)).toStrictEqual(new ChangeRefused({ message: CLOSED }))
      expect(yield* onFile).toBeNull()
      // Open again, the same is written
      yield* put('goals.json', [pianoGoal()])
      expect(yield* arranging).toBeNull()
      expect(yield* onFile).toContain('La main gauche.')
    })
  )

  test.effect('a goal of the body keeps the screen it had, and gets none', () =>
    Effect.gen(function* () {
      const screens = yield* Screens
      const another = { ...pianoGoal({ needs_body: true }), id: instantOf(NOW + 9) }
      yield* put('goals.json', [pianoGoal({ needs_body: true }), another])
      expect(yield* read).toMatchObject({ screens: [{ goal: PIANO, blocks: [note] }] })
      expect(
        yield* Effect.flip(screens.arrange(another.id, { was: null, to: [note] }))
      ).toStrictEqual(new ChangeRefused({ message: OF_THE_BODY }))
      expect(yield* onFile).not.toContain(another.id)
    })
  )

  test.effect('has what was ticked and answered in it, the latest answers first', () =>
    Effect.gen(function* () {
      const screens = yield* Screens
      yield* put('goals.json', [pianoGoal()])
      yield* screens.arrange(PIANO, { was: [note], to: BLOCKS })
      yield* screens.tick(PIANO, { line: LINE, done: true })
      for (const index of Arr.range(0, MAX_SHOWN)) {
        yield* TestClock.setTime(NOW + index * 86_400_000)
        const day = addDays('2026-12-01', index)
        yield* screens.answer(PIANO, { question: question.id, day, text: `n${index}`, was: null })
      }
      const answers = Arr.makeBy(MAX_SHOWN, (index) => ({ text: `n${MAX_SHOWN - index}` }))
      expect(yield* read).toMatchObject({
        kind: 'read',
        screens: [{ goal: PIANO, shown: true, blocks: BLOCKS, done: [LINE], answers }],
      })
    })
  )

  test.effect('asks Claude for one, and writes nothing of it', () =>
    Effect.gen(function* () {
      const before = yield* onFile
      expect(yield* (yield* Screens).propose(PIANO)).toStrictEqual([
        { kind: 'note', title: 'Penser à' },
      ])
      expect(claude.runs.length).toBe(1)
      expect(yield* onFile).toBe(before)
    })
  )

  test.effect('does not read: says why, leaves the goals their cards, and nothing is written', () =>
    Effect.gen(function* () {
      yield* put('screens.json', '[{"goal":')
      const reason =
        'Le fichier screens.json ne se lit pas : rien n’y est écrit tant qu’il n’est pas réparé.'
      expect(yield* read).toStrictEqual({ kind: 'lost', reason })
      expect(
        yield* Effect.flip((yield* Screens).arrange(PIANO, { was: null, to: [note] }))
      ).toStrictEqual(new Unreadable({ message: reason }))
      expect(yield* onFile).toBe('[{"goal":')
    })
  )
})
