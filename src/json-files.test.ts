import { expect, layer } from '@effect/vitest'
import {
  Array as Arr,
  Config,
  Context,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Order,
  Path,
  Result,
  Schema,
} from 'effect'

import { testLayer } from '../test/fixtures.ts'

import { ChangeRefused, jsonFiles, secretFiles, Unreadable } from './json-files.ts'
import type { Changed, JsonFiles } from './json-files.ts'

const ListJson = Schema.Struct({ items: Schema.Array(Schema.NonEmptyString) })
type List = typeof ListJson.Type

// The files of one part, and where they are, as a service would hold them
class Lists extends Context.Service<
  Lists,
  {
    readonly files: JsonFiles<List>
    readonly secrets: JsonFiles<List>
    readonly dataDir: string
    readonly passwordPath: string
  }
>()('test/Lists') {
  static readonly layer = Layer.effect(
    Lists,
    Effect.all({
      files: jsonFiles(ListJson),
      secrets: secretFiles(ListJson),
      dataDir: Config.String('DATA_DIR'),
      passwordPath: Config.String('PASSWORD_PATH'),
    })
  )
}

const files = Lists.useSync((lists) => lists.files)

// An item added at the end, the count of items told
const adding =
  (item: string) =>
  (current: List | null): Result.Result<Changed<List, number>, string> => {
    const items = [...(current?.items ?? []), item]
    return Result.succeed({ next: { items }, answer: items.length })
  }

const onDisk = (file: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const { dataDir } = yield* Lists
    return path.join(dataDir, file)
  })

const write = (file: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const target = yield* onDisk(file)
    yield* fs.makeDirectory(path.dirname(target), { recursive: true })
    yield* fs.writeFileString(target, text)
  })

// A folder where the file should be: the disk refuses to read it
const FOLDER = 'a folder'

const put = (file: string, content: string) =>
  content === FOLDER
    ? Effect.flatMap(onDisk(file), (target) =>
        FileSystem.FileSystem.use((fs) => fs.makeDirectory(target, { recursive: true }))
      )
    : write(file, content)

// What is on the disk at `file`: its text, or that it is a folder
const found = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const target = yield* onDisk(file)
    const { type } = yield* fs.stat(target)
    return type === 'Directory' ? FOLDER : yield* fs.readFileString(target)
  })

layer(testLayer(Lists.layer))('jsonFiles', (test) => {
  test.effect('reads none before the first change, then what it wrote, in its folder', () =>
    Effect.gen(function* () {
      const list = yield* files
      expect(yield* list.read('food/2026/2026-12-24.json')).toBeNull()
      expect(yield* list.update('food/2026/2026-12-24.json', adding('skyr'))).toBe(1)
      expect(yield* list.update('food/2026/2026-12-24.json', adding('banane'))).toBe(2)
      expect(yield* list.read('food/2026/2026-12-24.json')).toStrictEqual({
        items: ['skyr', 'banane'],
      })
    })
  )

  test.effect('refuses a change with its sentence, and writes nothing', () =>
    Effect.gen(function* () {
      const list = yield* files
      const refused = yield* Effect.flip(
        list.update('refused.json', (): Result.Result<Changed<List, number>, string> =>
          Result.fail('Un jour à venir ne se note pas.')
        )
      )
      expect(refused).toStrictEqual(
        new ChangeRefused({ message: 'Un jour à venir ne se note pas.' })
      )
      expect(yield* list.read('refused.json')).toBeNull()
    })
  )

  test.effect('never writes over a file that does not read, and says so', () =>
    Effect.gen(function* () {
      const list = yield* files
      for (const [file, broken] of [
        ['cut.json', '{"items": ["sky'],
        ['other.json', '{"items": [1, 2]}'],
        ['empty.json', ''],
        ['folder.json', FOLDER],
      ] as const) {
        yield* put(file, broken)
        let asked = false
        const refused = yield* Effect.flip(
          list.update(file, (current) => {
            asked = true
            return adding('skyr')(current)
          })
        )
        const unreadable = new Unreadable({
          message: `Le fichier ${file} ne se lit pas : rien n’y est écrit tant qu’il n’est pas réparé.`,
        })
        expect(refused, file).toStrictEqual(unreadable)
        expect(asked, file).toBe(false)
        expect(yield* found(file), file).toBe(broken)
        expect(yield* Effect.flip(list.read(file)), file).toStrictEqual(unreadable)
      }
    })
  )

  test.effect('dies on a next its own schema refuses, and leaves the file as it was', () =>
    Effect.gen(function* () {
      const list = yield* files
      yield* list.update('checked.json', adding('skyr'))
      const exit = yield* Effect.exit(list.update('checked.json', adding('')))
      expect(Exit.hasDies(exit)).toBe(true)
      expect(yield* list.read('checked.json')).toStrictEqual({ items: ['skyr'] })
    })
  )

  test.effect('keeps a secret beside the password, for its owner alone', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const { passwordPath, secrets } = yield* Lists
      const folder = path.dirname(passwordPath)
      const modeOf = (file: string) => Effect.map(fs.stat(file), ({ mode }) => mode & 0o777)
      yield* secrets.update('secret.json', adding('skyr'))
      expect(yield* secrets.read('secret.json')).toStrictEqual({ items: ['skyr'] })
      expect(yield* modeOf(path.join(folder, 'secret.json'))).toBe(0o600)
      expect(yield* modeOf(folder)).toBe(0o700)
    })
  )

  test.effect('loses nothing to writers at once on one file', () =>
    Effect.gen(function* () {
      const list = yield* files
      const items = Arr.map(Arr.range(1, 40), (n) => `item ${n}`)
      yield* Effect.forEach(items, (item) => list.update('busy.json', adding(item)), {
        concurrency: 'unbounded',
      })
      const read = yield* list.read('busy.json')
      expect(Arr.sort(read?.items ?? [], Order.String)).toStrictEqual(Arr.sort(items, Order.String))
    })
  )
})
