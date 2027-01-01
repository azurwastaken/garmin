import { Effect, HashMap, Layer, Ref } from 'effect'
import { UiRpc } from 'effect/ui'

import { Visits } from '../leave.ts'
import { AppRoute } from '../routes.ts'
import { Api } from '../rpc.ts'

import { DeleteFact, SaveFact } from './commands.ts'

// The writes of the forms of « À mon sujet ». Once one is answered, the entry its form has in the history leads to
// the list, however it was left: Back never opens a form that is done (leave.ts). The page itself cannot say so: by
// then it may show the list, or be on its way out. The app gives them beside PagesLayer: the tests of one page do
// without the history
export const FactFormsLayer = Layer.unwrap(
  Effect.gen(function* () {
    const api = yield* Api
    const { shown, done } = yield* Visits
    const sent = <A, E>(write: Effect.Effect<A, E>) =>
      Effect.gen(function* () {
        const form = yield* Ref.get(shown)
        const answer = yield* write
        yield* Ref.update(done, HashMap.set(form, AppRoute.Profile.href()))
        return answer
      })
    return Layer.mergeAll(
      DeleteFact.toLayer((payload) => sent(UiRpc.wrap(api.DeleteFact(payload)))),
      SaveFact.toLayer((payload) => sent(UiRpc.wrap(api.SaveFact(payload))))
    )
  })
).pipe(Layer.provide(Visits.layer))
