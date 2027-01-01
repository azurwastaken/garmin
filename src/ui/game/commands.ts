import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { SeasonsTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The seasons' writes from their pages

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
