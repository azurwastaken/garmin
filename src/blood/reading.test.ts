import * as NodeServices from '@effect/platform-node/NodeServices'
import { describe, expect, it as test } from '@effect/vitest'
import { ConfigProvider, Effect, Layer, Schema, Array as Arr } from 'effect'

import { answered, fakeClaude } from '../../test/claude.ts'
import type { Printed } from '../../test/claude.ts'
import { over } from '../../test/over.ts'
import { Assistant, askClaude } from '../assistant/assistant.ts'
import type { Question } from '../assistant/claude-code.ts'

import { testView } from './analysis.ts'
import type { BloodMarker } from './analysis.ts'
import { explainQuestion, reportQuestion } from './reading.ts'

// The two blood questions asked of a fake `claude`, through the real assistant: what leaves, and
// what comes back

const askWith = (print: () => Printed) => {
  const fake = fakeClaude(print)
  const ask = <A>(question: Question<A>) =>
    askClaude(question).pipe(
      over(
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
    )
  return { runs: fake.runs, ask }
}

// The blocks of the program's one input line
const decodeInput = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      message: Schema.Struct({
        content: Schema.Array(
          Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) })
        ),
      }),
    })
  )
)
const blocksOf = (input: string | undefined) =>
  Effect.map(decodeInput(input ?? ''), (line) => line.message.content)

const line = (more: Partial<BloodMarker> & Pick<BloodMarker, 'name' | 'value' | 'unit'>) => ({
  marker: null,
  qualifier: null,
  low: null,
  high: null,
  ...more,
})

const ferritin = line({
  name: 'Ferritine',
  marker: 'ferritin',
  value: 22,
  unit: 'µg/L',
  low: 30,
  high: 400,
})

describe('the report question', () => {
  test.effect('sends the document, and takes back its lines, its day and what was not taken', () =>
    Effect.gen(function* () {
      const read = {
        day: '2026-12-18',
        markers: [
          ferritin,
          line({ name: 'CRP', marker: 'crp', value: 4, qualifier: '<', unit: 'mg/L', high: 5 }),
        ],
        unread: ['Sérologie de Lyme'],
      }
      const claude = askWith(() => ({ stdout: answered(read) }))
      const pdf = {
        media_type: 'application/pdf' as const,
        bytes: new Uint8Array([37, 80, 68, 70]),
      }
      expect(yield* claude.ask(reportQuestion([pdf]))).toStrictEqual(read)
      // One result in two units is one line; the catalogue is blood only
      expect(reportQuestion([pdf]).instructions).toContain('printed in two units')
      expect(reportQuestion([pdf]).instructions).toContain('urine or of another fluid')
      expect(Arr.map(yield* blocksOf(claude.runs[0]?.input), (block) => block.type)).toStrictEqual([
        'document',
        'text',
      ])
    })
  )

  test.effect(
    'keeps a line read the wrong way round with the others: the check refuses it by its name',
    () =>
      Effect.gen(function* () {
        const read = {
          day: null,
          markers: [
            { ...ferritin, low: 400, high: 30 },
            line({ name: 'Urée', value: 5, unit: 'mmol/L' }),
          ],
          unread: [],
        }
        const claude = askWith(() => ({ stdout: answered(read) }))
        expect(
          yield* claude.ask(
            reportQuestion([{ media_type: 'image/jpeg', bytes: new Uint8Array([1]) }])
          )
        ).toStrictEqual(read)
      })
  )
})

describe('the reading question', () => {
  test.effect(
    'sends the values, their bounds and days, their levels, changes and notes: nothing else',
    () =>
      Effect.gen(function* () {
        const before = { day: '2026-05-03', markers: [{ ...ferritin, value: 46 }], reading: null }
        const now = {
          day: '2026-12-18',
          markers: [
            ferritin,
            line({
              name: 'Créatine kinase (CPK)',
              marker: 'ck',
              value: 412,
              unit: 'UI/L',
              low: 30,
              high: 200,
            }),
            line({ name: 'ALAT', marker: 'alt', value: 28, unit: 'UI/L' }),
            line({ name: 'CRP', marker: 'crp', value: 4, qualifier: '<', unit: 'mg/L', high: 5 }),
          ],
          reading: null,
        }
        const view = testView(
          now,
          [before, now],
          {
            weights: { day: '2026-12-15', sport: 'strength_training', minutes: 50 },
            long: null,
            endurance: false,
            ill: null,
            takes: { biotin: null, creatine: null },
          },
          '2026-12-24'
        )
        const reading = {
          summary: 'Deux valeurs sortent des bornes.',
          points: [],
          questions: ['Faut-il refaire la ferritine ?'],
        }
        const claude = askWith(() => ({ stdout: answered(reading) }))
        expect(yield* claude.ask(explainQuestion(view))).toStrictEqual(reading)
        const weights =
          'à savoir : Séance de renfo de 0 h 50 le 15 décembre : la musculation fait monter cette valeur jusqu’à 7 jours après.'
        expect(yield* blocksOf(claude.runs[0]?.input)).toStrictEqual([
          {
            type: 'text',
            text: Arr.join(
              [
                'Prise de sang du 2026-12-18.',
                '- Ferritine : 22 µg/L ; bornes 30 à 400 ; sous les bornes ; −52\u00A0% depuis le 2026-05-03, plus que la variation normale (35\u00A0%)',
                `- Créatine kinase : 412 UI/L ; bornes 30 à 200 ; au-dessus des bornes ; ${weights}`,
                `- ALAT : 28 UI/L ; pas de bornes imprimées ; sans niveau ; urgence non vérifiée (borne haute non imprimée) ; ${weights}`,
                '- CRP : < 4 mg/L ; borne haute 5 ; dans les bornes',
              ],
              '\n'
            ),
          },
        ])
      })
  )

  test.effect(
    'writes every figure as the page does, and asks for five points and five questions at most',
    () =>
      Effect.sync(() => {
        const now = {
          day: '2026-12-18',
          markers: [
            line({
              name: 'Potassium',
              marker: 'potassium',
              value: 6.8,
              unit: 'mmol/L',
              low: 3.5,
              high: 5.1,
            }),
            line({
              name: 'Plaquettes',
              marker: 'platelets',
              value: 250_000,
              unit: '/mm3',
              low: 150_000,
              high: 400_000,
            }),
          ],
          reading: null,
        }
        const question = explainQuestion(
          testView(
            now,
            [now],
            {
              weights: null,
              long: null,
              endurance: false,
              ill: null,
              takes: { biotin: null, creatine: null },
            },
            '2026-12-24'
          )
        )
        expect(question.text).toContain(
          '- Potassium : 6,8 mmol/L ; bornes 3,5 à 5,1 ; au-dessus des bornes ; URGENT : à ce niveau un labo appelle le médecin'
        )
        expect(question.text).toContain(
          '- Plaquettes : 250\u202F000 /mm3 ; bornes 150\u202F000 à 400\u202F000'
        )
        expect(question.instructions).toContain('points: at most five')
        expect(question.instructions).toContain('at most five, the most useful first')
      })
  )
})
