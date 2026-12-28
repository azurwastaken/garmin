import { Effect, Schema } from 'effect'
import { Command, Router, UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { SeasonsTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api } from '../rpc.ts'

// The seasons' writes from their pages, and the two ways their form ends in the history

export class SaveSeason extends UiRpc.CommandService<SaveSeason>()('game/SaveSeason', {
  group: WebRpcs,
  client: Api,
  tag: 'SaveSeason',
  invalidates: () => [SeasonsTag],
}) {}

export class DeleteSeason extends UiRpc.CommandService<DeleteSeason>()('game/DeleteSeason', {
  group: WebRpcs,
  client: Api,
  tag: 'DeleteSeason',
  invalidates: () => [SeasonsTag],
}) {}

// Nothing is written by it
export class DraftSeasonReview extends UiRpc.CommandService<DraftSeasonReview>()(
  'game/DraftSeasonReview',
  {
    group: WebRpcs,
    client: Api,
    tag: 'DraftSeasonReview',
    invalidates: () => [],
    mode: 'switch',
  }
) {}

// Back to the page as it was left; a form opened by its own address has none before it
export class Leave extends Command.Service<Leave>()('game/Leave') {
  static readonly layer = this.toLayer(
    Effect.map(
      Router.Router,
      (router) => () =>
        Effect.asVoid(
          router.location().index === 0
            ? router.navigate(AppRoute.Progression.href(), { replace: true })
            : router.back
        )
    )
  )
}

// On to a page in the place of the form: Back never opens one that is done
export class GoTo extends Command.Service<GoTo>()('game/GoTo', { args: { href: Schema.String } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Router.Router,
      (router) =>
        ({ href }) =>
          Effect.asVoid(router.navigate(href, { replace: true }))
    )
  )
}
