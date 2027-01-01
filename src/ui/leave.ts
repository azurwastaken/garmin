import { Context, Effect, Equal, HashMap, Layer, Option, Ref, Schema, Stream } from 'effect'
import { Command, Router } from 'effect/ui'

import { AppRoute } from './routes.ts'
import { REFETCH_BUDGET } from './rpc.ts'

// The ways into a page and out of it, in the browser's history. A form that is done gives its entry there to the
// page that says so, and is never opened again, by Back or by Forward. But the browser lets one change only the
// entry one is at, and the answer may come on the way to another page: the form's is changed once it is come back
// to, before the app shows it.
// shortcut: which are done is forgotten once the browser loads a page again, after which Back opens the form with
// its words; keep them in the browser's storage if that is ever met

// How long the page before stays, the next one's tab lit, while its data come: past it the next one
// shows, its waiting state in it
const PATIENCE = '1 second'

// What is opened at each entry of the history, under the number of the navigation that opened it
export class Visits extends Context.Service<
  Visits,
  {
    // The number of where one is. An entry come back to keeps its own while its page is still on screen, or once it
    // is done; else its page is opened again, under a new one, of which an answer to the first says nothing
    readonly here: Effect.Effect<number>
    // What is on screen, whatever was asked for since
    readonly shown: Ref.Ref<number>
    // Where each one that is done leads
    readonly done: Ref.Ref<HashMap.HashMap<number, string>>
  }
>()('ui/Visits') {
  static readonly layer = Layer.effect(
    Visits,
    Effect.gen(function* () {
      const router = yield* Router.Router
      const shown = yield* Ref.make(router.location().seq)
      const done = yield* Ref.make(HashMap.empty<number, string>())
      const entries = yield* Ref.make(HashMap.empty<number, number>())
      const here = Effect.gen(function* () {
        const { action, index, seq } = router.location()
        const now = yield* Ref.get(shown)
        const leading = yield* Ref.get(done)
        // An entry added within the page (its hash) has the number of the page, and its action
        const isBack = action === 'pop' && seq !== now
        const visit = HashMap.get(yield* Ref.get(entries), index).pipe(
          Option.filter((before) => isBack && (before === now || HashMap.has(leading, before))),
          Option.getOrElse(() => seq)
        )
        yield* Ref.update(entries, HashMap.set(index, visit))
        return visit
      })
      yield* here
      return { here, shown, done }
    })
  )
}

// To the page asked for, which shows once this has ended: when its data are there, or PATIENCE has run out. Come
// back to what is done, it never ends: one goes where that leads instead. What is still on screen goes on by itself
export class Arrive extends Command.Service<Arrive>()('ui/Arrive', {
  // isShown: in the page on screen already, for which there is nothing to wait
  args: { isShown: Schema.Boolean },
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const router = yield* Router.Router
      const { here, shown, done } = yield* Visits
      return ({ isShown }) =>
        Effect.gen(function* () {
          const visit = yield* here
          const to = HashMap.get(yield* Ref.get(done), visit)
          if (Option.isSome(to) && visit !== (yield* Ref.get(shown))) {
            yield* router.navigate(to.value, { replace: true })
            return yield* Effect.never
          }
          if (!isShown) {
            yield* Effect.timeoutOption(router.awaitPrefetch(router.location().route), PATIENCE)
          }
          yield* Ref.set(shown, visit)
        })
    })
  ).pipe(Layer.provideMerge(Visits.layer))
}

// Back to the page before; one opened by its own address has none, and `to` takes its place. from: the page it
// is pressed on, out of which one may be on the way already
export class Leave extends Command.Service<Leave>()('ui/Leave', {
  args: { from: AppRoute, to: Schema.String },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const router = yield* Router.Router
      // The browser goes back in its own time: pressed twice before it does, once
      const left = yield* Ref.make(-1)
      return ({ from, to }) =>
        Effect.gen(function* () {
          const here = router.location()
          if (
            !Equal.equals(here.route, from) ||
            (yield* Ref.getAndSet(left, here.seq)) === here.seq
          ) {
            return
          }
          yield* here.index === 0 ? router.navigate(to, { replace: true }) : router.back
        })
    })
  )
}

// From the page on screen, done, to the one that says so, in its place and once its data are there. One who is on
// the way elsewhere by then is not moved: this goes on if Back comes before that page shows, and once it has, the
// entry leads there when it is come back to (Arrive)
export class GoTo extends Command.Service<GoTo>()('ui/GoTo', { args: { to: Schema.String } }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const router = yield* Router.Router
      const { here, shown, done } = yield* Visits
      return ({ to }) =>
        Effect.gen(function* () {
          const visit = yield* Ref.get(shown)
          yield* Ref.update(done, HashMap.set(visit, to))
          const next = AppRoute.parse(to)
          if (Option.isSome(next)) {
            yield* Effect.timeoutOption(router.awaitPrefetch(next.value), REFETCH_BUDGET)
          }
          yield* router.changes.pipe(
            Stream.filterEffect(() => Effect.map(here, (now) => now === visit)),
            Stream.runHead
          )
          yield* router.navigate(to, { replace: true })
        })
    })
  )
}

// On to the next step of a page kept over several addresses; replace: in the place of this one. Pressed once one
// is on the way already, it moves nobody
export class Onward extends Command.Service<Onward>()('ui/Onward', {
  args: { from: AppRoute, to: Schema.String, replace: Schema.Boolean },
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Router.Router,
      (router) =>
        ({ from, to, replace }) =>
          Equal.equals(router.location().route, from)
            ? Effect.asVoid(router.navigate(to, { replace }))
            : Effect.void
    )
  )
}
