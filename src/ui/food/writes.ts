import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { FoodTag } from '../queries/tags.ts'
import { Api } from '../rpc.ts'

// The food diary's writes, from /repas and the pages under it: its days are read again after each

export class LogFood extends UiRpc.CommandService<LogFood>()('food/LogFood', {
  group: WebRpcs,
  client: Api,
  tag: 'LogFood',
  invalidates: () => [FoodTag],
}) {}

// A bar code's product, from Open Food Facts: the last one asked for
export class FindProduct extends UiRpc.CommandService<FindProduct>()('food/FindProduct', {
  group: WebRpcs,
  client: Api,
  tag: 'FindProduct',
  mode: 'switch',
}) {}

export class EditFood extends UiRpc.CommandService<EditFood>()('food/EditFood', {
  group: WebRpcs,
  client: Api,
  tag: 'EditFood',
  invalidates: () => [FoodTag],
}) {}

export class RepeatMeal extends UiRpc.CommandService<RepeatMeal>()('food/RepeatMeal', {
  group: WebRpcs,
  client: Api,
  tag: 'RepeatMeal',
  invalidates: () => [FoodTag],
}) {}

export class DeleteFood extends UiRpc.CommandService<DeleteFood>()('food/DeleteFood', {
  group: WebRpcs,
  client: Api,
  tag: 'DeleteFood',
  invalidates: () => [FoodTag],
}) {}
