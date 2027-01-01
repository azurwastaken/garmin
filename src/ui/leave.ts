import { Effect, Equal, Ref, Schema, Stream } from 'effect'
import { Command, Router } from 'effect/ui'

import { AppRoute } from './routes.ts'

// The two ways out of a page one is done with, in the history. Each names the page it leaves: an answer that
// comes once one is on another page, or on the way to one, moves nobody.

const isAt = ({ route }: Router.Location, from: AppRoute) => Equal.equals(route, from)

// Back to the page before; one opened by its own address has none, and `to` takes its place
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
          if (!isAt(here, from) || (yield* Ref.getAndSet(left, here.seq)) === here.seq) {
            return
          }
          yield* here.index === 0 ? router.navigate(to, { replace: true }) : router.back
        })
    })
  )
}

// On to another; replace: in its place, so that Back never opens what is done. Back may come before the other
// page shows: this one, still on screen, goes on then
export class GoTo extends Command.Service<GoTo>()('ui/GoTo', {
  args: { from: AppRoute, to: Schema.String, replace: Schema.Boolean },
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Router.Router,
      (router) =>
        ({ from, to, replace }) =>
          router.changes.pipe(
            Stream.filter((here) => isAt(here, from)),
            Stream.runHead,
            Effect.andThen(router.navigate(to, { replace }))
          )
    )
  )
}
