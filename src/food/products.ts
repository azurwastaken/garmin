import { Context, Effect, Layer, Schema } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'

import { AGENT, body } from '../http-body.ts'

import type { Code } from './code.ts'
import { AnswerJson, productOf } from './product.ts'
import type { Product } from './product.ts'

// The product of a bar code (/repas/code), asked of Open Food Facts from the server, when the page
// asks: its digits leave under a generic name, and nothing else. Nothing is kept, neither the code, nor
// the product, nor the answer.

// Pinned: a later version of theirs changes the shapes
const PRODUCT = 'https://world.openfoodfacts.org/api/v3.6/product'
const FIELDS = 'product_name,product_name_fr,brands,nutrition'
const MAX_BYTES = 512 * 1024
const decodeAnswer = Schema.decodeUnknownEffect(Schema.fromJsonString(AnswerJson))

// It could not be asked: its message is the page's
export class NoAnswer extends Schema.TaggedError<NoAnswer>()('NoAnswer', {
  message: Schema.String,
}) {}

export class Products extends Context.Service<
  Products,
  {
    // null: they have no such product
    readonly byCode: (code: Code) => Effect.Effect<Product | null, NoAnswer>
  }
>()('health/Products') {
  static readonly layer = Layer.effect(
    Products,
    Effect.gen(function* () {
      const http = yield* HttpClient.HttpClient

      const asked = Effect.fnUntraced(function* (code: Code) {
        const response = yield* http.execute(
          HttpClientRequest.get(`${PRODUCT}/${code}`).pipe(
            HttpClientRequest.setUrlParams({ fields: FIELDS }),
            HttpClientRequest.setHeader('user-agent', AGENT)
          )
        )
        if (response.status === 404) {
          return null
        }
        const answer = yield* HttpClientResponse.filterStatusOk(response)
        const bytes = yield* body('Open Food Facts', answer, MAX_BYTES)
        return productOf(code, yield* decodeAnswer(new TextDecoder().decode(bytes)))
      })

      const byCode = (code: Code) =>
        asked(code).pipe(
          Effect.timeout('10 seconds'),
          // The page's own request is not named to them
          Effect.provideService(HttpClient.TracerPropagationEnabled, false),
          Effect.tapError((error) =>
            // Why, never for which code: an error's own words have the address asked
            Effect.logWarning(
              'Open Food Facts',
              error._tag === 'HttpClientError'
                ? (error.response?.status ?? error.reason._tag)
                : error._tag
            )
          ),
          Effect.mapError(
            () =>
              new NoAnswer({ message: 'Open Food Facts ne répond pas. Réessaie dans un moment.' })
          )
        )

      return Products.of({ byCode })
    })
  )
}
