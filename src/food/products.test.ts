import { expect, layer } from '@effect/vitest'
import { Array as Arr, Effect, Fiber, Layer, Logger, Result, String as Str } from 'effect'
import { TestClock } from 'effect/testing'

import { testLayer } from '../../test/fixtures.ts'
import { fakeGarmin, json } from '../../test/garmin.ts'

import { codeTyped } from './code.ts'
import type { Code } from './code.ts'
import { Products } from './products.ts'

// A made-up Open Food Facts: a yoghurt, a code it does not have, and the ways it fails
const code = (digits: string) => Result.getOrThrow(codeTyped(digits))
const YOGHURT = code('2012345678903')
const NONE = code('20123451')
const DOWN = code('2000000000015')
const PAGE = code('2000000000022')
const HUGE = code('2000000000039')
const OTHER = code('2000000000046')
const SLOW = code('2000000000053')
const CUT = code('2000000000060')

const shop = fakeGarmin(({ url }) => {
  switch (Str.replace('/api/v3.6/product/', '')(url.pathname)) {
    case YOGHURT: {
      return json({
        status: 'success',
        product: {
          product_name_fr: 'Yaourt nature',
          nutrition: {
            aggregated_set: {
              per: '100g',
              preparation: 'as_sold',
              nutrients: { 'energy-kcal': { value: 62, source: 'packaging', unit: 'kcal' } },
            },
          },
        },
      })
    }
    case DOWN: {
      return new Response('Bad gateway', { status: 502 })
    }
    case PAGE: {
      return new Response('<html></html>')
    }
    case HUGE: {
      return json({ product: { product_name: Str.repeat('a', 512 * 1024) } })
    }
    case OTHER: {
      return json({ product: 'Yaourt nature' })
    }
    case SLOW: {
      return Effect.runPromise(Effect.never)
    }
    case CUT: {
      return new Response(
        new ReadableStream({ pull: (body) => body.error(new TypeError('terminated')) })
      )
    }
    default: {
      return json({ status: 'failure' }, { status: 404 })
    }
  }
})

const find = (asked: Code) => Products.use((products) => products.byCode(asked))

const logged: Array<unknown> = []
const logger = Logger.layer([Logger.make(({ message }) => logged.push(message))])

layer(testLayer(Products.layer, shop.layer).pipe(Layer.provideMerge(logger)))(
  'Products',
  (test) => {
    test.effect('asks for a code by its digits alone, under a generic name', () =>
      Effect.gen(function* () {
        expect(yield* find(YOGHURT)).toStrictEqual({
          code: YOGHURT,
          name: 'Yaourt nature',
          unit: 'g',
          nutrients: { kcal: 62, protein_g: null, carb_g: null, fat_g: null },
        })
        // Nothing else: no address to write to, nothing of the page that asked
        expect(
          Arr.map(shop.log, ({ method, url, headers, body }) => ({
            asked: `${method} ${url.href}`,
            headers: { ...headers },
            body,
          }))
        ).toStrictEqual([
          {
            asked:
              'GET https://world.openfoodfacts.org/api/v3.6/product/2012345678903?fields=product_name%2Cproduct_name_fr%2Cbrands%2Cnutrition',
            headers: { 'user-agent': 'Health/1.0' },
            body: '',
          },
        ])
      })
    )

    test.effect('a code it does not have is no product', () =>
      Effect.gen(function* () {
        expect(yield* find(NONE)).toBeNull()
      })
    )

    test.effect('down, cut, not theirs or too big: no answer, in words for the page', () =>
      Effect.gen(function* () {
        for (const asked of [DOWN, PAGE, HUGE, OTHER, CUT]) {
          expect(yield* Effect.flip(find(asked))).toMatchObject({
            _tag: 'NoAnswer',
            message: 'Open Food Facts ne répond pas. Réessaie dans un moment.',
          })
        }
        // The log says why, never for which code
        expect(logged).toStrictEqual([
          ['Open Food Facts', 502],
          ['Open Food Facts', 'SchemaError'],
          ['Open Food Facts', 'BodyError'],
          ['Open Food Facts', 'SchemaError'],
          ['Open Food Facts', 'BodyError'],
        ])
      })
    )

    test.effect('is waited for ten seconds, and asked once', () =>
      Effect.gen(function* () {
        const before = shop.log.length
        const asking = yield* Effect.forkChild(Effect.flip(find(SLOW)))
        yield* TestClock.adjust('9 seconds')
        expect(asking.pollUnsafe()).toBeUndefined()
        yield* TestClock.adjust('1 second')
        expect(yield* Fiber.join(asking)).toMatchObject({ _tag: 'NoAnswer' })
        expect(shop.log).toHaveLength(before + 1)
      })
    )
  }
)
