import { Effect, Layer, Ref, Stream } from 'effect'
import { Router, UiRpc } from 'effect/ui'

import { Api } from '../rpc.ts'

import { DeleteFact, SaveFact } from './commands.ts'

// Back never opens a form of « À mon sujet » that is done. The page puts the list in its entry of the history,
// but the browser lets one change only the entry one is at: that of a form left while it is sent, for the list
// or for another page, is changed once it is come back to. What waits for that outlives the page.
// shortcut: it goes once the browser loads another page again, after which Back opens the form with its words; keep
// which are done in the browser's storage if that is ever met

// The writes of the forms. They follow the router, which the tests of one page do without: so the app gives them
// beside PagesLayer, not in it
export const FactFormsLayer = Layer.unwrap(
  Effect.gen(function* () {
    const api = yield* Api
    const router = yield* Router.Router
    // The entry the page is at, whatever was asked for since; none once another page shows
    const entry = yield* Ref.make<Router.Location | null>(null)
    yield* router.changes.pipe(
      Stream.filter(({ route }) => route._tag === 'Profile'),
      Stream.merge(
        router.settled.pipe(
          Stream.filter(({ location }) => location.route._tag !== 'Profile'),
          Stream.as(null)
        )
      ),
      Stream.changesWith((before, here) => before?.index === here?.index),
      Stream.runForEach((here) => Ref.set(entry, here)),
      Effect.forkScoped
    )
    // The list in place of a form left, the first time its entry is come back to
    const closed = (form: Router.Location | null) =>
      router.changes.pipe(
        Stream.filterEffect((here) =>
          Effect.map(Ref.get(entry), (now) => now !== form && here.index === form?.index)
        ),
        Stream.take(1),
        // Else another was opened over it
        Stream.filter(({ action }) => action === 'pop'),
        Stream.runForEach(({ route }) =>
          router.patchSearch(route, { form: undefined, id: undefined })
        )
      )
    // From the answer on, not once the list is read again: the page may go before
    const sent = <A, E>(write: Effect.Effect<A, E>) =>
      Effect.gen(function* () {
        const form = yield* Ref.get(entry)
        const answer = yield* write
        const now = yield* Ref.get(entry)
        // Its entry opened again meanwhile is another form's
        if (now === form || now?.index !== form?.index) {
          yield* Effect.forkDetach(closed(form))
        }
        return answer
      })
    return Layer.mergeAll(
      DeleteFact.toLayer((payload) => sent(UiRpc.wrap(api.DeleteFact(payload)))),
      SaveFact.toLayer((payload) => sent(UiRpc.wrap(api.SaveFact(payload))))
    )
  })
)
