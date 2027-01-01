import { Context, Effect, Layer, Result, Schema } from 'effect'

import { parisToday } from '../days.ts'
import { jsonFiles } from '../json-files.ts'
import type { ChangeRefused, Unreadable } from '../json-files.ts'

import { EntryJson, measurementsView, withMeasures, withoutMeasures } from './measure.ts'
import type { Change, Entry, Erased, MeasurementsView } from './measure.ts'

// The body's measurements noted by hand (/nutrition/mensurations, the MCP's measurements and
// log_measurement): one file, data/measurements.json, read at each call

const FILE = 'measurements.json'

export class Measurements extends Context.Service<
  Measurements,
  {
    readonly view: Effect.Effect<MeasurementsView, Unreadable>
    // A day's sheet as changed, today's by default; null: nothing is left of it
    readonly log: (asked: {
      readonly day?: string | undefined
      readonly change: Change
    }) => Effect.Effect<Entry | null, ChangeRefused | Unreadable>
    // was: the sheet that was shown, compared under the file's lock
    readonly erase: (was: Entry) => Effect.Effect<Erased, ChangeRefused | Unreadable>
  }
>()('health/Measurements') {
  static readonly layer = Layer.effect(
    Measurements,
    Effect.gen(function* () {
      const files = yield* jsonFiles(Schema.Array(EntryJson))

      const view = Effect.gen(function* () {
        return measurementsView(yield* files.read(FILE), yield* parisToday)
      })

      const log = Effect.fn('Measurements.log')(function* ({
        day,
        change,
      }: {
        readonly day?: string | undefined
        readonly change: Change
      }) {
        const today = yield* parisToday
        return yield* files.update(FILE, (current) =>
          withMeasures(current, { day: day ?? today, change, today })
        )
      })

      const erase = Effect.fn('Measurements.erase')(function* (was: Entry) {
        return yield* files.update(FILE, (current) => Result.succeed(withoutMeasures(current, was)))
      })

      return Measurements.of({ view, log, erase })
    })
  )
}
