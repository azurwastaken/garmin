import { Clock, Context, Effect, Layer } from 'effect'
import type { Array as Arr } from 'effect'

import type { Instant } from '../caffeine/intake.ts'
import { jsonFiles } from '../json-files.ts'
import type { ChangeRefused, Unreadable } from '../json-files.ts'

import { changed, forgotten, remembered, ThingsJson } from './thing.ts'
import type { Thing, ThingEdit, Things } from './thing.ts'

// The memory's store (data/memory.json, the source of truth, never in SQLite): each change a pure
// function of thing.ts under the file's lock, as of the clock. A file that does not read is
// refused and never written over: what was kept there is worth more than the change asked.

const FILE = 'memory.json'

type Refusal = ChangeRefused | Unreadable

export class Memory extends Context.Service<
  Memory,
  {
    readonly list: Effect.Effect<Things, Unreadable>
    readonly remember: (text: string) => Effect.Effect<Arr.NonEmptyReadonlyArray<Thing>, Refusal>
    readonly change: (id: Instant, edit: ThingEdit) => Effect.Effect<Thing, Refusal>
    readonly forget: (ids: Arr.NonEmptyReadonlyArray<Instant>) => Effect.Effect<Things, Refusal>
  }
>()('health/Memory') {
  static readonly layer = Layer.effect(
    Memory,
    Effect.gen(function* () {
      const files = yield* jsonFiles(ThingsJson)
      return {
        list: Effect.map(files.read(FILE), (things) => things ?? []),
        remember: (text) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            files.update(FILE, (current) => remembered(current, text, at))
          ),
        change: (id, edit) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            files.update(FILE, (current) => changed(current, id, edit, at))
          ),
        forget: (ids) => files.update(FILE, (current) => forgotten(current, ids)),
      }
    })
  )
}
