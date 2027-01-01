import { Clock, Context, Effect, Layer } from 'effect'

import type { Instant } from '../caffeine/intake.ts'
import { jsonFiles } from '../json-files.ts'
import type { ChangeRefused, Unreadable } from '../json-files.ts'
import { Settings } from '../settings.ts'

import { toldTo } from './about.ts'
import type { Asker } from './about.ts'
import { accepted, added, erased, FactsJson, keptOf, proposed, saved } from './fact.ts'
import type { Fact, FactChange, Facts, FactWords, KeptFact, Proposal } from './fact.ts'

// The profile's store (data/profile.json, the source of truth, never in SQLite): each change a pure function
// of fact.ts under the file's lock, as of the clock. A file that does not read is refused and never written
// over.

const FILE = 'profile.json'

type Refusal = ChangeRefused | Unreadable

export class Profile extends Context.Service<
  Profile,
  {
    // Everything on file, what waits too: the owner's page alone reads it
    readonly all: Effect.Effect<Facts, Unreadable>
    readonly kept: Effect.Effect<ReadonlyArray<KeptFact>, Unreadable>
    // What a question carries: nothing while the part is off, nor from a file that does not read
    readonly told: (asker: Asker) => Effect.Effect<ReadonlyArray<KeptFact>>
    readonly add: (words: FactWords) => Effect.Effect<KeptFact, Refusal>
    readonly propose: (words: FactWords) => Effect.Effect<Proposal, Refusal>
    readonly accept: (id: Instant) => Effect.Effect<KeptFact, Refusal>
    readonly save: (id: Instant, words: FactWords) => Effect.Effect<KeptFact, Refusal>
    readonly erase: (id: Instant) => Effect.Effect<Fact, Refusal>
  }
>()('health/Profile') {
  static readonly layer = Layer.effect(
    Profile,
    Effect.gen(function* () {
      const files = yield* jsonFiles(FactsJson)
      const settings = yield* Settings
      const all = Effect.map(files.read(FILE), (facts) => facts ?? [])
      const change = <A>(apply: (current: Facts | null, at: number) => FactChange<A>) =>
        Effect.flatMap(Clock.currentTimeMillis, (at) =>
          files.update(FILE, (current) => apply(current, at))
        )
      return {
        all,
        kept: Effect.map(all, keptOf),
        told: (asker) =>
          Effect.gen(function* () {
            const on = yield* settings.enabled('memory')
            return on ? toldTo(yield* Effect.orElseSucceed(all, () => []), asker) : []
          }),
        add: (words) => change((current, at) => added(current, words, at)),
        propose: (words) => change((current, at) => proposed(current, words, at)),
        accept: (id) => change((current, at) => accepted(current, id, at)),
        save: (id, words) => change((current, at) => saved(current, id, words, at)),
        erase: (id) => change((current) => erased(current, id)),
      }
    })
  )
}
