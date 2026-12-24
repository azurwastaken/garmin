import { Effect, Result, Schema } from 'effect'

import { Refused, WebRpcs } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { changed, forgotten, remembered } from '../../memory/thing.ts'
import type { Thing, Things } from '../../memory/thing.ts'
import type { apiOf } from '../testing.ts'

// Made-up things for the pages' tests, and a memory answering their writes with the core's own
// functions, as the server does: on Thursday 24 December 2026, at 10:00 in Paris.

export const AT = Date.parse('2026-12-24T09:00:00.000Z')

const thingOf = (n: number, text: string, extra: Partial<Thing> = {}): Thing => ({
  id: instantOf(Date.parse('2026-12-20T08:00:00.000Z') + n),
  text,
  due: null,
  done: null,
  ...extra,
})

const GARAGE = thingOf(1, 'Rappeler le garage pour la courroie', {
  due: { day: '2026-12-23', clock: '10:00' },
})
export const BATTERIES = thingOf(2, 'Acheter des piles', {
  due: { day: '2026-12-24', clock: '20:00' },
})
export const DENTIST = thingOf(3, 'Dentiste', { due: { day: '2026-12-29', clock: '14:00' } })
const FILTER = thingOf(4, 'La taille du filtre à eau est P1000')
const INVOICE = thingOf(5, 'Envoyer la facture de novembre', {
  due: { day: '2026-12-22', clock: null },
  done: instantOf(Date.parse('2026-12-22T17:00:00.000Z')),
})
export const THINGS: Things = [GARAGE, BATTERIES, DENTIST, FILTER, INVOICE]

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

// The things behind the page's writes, each call and its payload kept in order; `at` is the
// server's clock, which a test moves
export const memoryTrackerOf = (initial: Things) => {
  let things = initial
  const clock = { at: AT }
  const called: Array<readonly [string, unknown]> = []
  const answer = <A>(
    change: Result.Result<{ readonly next: Things; readonly answer: A }, string>
  ) =>
    Result.match(change, {
      onFailure: (message) => Effect.fail(new Refused({ status: 400, message })),
      onSuccess: ({ next, answer: answered }) => {
        things = next
        return Effect.succeed(answered)
      },
    })
  // Each payload is checked by its call's own schema first, as the browser's client does: one it
  // refuses is a defect there, and nothing leaves
  const record =
    <P, A, E>(tag: string, handle: (payload: P) => Effect.Effect<A, E>) =>
    (payload: P) => {
      const rpc = WebRpcs.requests.get(tag)
      if (rpc !== undefined && !Schema.is(rpc.payloadSchema)(payload)) {
        return Effect.die(new Error(`${tag}: its schema refuses the payload`))
      }
      called.push([tag, payload])
      return handle(payload)
    }
  const calls = {
    Memory: () => Effect.sync(() => ({ at: clock.at, things })),
    Remember: record('Remember', ({ text }: Parameters<NonNullable<Calls['Remember']>>[0]) =>
      Effect.suspend(() => answer(remembered(things, text, clock.at)))
    ),
    ChangeThing: record(
      'ChangeThing',
      ({ id, ...edit }: Parameters<NonNullable<Calls['ChangeThing']>>[0]) =>
        Effect.suspend(() => answer(changed(things, id, edit, clock.at)))
    ),
    ForgetThings: record(
      'ForgetThings',
      ({ ids }: Parameters<NonNullable<Calls['ForgetThings']>>[0]) =>
        Effect.suspend(() => answer(forgotten(things, ids)))
    ),
  } satisfies Calls
  return { called, calls, clock }
}
