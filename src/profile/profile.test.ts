import { expect, layer } from '@effect/vitest'
import { Effect, Exit, FileSystem, Layer, Path, String as Str } from 'effect'
import { TestClock } from 'effect/testing'

import { dataDir, put, testLayer } from '../../test/fixtures.ts'
import { Database } from '../db.ts'
import { Settings } from '../settings.ts'

import { Profile } from './profile.ts'

// The profile's store over a temporary data/: what is kept and what waits, told only while the part is on,
// and a file that does not read left as it was

const AT = Date.parse('2026-12-24T09:00:00.000Z')

const fileText = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(yield* dataDir, 'profile.json')
  return (yield* fs.exists(file)) ? yield* fs.readFileString(file) : null
}).pipe(Effect.orDie)

const memoryOn = (on: boolean) =>
  Settings.use((settings) => settings.set({ theme: 'refuge', features: on ? ['memory'] : [] }))

layer(
  testLayer(
    Profile.layer.pipe(Layer.provideMerge(Settings.layer), Layer.provideMerge(Database.layer))
  )
)('Profile', (test) => {
  test.effect(
    'keeps the owner’s, has Claude’s wait, and tells what is kept while the part is on',
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(AT)
        const profile = yield* Profile
        yield* memoryOn(true)
        expect(yield* profile.all).toStrictEqual([])
        expect(yield* fileText).toBeNull()
        const mine = yield* profile.add({ category: 'health', text: 'Je dors tôt.' })
        const theirs = yield* profile.propose({ category: 'equipment', text: 'J’ai un tapis.' })
        expect(yield* profile.all).toStrictEqual([mine, theirs])
        expect(yield* profile.kept).toStrictEqual([mine])
        expect(yield* profile.told('answers')).toStrictEqual([mine])
        expect(yield* profile.told('plans')).toStrictEqual([])
        const kept = yield* profile.accept(theirs.id)
        expect(yield* profile.told('plans')).toStrictEqual([kept])
        yield* memoryOn(false)
        expect(yield* profile.told('answers')).toStrictEqual([])
        yield* memoryOn(true)
        yield* profile.erase(mine.id)
        yield* profile.erase(kept.id)
      })
  )

  test.effect('refuses a file that does not read, never writes over it, and tells nothing', () =>
    Effect.gen(function* () {
      const profile = yield* Profile
      yield* memoryOn(true)
      yield* put('profile.json', '[{"id": "broken"')
      for (const effect of [
        Effect.asVoid(profile.all),
        Effect.asVoid(profile.kept),
        Effect.asVoid(profile.add({ category: 'goals', text: 'Lire' })),
      ]) {
        const exit = yield* Effect.exit(effect)
        expect(Exit.isFailure(exit) && Str.includes(String(exit.cause), 'Unreadable')).toBe(true)
      }
      expect(yield* profile.told('answers')).toStrictEqual([])
      expect(yield* fileText).toBe('[{"id": "broken"')
    })
  )
})
