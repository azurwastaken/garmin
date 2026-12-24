import * as NodeServices from '@effect/platform-node/NodeServices'
import { describe, expect, it as test } from '@effect/vitest'
import { ConfigProvider, Effect, Layer } from 'effect'

import { answered, fakeClaude } from '../../test/claude.ts'
import type { Printed } from '../../test/claude.ts'
import { over } from '../../test/over.ts'
import { Assistant, askClaude } from '../assistant/assistant.ts'

import { foodQuestion, readHelpings } from './reading.ts'

// The food question asked of a fake `claude`, through the real assistant, as ReadFood asks it
const readWith = (print: () => Printed) => {
  const fake = fakeClaude(print)
  const provide = over(
    Assistant.layer.pipe(
      Layer.provide(fake.layer),
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/bin' })
        )
      ),
      Layer.provideMerge(NodeServices.layer)
    )
  )
  const read = (text: string) =>
    provide(Effect.map(askClaude(foodQuestion({ text, photo: null })), readHelpings))
  return { runs: fake.runs, read }
}

const skyr = {
  name: 'Skyr',
  grams: 150,
  quantity: 'given',
  per_100g: { kcal: 63, carb: 4, protein: 10, fat: 0.2 },
}

describe('the food question', () => {
  test.effect('sends the sentence, and takes back the foods as helpings', () =>
    Effect.gen(function* () {
      const claude = readWith(() => ({ stdout: answered({ foods: [skyr] }) }))
      expect(yield* claude.read('150 g de skyr')).toStrictEqual([
        {
          helping: {
            name: 'Skyr',
            nutrients: { kcal: 63, carb_g: 4, protein_g: 10, fat_g: 0.2 },
            quantity: { amount: 150, per: 100, unit: 'g' },
          },
          guessed: false,
        },
      ])
      expect(claude.runs[0]?.input).toContain('150 g de skyr')
      // Nothing to eat: none
      expect(
        yield* readWith(() => ({ stdout: answered({ foods: [] }) })).read('un caillou')
      ).toStrictEqual([])
    })
  )

  test.effect('refuses an answer past the bounds a food can have', () =>
    Effect.gen(function* () {
      for (const per_100g of [
        { kcal: 901, carb: 4, protein: 10, fat: 0.2 },
        { kcal: 400, carb: 50, protein: 30, fat: 22.5 },
      ]) {
        const claude = readWith(() => ({ stdout: answered({ foods: [{ ...skyr, per_100g }] }) }))
        expect(yield* Effect.flip(claude.read('du skyr'))).toMatchObject({
          message: 'La réponse de Claude ne se lit pas. Réessaie.',
        })
      }
    })
  )
})
