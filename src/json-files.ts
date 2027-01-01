import { Config, Effect, FileSystem, Path, Result, Schema, Semaphore } from 'effect'
import type { ConfigError } from 'effect/Config'

import { writeAtomic } from './files.ts'

// The JSON files of data/ that hold a part whole (the food diary's days, the blood tests, the
// memory, the goals): read, changed under a lock, replaced whole. A file that is there and does
// not read is never written over: a year of memory is worth more than the change asked for.

// The file is there and does not read: refused, and left as it is
export class Unreadable extends Schema.TaggedError<Unreadable>()('Unreadable', {
  message: Schema.String,
}) {}

// What was asked cannot be done, and why, in French for the page
export class ChangeRefused extends Schema.TaggedError<ChangeRefused>()('ChangeRefused', {
  message: Schema.String,
}) {}

// A change's outcome: the file's next content, and what the caller is told
export interface Changed<A, B> {
  readonly next: A
  readonly answer: B
}

export interface JsonFiles<A> {
  // Null: no file yet
  readonly read: (file: string) => Effect.Effect<A | null, Unreadable>
  // `change` sees the file as it is, under the lock: two writers never lose each other's change.
  // A disk that refuses the write is a defect, as in Meals
  readonly update: <B>(
    file: string,
    change: (current: A | null) => Result.Result<Changed<A, B>, string>
  ) => Effect.Effect<B, ChangeRefused | Unreadable>
}

const filesIn = <A, I>(
  schema: Schema.Codec<A, I>,
  directory: (path: Path.Path) => Config.Config<string>,
  modes: Parameters<typeof writeAtomic>[3]
): Effect.Effect<JsonFiles<A>, ConfigError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dataDir = yield* directory(path)
    const lock = yield* Semaphore.make(1)
    const codec = Schema.fromJsonString(schema)
    const decode = Schema.decodeUnknownEffect(codec)
    const encode = Schema.encodeEffect(codec)

    const unreadable = (file: string) =>
      new Unreadable({
        message: `Le fichier ${file} ne se lit pas : rien n’y est écrit tant qu’il n’est pas réparé.`,
      })

    const read = (file: string) =>
      fs.readFileString(path.join(dataDir, file)).pipe(
        Effect.flatMap(decode),
        Effect.catch((error) =>
          error._tag === 'PlatformError' && error.reason._tag === 'NotFound'
            ? Effect.succeed(null)
            : Effect.fail(unreadable(file))
        )
      )

    const update = <B>(
      file: string,
      change: (current: A | null) => Result.Result<Changed<A, B>, string>
    ) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const changed = change(yield* read(file))
          if (Result.isFailure(changed)) {
            return yield* new ChangeRefused({ message: changed.failure })
          }
          yield* encode(changed.success.next).pipe(
            Effect.flatMap((json) => writeAtomic(fs, path.join(dataDir, file), `${json}\n`, modes)),
            Effect.orDie
          )
          return changed.success.answer
        })
      )

    return { read, update }
  })

// The files of one part, under DATA_DIR (`file` is relative to it), one lock for all of them
export const jsonFiles = <A, I>(schema: Schema.Codec<A, I>) =>
  filesIn(schema, () => Config.String('DATA_DIR'), {})

// The same beside the password, for its owner's eyes alone: what lets one speak in their name
export const secretFiles = <A, I>(schema: Schema.Codec<A, I>) =>
  filesIn(
    schema,
    (path) =>
      Config.String('PASSWORD_PATH').pipe(
        Config.withDefault(path.join('.tokens', 'password')),
        Config.map(path.dirname)
      ),
    { mode: 0o600, dirMode: 0o700 }
  )
