import { expect, layer } from '@effect/vitest'
import { Array as Arr, Effect, Exit, FileSystem, Layer, Path, String as Str } from 'effect'
import { TestClock } from 'effect/testing'

import { dataDir, put, testLayer } from '../../test/fixtures.ts'
import { instantOf } from '../caffeine/intake.ts'
import { Database } from '../db.ts'

import { Memory } from './memory.ts'

// The memory's store over a temporary data/: what is kept, changed and forgotten, and a refusal
// or a file that does not read leaves the file as it was

// Thursday 2026-12-24 at 10:00 in Paris
const AT = Date.parse('2026-12-24T09:00:00.000Z')

const fileText = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(yield* dataDir, 'memory.json')
  return (yield* fs.exists(file)) ? yield* fs.readFileString(file) : null
}).pipe(Effect.orDie)

const memoryOver = testLayer(Memory.layer.pipe(Layer.provideMerge(Database.layer)))

layer(memoryOver)('Memory', (test) => {
  test.effect('keeps, changes and forgets, dated as of the clock', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(AT)
      const memory = yield* Memory
      expect(yield* memory.list).toStrictEqual([])
      const kept = yield* memory.remember('Dentiste mardi 14h\nCode du portail 4512')
      expect(Arr.map(kept, (thing) => thing.due)).toStrictEqual([
        { day: '2026-12-29', clock: '14:00' },
        null,
      ])
      expect(yield* memory.list).toStrictEqual(kept)
      const [dentist] = kept
      const done = yield* memory.change(dentist.id, { done: true, due: null })
      expect(done).toStrictEqual({ ...dentist, due: null, done: instantOf(AT) })
      expect(yield* memory.forget([dentist.id])).toStrictEqual([done])
      expect(yield* memory.list).toStrictEqual(Arr.drop(kept, 1))
      yield* memory.forget(Arr.map(kept, (thing) => thing.id))
    })
  )

  test.effect('saves nothing at all when a line is refused', () =>
    Effect.gen(function* () {
      const memory = yield* Memory
      const [kept] = yield* memory.remember('Acheter des piles')
      const before = yield* fileText
      for (const text of [
        Arr.join(
          Arr.makeBy(51, (i) => `chose ${i}`),
          '\n'
        ),
        `une\n${Str.repeat('a', 2001)}`,
        '\n \n',
      ]) {
        const exit = yield* Effect.exit(memory.remember(text))
        expect(Exit.isFailure(exit) && Str.includes(String(exit.cause), 'ChangeRefused')).toBe(true)
      }
      expect(yield* fileText).toBe(before)
      yield* memory.forget([kept.id])
    })
  )

  test.effect('refuses a file that does not read, and never writes over it', () =>
    Effect.gen(function* () {
      const memory = yield* Memory
      yield* put('memory.json', '[{"id": "broken"')
      for (const effect of [memory.list, memory.remember('Acheter des piles')]) {
        const exit = yield* Effect.exit(effect)
        expect(Exit.isFailure(exit) && Str.includes(String(exit.cause), 'Unreadable')).toBe(true)
      }
      expect(yield* fileText).toBe('[{"id": "broken"')
      yield* put('memory.json', '[]')
    })
  )
})
