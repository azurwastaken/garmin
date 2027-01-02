import {
  Array as Arr,
  Clock,
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record as Rec,
  Result,
  Schema,
  Semaphore,
} from 'effect'
import type { SqlError } from 'effect/sql'

import { instantOf } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { Database } from '../db.ts'
import { writeAtomic } from '../files.ts'
import { Ingest } from '../ingest.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'

import {
  HEVY_PATH,
  HevyFileJson,
  logPath,
  MACHINES_PATH,
  MachinesJson,
  SessionLogJson,
} from './log.ts'
import type { Machine, Machines, SessionLog } from './log.ts'

// The logbook's writer (the session player of the Renfo page): a session done is written to its
// own file in data/strength/log/, then ingested; one logged by mistake is deleted by its time, file
// and rows. Its file is never written over another's: two sessions started in the same millisecond
// take the next free one, and one sent again (its answer lost on the way) its own. And the machines'
// settings, one file for all of them.

// A session the logbook cannot take (its message says why, for the page)
export class LogRefused extends Schema.TaggedError<LogRefused>()('LogRefused', {
  message: Schema.String,
}) {}

export class LogNotFound extends Schema.TaggedError<LogNotFound>()('LogNotFound', {
  message: Schema.String,
}) {}

// A session started this long ahead of the server's clock is refused (a phone's clock drifts)
const AHEAD_MS = 5 * 60 * 1000

const LogFile = Schema.fromJsonString(SessionLogJson)
const decodeFile = Schema.decodeUnknownOption(LogFile)
const encodeFile = Schema.encodeEffect(LogFile)
const MachinesFile = Schema.fromJsonString(MachinesJson, { space: 2 })
const decodeMachines = Schema.decodeUnknownEffect(MachinesFile)
const encodeMachines = Schema.encodeEffect(MachinesFile)

export class Logbook extends Context.Service<
  Logbook,
  {
    // The session as written
    readonly save: (input: SessionLog) => Effect.Effect<SessionLog, LogRefused>
    // The session removed: its own file, else the import's without it
    readonly remove: (time: Instant) => Effect.Effect<SessionLog, LogNotFound>
    // Sessions brought from elsewhere, all or none: the plan sees the days noted under the lock a
    // session saved waits for
    readonly bring: <A>(
      plan: (noted: ReadonlySet<string>) => {
        readonly add: ReadonlyArray<SessionLog>
        readonly answer: A
      }
    ) => Effect.Effect<A, ChangeRefused | Unreadable | SqlError.SqlError>
    // Every session brought leaves, those noted here stay; refused when the table has another number
    // than the one asked. How many left
    readonly takeBack: (
      asked: number
    ) => Effect.Effect<number, ChangeRefused | Unreadable | SqlError.SqlError>
    // Every machine's settings; none without the file, an unreadable file logged and read as none
    readonly machines: Effect.Effect<Machines>
    // One exercise's settings replaced (null: forgotten); every machine's after
    readonly setMachine: (
      exercise: string,
      machine: Machine | null
    ) => Effect.Effect<Machines, LogRefused>
  }
>()('health/Logbook') {
  static readonly layer = Layer.effect(
    Logbook,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const ingest = yield* Ingest
      const dataDir = yield* Config.String('DATA_DIR')
      const lock = yield* Semaphore.make(1)
      const { sql } = yield* Database
      const brought = yield* jsonFiles(HevyFileJson)
      const machinesFile = path.join(dataDir, MACHINES_PATH)

      const fileOf = (time: Instant) => path.join(dataDir, logPath(time))

      // Whether the file there stays: another session's, one with more sets than this copy of it
      // (another tab, left at an earlier set), or one that cannot be read
      const taken = (time: Instant, input: SessionLog) =>
        Effect.gen(function* () {
          if (!(yield* fs.exists(fileOf(time)))) {
            return false
          }
          const there = decodeFile(yield* fs.readFileString(fileOf(time)))
          return !Option.exists(
            there,
            (log) =>
              log.source === input.source &&
              log.session === input.session &&
              log.variant === input.variant &&
              (input.source === 'free' || log.sets.length <= input.sets.length)
          )
        })

      // The first instant from its start whose file is free, or its own
      const freeTime = (input: SessionLog) =>
        Effect.gen(function* () {
          let ms = Date.parse(input.time)
          while (yield* taken(instantOf(ms), input)) {
            ms += 1
          }
          return instantOf(ms)
        }).pipe(Effect.orDie)

      // On disk, it is done: the ingest every 5 minutes files it if this one fails
      const reingest = ingest.run().pipe(
        Effect.asVoid,
        Effect.catchTag('SqlError', (error) =>
          Effect.logWarning('strength log: file written, its ingest deferred', error)
        )
      )

      const save = Effect.fn('Logbook.save')(function* (input: SessionLog) {
        const now = yield* Clock.currentTimeMillis
        const started = Date.parse(input.time)
        if (started > now + AHEAD_MS || Date.parse(input.finished) > now + AHEAD_MS) {
          return yield* new LogRefused({
            message: 'Cette séance est dans le futur, vérifie l’heure.',
          })
        }
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const time = yield* freeTime(input)
            const saved: SessionLog = {
              ...input,
              time,
              finished: input.finished < time ? time : input.finished,
            }
            yield* encodeFile(saved).pipe(
              Effect.flatMap((text) => writeAtomic(fs, fileOf(time), text)),
              Effect.orDie
            )
            yield* reingest
            return saved
          })
        )
      })

      const remove = Effect.fn('Logbook.remove')(function* (time: Instant) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const text = yield* fs.readFileString(fileOf(time)).pipe(Effect.option)
            const saved = Option.flatMap(text, decodeFile)
            const gone = Option.isSome(saved)
              ? yield* Effect.as(Effect.orDie(fs.remove(fileOf(time))), saved.value)
              : yield* withoutBrought(time)
            yield* reingest
            return gone
          })
        )
      })

      // The import's file without one of its sessions
      const withoutBrought = (time: Instant) =>
        brought
          .update(HEVY_PATH, (current) => {
            const [[gone], kept] = Arr.partition(current?.sessions ?? [], (log) =>
              log.time === time ? Result.succeed(log) : Result.fail(log)
            )
            return gone === undefined
              ? Result.fail('Cette séance n’est plus dans le carnet.')
              : Result.succeed({ next: { sessions: kept }, answer: gone })
          })
          .pipe(Effect.mapError(({ message }) => new LogNotFound({ message })))

      const notedDays = Effect.map(
        sql<{ day: string }>`SELECT DISTINCT day FROM strength_log`,
        (rows) => new Set(Arr.map(rows, ({ day }) => day))
      )

      const bring = Effect.fn('Logbook.bring')(function* <A>(
        plan: (noted: ReadonlySet<string>) => {
          readonly add: ReadonlyArray<SessionLog>
          readonly answer: A
        }
      ) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            yield* ingest.run()
            const { add, answer } = plan(yield* notedDays)
            if (add.length > 0) {
              yield* brought.update(HEVY_PATH, (current) =>
                Result.succeed({
                  next: { sessions: [...(current?.sessions ?? []), ...add] },
                  answer: null,
                })
              )
              yield* reingest
            }
            return answer
          })
        )
      })

      const importedCount = Effect.map(
        sql<{ sessions: number }>`SELECT count(DISTINCT session_time) AS sessions FROM strength_log
          WHERE source = 'hevy'`,
        ([row]) => row?.sessions ?? 0
      )

      // Under the same lock, the number the page said is the number there is
      const takeBack = Effect.fn('Logbook.takeBack')(function* (asked: number) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            yield* ingest.run()
            if ((yield* importedCount) !== asked) {
              return yield* new ChangeRefused({
                message: 'L’import a changé entre-temps. Vérifie le nombre de séances.',
              })
            }
            yield* brought.update(HEVY_PATH, () =>
              Result.succeed({ next: { sessions: [] }, answer: null })
            )
            yield* reingest
            return asked
          })
        )
      })

      const machines = fs.readFileString(machinesFile).pipe(
        Effect.flatMap(decodeMachines),
        Effect.catch((error) =>
          error._tag === 'PlatformError' && error.reason._tag === 'NotFound'
            ? Effect.succeed({})
            : Effect.as(Effect.logWarning(`${MACHINES_PATH} unreadable`, error), {})
        )
      )

      const setMachine = Effect.fn('Logbook.setMachine')(function* (
        exercise: string,
        machine: Machine | null
      ) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const others = Arr.filter(Rec.toEntries(yield* machines), ([id]) => id !== exercise)
            const kept =
              machine === null || (machine.note === null && machine.step_kg === null)
                ? others
                : [...others, [exercise, machine] as const]
            const next = yield* Schema.decodeEffect(MachinesJson)(Rec.fromEntries(kept)).pipe(
              Effect.mapError((error) => new LogRefused({ message: error.message }))
            )
            yield* encodeMachines(next).pipe(
              Effect.flatMap((text) => writeAtomic(fs, machinesFile, `${text}\n`)),
              Effect.orDie
            )
            return next
          })
        )
      })

      return Logbook.of({ save, remove, bring, takeBack, machines, setMachine })
    })
  )
}
