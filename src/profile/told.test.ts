import { describe, expect, layer } from '@effect/vitest'
import { Array as Arr, ConfigProvider, Effect, Layer, Schema, String as Str } from 'effect'
import { RpcTest } from 'effect/rpc'
import { TestClock } from 'effect/testing'

import { fakeClaude, signedOut } from '../../test/claude.ts'
import { put, testLayer } from '../../test/fixtures.ts'
import * as Rpc from '../api/rpc.ts'
import { WebRpcs } from '../api/rpcs.ts'
import { Services } from '../app.ts'
import { Assistant } from '../assistant/assistant.ts'
import { instantOf } from '../caffeine/intake.ts'
import { FEATURES } from '../features.ts'
import type { Feature } from '../features.ts'
import { Settings } from '../settings.ts'

import { FactCategoryJson, FactsJson } from './fact.ts'
import type { Fact } from './fact.ts'

// What leaves for Claude of what the owner keeps about themselves, one question after the other: one mark a
// category kept, one a category that waits, looked for in all that the program is given

const AT = Date.UTC(2026, 11, 23, 9, 0)
const DAY = '2026-12-22'

const mark = (state: 'attente' | 'garde', category: string) => `marque-${state}-${category}`
const marks: ReadonlyArray<Fact> = Arr.flatMap(FactCategoryJson.literals, (category, n) => {
  const common = { category, added_on: '2026-11-16' }
  return [
    { ...common, id: instantOf(n), text: mark('garde', category), source: 'user', confirmed: true },
    {
      ...common,
      id: instantOf(100 + n),
      text: mark('attente', category),
      source: 'claude',
      confirmed: false,
    },
  ]
})
const encodeFacts = Schema.encodeEffect(Schema.fromJsonString(FactsJson))

// Every answer refused: what is asked is what is looked at
const claude = fakeClaude(() => ({ stdout: signedOut }))
const withClaude = Assistant.layer.pipe(
  Layer.provide(claude.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/bin' })
    )
  )
)

const client = RpcTest.makeClient(WebRpcs)

// A season that is over, for its review
const AUTUMN = {
  id: instantOf(0),
  name: 'Automne',
  from: '2026-09-28',
  to: '2026-12-20',
  focus_goals: [],
  bosses: [],
  note: null,
  review: null,
}

// The eight questions, each asked once: what the program was given on its input and its command line
const asked = Effect.fnUntraced(function* (
  features: ReadonlyArray<Feature>,
  // What the sentence beside the button said of them
  said: { readonly about?: boolean }
) {
  const api = yield* client
  yield* api.SaveSettings({ theme: 'classic', features: FEATURES })
  const goal = yield* api.CreateGoal({
    title: 'Jouer du piano',
    why: null,
    by: null,
    measure: null,
  })
  const started = yield* api.StartMethod({
    id: goal.id,
    plan: {
      name: 'Après le café',
      why: null,
      actions: [{ text: 'Jouer', cue: 'après le café', per_week: 5, check: null }],
    },
  })
  const action = started.method?.actions[0]?.id ?? goal.id
  yield* api.SaveBlood({
    day: DAY,
    markers: [
      {
        name: 'Ferritine',
        marker: 'ferritin',
        value: 22,
        qualifier: null,
        unit: 'µg/L',
        low: 30,
        high: 400,
      },
    ],
  })
  yield* put('seasons.json', [AUTUMN])
  yield* api.SaveSettings({ theme: 'classic', features })
  const run = <A, E>(question: Effect.Effect<A, E>) =>
    Effect.gen(function* () {
      const before = claude.runs.length
      yield* Effect.exit(question)
      return Arr.drop(claude.runs, before)
    })
  const files = [{ media_type: 'application/pdf', bytes: new Uint8Array([37, 80]) }] as const
  return {
    answers: yield* run(api.Say({ text: 'je peux courir ce soir ?', photo: null, ...said })),
    sorting: yield* run(api.Say({ text: 'un café', photo: null, ...said })),
    plans: yield* run(api.ProposePlans({ id: goal.id, ...said })),
    variants: yield* run(api.ProposeVariants({ id: goal.id, action, ...said })),
    food: yield* run(api.ReadFood({ text: 'deux œufs', photo: null })),
    report: yield* run(api.ReadBlood({ files })),
    explain: yield* run(api.ExplainBlood({ day: DAY })),
    review: yield* run(api.DraftSeasonReview({ id: AUTUMN.id })),
  }
}, Effect.scoped)

type Runs = Effect.Success<ReturnType<typeof asked>>

const toldIn = (runs: Runs[keyof Runs]) => {
  expect(runs).toHaveLength(1)
  return Arr.filter(FactCategoryJson.literals, (category) =>
    Arr.some(runs, (run) => Str.includes(mark('garde', category))(run.input))
  )
}

const categories = FactCategoryJson.literals
const butHealth = Arr.filter(categories, (category) => category !== 'health')

layer(
  Rpc.Handlers.pipe(
    Layer.provideMerge(testLayer(Layer.mergeAll(Services, Settings.layer, withClaude)))
  )
)((test) => {
  describe('what leaves for Claude of the owner', () => {
    test.effect('is what each question says it is, and never what waits', () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(AT)
        yield* put('profile.json', yield* encodeFacts(marks))
        const runs = yield* asked(FEATURES, { about: true })
        expect({
          answers: toldIn(runs.answers),
          sorting: toldIn(runs.sorting),
          plans: toldIn(runs.plans),
          variants: toldIn(runs.variants),
          food: toldIn(runs.food),
          report: toldIn(runs.report),
          explain: toldIn(runs.explain),
          review: toldIn(runs.review),
        }).toStrictEqual({
          answers: categories,
          sorting: [],
          plans: butHealth,
          variants: butHealth,
          food: [],
          report: [],
          explain: [],
          review: [],
        })
        for (const run of claude.runs) {
          expect(run.input).not.toContain('marque-attente')
          expect(Arr.join(run.args, ' ')).not.toContain('marque-')
        }
      })
    )

    test.effect('is said beside the buttons as soon as their question would carry it', () =>
      Effect.gen(function* () {
        const api = yield* client
        const said = Effect.all([
          Effect.map(api.SayBox(), ({ about }) => about),
          Effect.map(api.Goals(), ({ about }) => about),
        ])
        yield* api.SaveSettings({ theme: 'classic', features: FEATURES })
        const keep = (facts: ReadonlyArray<Fact>) =>
          Effect.flatMap(encodeFacts(facts), (text) => put('profile.json', text))
        yield* keep(Arr.filter(marks, ({ confirmed }) => !confirmed))
        expect(yield* said).toStrictEqual([false, false])
        yield* keep(Arr.filter(marks, ({ category }) => category === 'health'))
        expect(yield* said).toStrictEqual([true, false])
        yield* keep(marks)
        expect(yield* said).toStrictEqual([true, true])
        yield* api.SaveSettings({ theme: 'classic', features: ['goals'] })
        expect(yield* said).toStrictEqual([false, false])
      }).pipe(Effect.scoped)
    )

    test.effect('is nothing the button did not say, nor what a page opened before it could', () =>
      Effect.gen(function* () {
        for (const said of [{ about: false }, {}]) {
          const runs = yield* asked(FEATURES, said)
          expect(Arr.flatMap([runs.answers, runs.plans, runs.variants], toldIn)).toStrictEqual([])
        }
      })
    )

    test.effect('is nothing once the memory is off', () =>
      Effect.gen(function* () {
        const runs = yield* asked(
          Arr.filter(FEATURES, (feature) => feature !== 'memory'),
          { about: true }
        )
        expect(Arr.flatMap([runs.answers, runs.plans, runs.variants], toldIn)).toStrictEqual([])
      })
    )
  })
})
