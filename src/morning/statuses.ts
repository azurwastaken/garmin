import { join } from 'node:path'

import { Config, Context, Effect, FileSystem, Layer, Option, Schema, Semaphore } from 'effect'

import { writeAtomic } from '../files.ts'

import {
  decodeStatus,
  type StatusKind,
  type StatusPeriod,
  StatusJson,
  statusPath,
} from './status.ts'

// The status periods' store (the MCP's set_status, status and delete_status, the morning's read):
// one file per period in data/status/, written beside itself then renamed, read on each request,
// never copied into SQLite. Set twice with the same first day and kind, a period is one file,
// rewritten; deleted by that key.

export class StatusNotFound extends Schema.TaggedError<StatusNotFound>()('StatusNotFound', {
  message: Schema.String,
}) {}

export class Statuses extends Context.Service<
  Statuses,
  {
    // Every period on file, the latest first day first; a file that does not read is left out
    readonly list: Effect.Effect<ReadonlyArray<StatusPeriod>>
    // The period as written
    readonly set: (status: StatusPeriod) => Effect.Effect<StatusPeriod, Schema.SchemaError>
    // The period removed, as its file had it
    readonly remove: (key: {
      readonly from: string
      readonly kind: StatusKind
    }) => Effect.Effect<StatusPeriod, StatusNotFound>
  }
>()('garmin/Statuses') {
  static readonly layer = Layer.effect(
    Statuses,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dataDir = yield* Config.String('DATA_DIR')
      const lock = yield* Semaphore.make(1)
      const directory = join(dataDir, 'status')
      const fileOf = (key: Pick<StatusPeriod, 'from' | 'kind'>) => join(dataDir, statusPath(key))

      const list = Effect.gen(function* () {
        const names = yield* fs
          .readDirectory(directory)
          .pipe(
            Effect.catch((error) =>
              error.reason._tag === 'NotFound'
                ? Effect.succeed([])
                : Effect.as(Effect.logWarning('status: data/status unreadable', error), [])
            )
          )
        const read = yield* Effect.forEach(
          names.filter((name) => name.endsWith('.json')),
          (name) =>
            fs.readFileString(join(directory, name)).pipe(
              Effect.map(decodeStatus),
              Effect.orElseSucceed(() => Option.none<StatusPeriod>()),
              Effect.tap((status) =>
                Option.isNone(status)
                  ? Effect.logWarning(`status: data/status/${name} is not a status period`)
                  : Effect.void
              )
            )
        )
        return read
          .flatMap((status) => Option.toArray(status))
          .toSorted((a, b) => b.from.localeCompare(a.from) || a.kind.localeCompare(b.kind))
      })

      const set = Effect.fn('Statuses.set')(function* (input: StatusPeriod) {
        const status = yield* Schema.decodeUnknownEffect(StatusJson)(input)
        yield* lock.withPermits(1)(
          writeAtomic(fs, fileOf(status), JSON.stringify(status)).pipe(Effect.orDie)
        )
        return status
      })

      const remove = Effect.fn('Statuses.remove')(function* (key: {
        readonly from: string
        readonly kind: StatusKind
      }) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const text = yield* fs.readFileString(fileOf(key)).pipe(Effect.option)
            const saved = Option.flatMap(text, decodeStatus)
            if (Option.isNone(saved)) {
              return yield* new StatusNotFound({
                message: `No ${key.kind} status from ${key.from}.`,
              })
            }
            yield* fs.remove(fileOf(key)).pipe(Effect.orDie)
            return saved.value
          })
        )
      })

      return Statuses.of({ list, set, remove })
    })
  )
}
