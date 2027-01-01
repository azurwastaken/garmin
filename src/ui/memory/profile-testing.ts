import { Effect, Result } from 'effect'
import { RpcClientError } from 'effect/rpc'

import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { Feature } from '../../features.ts'
import { accepted, added, erased, saved } from '../../profile/fact.ts'
import type { FactCategory, FactChange, Facts, KeptFact, Proposal } from '../../profile/fact.ts'
import type { apiOf } from '../testing.ts'

// Made-up facts for the pages' tests, and a profile answering their writes with the core's own functions,
// as the server does: on Tuesday 17 November 2026, at 10:00 in Paris.

const AT = Date.parse('2026-11-17T09:00:00.000Z')

const kept = (
  n: number,
  category: FactCategory,
  text: string,
  added_on: string,
  source: KeptFact['source'] = 'user'
): KeptFact => ({ id: instantOf(n), category, text, source, added_on, confirmed: true })
const waiting = (n: number, category: FactCategory, text: string, added_on: string): Proposal => ({
  id: instantOf(n),
  category,
  text,
  source: 'claude',
  added_on,
  confirmed: false,
})

export const READING = kept(1, 'goals', 'Je veux finir un roman par mois.', '2025-10-10')
export const BATCH = kept(
  2,
  'nutrition',
  'Je cuisine pour plusieurs jours le dimanche.',
  '2026-10-28',
  'claude'
)
export const MAT = kept(3, 'equipment', 'J’ai un tapis chez moi.', '2026-11-04')
export const FRIDAY = kept(
  4,
  'schedule',
  'Je réserve le vendredi matin pour étudier.',
  '2026-11-06'
)
export const OFFICE = kept(5, 'schedule', 'Je travaille au bureau le mardi.', '2026-11-12')
export const KEPT: Facts = [READING, BATCH, MAT, FRIDAY, OFFICE]
// The oldest that waits, since the year before
export const DISH = waiting(10, 'nutrition', 'Je goûte un nouveau plat par semaine.', '2025-12-20')
export const HOB = waiting(11, 'equipment', 'J’ai une plaque de cuisson.', '2026-11-15')
export const BREAK = waiting(
  12,
  'schedule',
  'Le mercredi, ma pause est plus longue à midi.',
  '2026-11-16'
)

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

// What the browser says of a link that is cut, in its own words
const CUT = new RpcClientError.RpcClientError({
  reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
})

// The facts behind the page's writes, each call kept in order; `after`: how long an answer takes; `reading`: how
// long the facts take to be read; `cut`: nothing comes
export const profileTrackerOf = (
  initial: Facts,
  options: { readonly features?: ReadonlyArray<Feature> } = {}
) => {
  const state = { facts: initial, after: 0, reading: 0, cut: false }
  const called: Array<readonly [string, unknown]> = []
  const answer = <A>(tag: string, payload: unknown, change: () => FactChange<A>) =>
    Effect.gen(function* () {
      called.push([tag, payload])
      yield* Effect.sleep(state.after)
      if (state.cut) {
        return yield* CUT
      }
      const changed = change()
      if (Result.isFailure(changed)) {
        return yield* new Refused({ status: 400, message: changed.failure })
      }
      state.facts = changed.success.next
      return changed.success.answer
    })
  const calls = {
    Profile: () =>
      Effect.suspend(() =>
        state.cut
          ? Effect.fail(CUT)
          : Effect.delay(
              Effect.succeed({
                today: '2026-11-17',
                facts: state.facts,
                features: options.features ?? ['memory', 'goals'],
              }),
              state.reading
            )
      ),
    KeepFact: (payload: Parameters<NonNullable<Calls['KeepFact']>>[0]) =>
      answer('KeepFact', payload, () => accepted(state.facts, payload.id, AT)),
    SaveFact: (payload: Parameters<NonNullable<Calls['SaveFact']>>[0]) =>
      answer('SaveFact', payload, () =>
        payload.id === null
          ? added(state.facts, payload, AT)
          : saved(state.facts, payload.id, payload, AT)
      ),
    DeleteFact: (payload: Parameters<NonNullable<Calls['DeleteFact']>>[0]) =>
      answer('DeleteFact', payload, () => erased(state.facts, payload.id)),
  } satisfies Calls
  return { called, calls, state }
}
