import { describe, expect, layer } from '@effect/vitest'
import { Array as Arr, ConfigProvider, Effect, Layer, Option, Schema, String as Str } from 'effect'
import { RpcTest } from 'effect/rpc'
import { TestClock } from 'effect/testing'

import { answered, fakeClaude, signedOut } from '../../test/claude.ts'
import { testLayer } from '../../test/fixtures.ts'
import * as Rpc from '../api/rpc.ts'
import { WebRpcs } from '../api/rpcs.ts'
import { Services } from '../app.ts'
import { Assistant } from '../assistant/assistant.ts'
import { InstantSchema } from '../caffeine/intake.ts'
import { FEATURES } from '../features.ts'
import { DOSE } from '../goals/testing.ts'
import { Settings } from '../settings.ts'

import { MAX_BYTES } from './facts.ts'

// « Dis-moi » through the pages' calls, in process, over the app's services on an empty history, a
// fake `claude` answering under the real assistant; then each draft kept by its own call, and undone

const AT = Date.UTC(2026, 11, 23, 9, 0)
// As the input line carries it, its line break escaped
const FACTS = 'Les faits de l’app, pour répondre (JSON) :\\n'

const sorted = {
  meals: [
    {
      meal: null,
      day: '2026-12-23',
      foods: [
        {
          name: 'Œuf',
          grams: 100,
          quantity: 'guessed',
          per_100g: { kcal: 143, carb: 0.7, protein: 12.6, fat: 9.5 },
        },
      ],
    },
  ],
  coffees: [{ drink: 'filter', mg: null, day: '2026-12-23', clock: null }],
  notes: [{ text: 'mal au dos', day: '2026-12-22', pain: null }],
  statuses: [{ status: 'ill', from: '2026-12-23', to: null, note: 'enrhumé' }],
  goals: [],
  values: [],
  things: ['rappeler le garage lundi'],
  answer: null,
}
const nothing = {
  meals: [],
  coffees: [],
  notes: [],
  statuses: [],
  goals: [],
  values: [],
  things: [],
  answer: null,
}
const replied = { ...nothing, answer: 'Oui, en facile.' }
const played = {
  ...nothing,
  goals: [{ n: 1, day: '2026-12-23', done: true, amount: 40, why: null }],
  values: [{ n: 2, day: '2026-12-23', value: 3 }],
}

const claude = fakeClaude((run) => {
  if (Str.includes('signed-out')(run.input)) {
    return { stdout: signedOut }
  }
  if (Str.includes('courir')(run.input)) {
    return { stdout: answered(replied) }
  }
  return { stdout: answered(Str.includes('40 min')(run.input) ? played : sorted) }
})
const withClaude = Assistant.layer.pipe(
  Layer.provide(claude.layer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ CLAUDE_CODE_OAUTH_TOKEN: 'made-up-token', PATH: '/bin' })
    )
  )
)

const client = RpcTest.makeClient(WebRpcs)
const decodeInstant = Schema.decodeUnknownEffect(InstantSchema)
const kinds = (said: { readonly drafts: ReadonlyArray<{ readonly kind: string }> }) =>
  Arr.map(said.drafts, (draft) => draft.kind)

// The facts in the last run's input line, up to the end of its text block
const factsIn = (input: string) =>
  Option.getOrNull(
    Option.map(Str.indexOf(FACTS)(input), (at) =>
      Str.slice(
        input,
        at + FACTS.length,
        Option.getOrElse(Str.lastIndexOf('"}]}}')(input), () => input.length)
      )
    )
  )

layer(
  Rpc.Handlers.pipe(
    Layer.provideMerge(testLayer(Layer.mergeAll(Services, Settings.layer, withClaude)))
  )
)((test) => {
  describe('the « Dis-moi » calls', () => {
    test.effect('sort what is said, with no fact sent, and each draft keeps and undoes', () =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* TestClock.setTime(AT)
          const api = yield* client
          yield* api.SaveSettings({ theme: 'classic', features: FEATURES })
          expect(yield* api.SayBox()).toStrictEqual({
            assistant: true,
            features: FEATURES,
            about: false,
          })

          const said = yield* api.Say({
            text: 'un œuf, un café, mal au dos, enrhumé, rappeler le garage lundi',
            photo: null,
          })
          expect(claude.runs.at(-1)?.input).toContain('rappeler le garage lundi')
          expect(claude.runs.at(-1)?.input).not.toContain('Les faits')
          expect(said.answer).toBeNull()
          expect(said.dropped).toStrictEqual([])
          expect(kinds(said)).toStrictEqual(['food', 'coffee', 'note', 'status', 'thing'])

          // Kept, each by its call, then undone
          const food = yield* api.LogFood({
            day: '2026-12-23',
            meal: 'breakfast',
            foods: [
              {
                name: 'Œuf',
                nutrients: { kcal: 143, carb_g: 0.7, protein_g: 12.6, fat_g: 9.5 },
                quantity: { amount: 100, per: 100, unit: 'g' },
              },
            ],
          })
          const coffee = yield* api.LogCaffeine({ kind: 'filter' })
          const note = yield* api.LogNote({ day: '2026-12-22', text: 'mal au dos' })
          expect(note.day).toBe('2026-12-22')
          const status = yield* api.SetStatus({ from: '2026-12-23', kind: 'ill', note: 'enrhumé' })
          const kept = yield* api.Remember({ text: 'rappeler le garage lundi' })
          expect(Arr.map(kept, (thing) => thing.due)).toStrictEqual([
            { day: '2026-12-28', clock: null },
          ])
          expect(status).toStrictEqual({
            saved: { from: '2026-12-23', kind: 'ill', note: 'enrhumé' },
            replaced: null,
          })
          // Said again from the same day, it rewrites that period and answers it, which
          // « Annuler » puts back
          const again = yield* api.SetStatus({
            from: '2026-12-23',
            kind: 'ill',
            note: 'toujours malade',
          })
          expect(again.replaced).toStrictEqual(status.saved)
          yield* api.SetStatus(again.replaced ?? status.saved)

          yield* api.DeleteFood({ day: food.day, id: yield* decodeInstant(food.foods[0]?.id) })
          yield* api.DeleteCaffeine({ time: coffee.time })
          yield* api.DeleteNote({ time: yield* decodeInstant(note.time) })
          expect(yield* api.DeleteStatus({ from: '2026-12-23', kind: 'ill' })).toStrictEqual(
            status.saved
          )
          const ids = Arr.map(kept, (thing) => thing.id)
          yield* Arr.isReadonlyArrayNonEmpty(ids)
            ? api.ForgetThings({ ids })
            : Effect.die('nothing kept')
          expect((yield* api.Memory()).things).toStrictEqual([])
          expect(
            yield* Effect.flip(api.DeleteStatus({ from: '2026-12-23', kind: 'ill' }))
          ).toMatchObject({ _tag: 'Refused' })
        })
      )
    )

    test.effect('send the facts of the day with a question, under their bound', () =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* TestClock.setTime(AT)
          const api = yield* client
          yield* api.SaveSettings({ theme: 'classic', features: FEATURES })
          const said = yield* api.Say({ text: 'je peux courir ce soir ?', photo: null })
          expect(said).toMatchObject({ drafts: [], answer: 'Oui, en facile.', dropped: [] })
          const facts = factsIn(claude.runs.at(-1)?.input ?? '')
          expect(facts).toContain('2026-12-23')
          expect(new TextEncoder().encode(facts ?? '').length).toBeLessThanOrEqual(MAX_BYTES)
        })
      )
    )

    test.effect('send the goals with a number each while they are on, and find them by it', () =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* TestClock.setTime(AT)
          const api = yield* client
          yield* api.SaveSettings({ theme: 'classic', features: FEATURES })
          const { id } = yield* api.CreateGoal({
            title: 'Apprendre le piano',
            why: null,
            by: null,
            measure: { label: 'Morceaux sus', unit: 'morceaux', start: 0, target: 6 },
          })
          yield* api.StartMethod({
            id,
            plan: {
              name: 'Un peu chaque jour',
              why: null,
              actions: [
                { text: 'Jouer', cue: 'après le café', per_week: 5, check: null, dose: DOSE },
              ],
            },
          })
          const said = yield* api.Say({
            text: '40 min de piano, je connais 3 morceaux',
            photo: null,
          })
          expect(claude.runs.at(-1)?.input).toContain(
            '1. « Apprendre le piano », action « Jouer », après le café, 45 min'
          )
          expect(said.dropped).toStrictEqual([])
          expect(said.drafts).toMatchObject([
            { kind: 'goal_log', goal: id, day: '2026-12-23', said: { done: true, amount: 40 } },
            { kind: 'goal_value', goal: id, day: '2026-12-23', value: 3 },
          ])

          // A question's facts say how they go
          yield* api.Say({ text: 'je peux courir ce soir ?', photo: null })
          expect(factsIn(claude.runs.at(-1)?.input ?? '')).toContain('Apprendre le piano')
          expect(claude.runs.at(-1)?.input).toContain('1. « Apprendre le piano »')

          // Off, nothing of them leaves
          yield* api.SaveSettings({ theme: 'classic', features: ['memory'] })
          const off = yield* api.Say({ text: '40 min de piano ?', photo: null })
          expect(claude.runs.at(-1)?.input).not.toContain('Apprendre le piano')
          expect(off.drafts).toStrictEqual([])
          expect(off.dropped).toHaveLength(2)
        })
      )
    )

    test.effect('tell why there is no answer, and keep the parts that are off out', () =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* TestClock.setTime(AT)
          const api = yield* client
          yield* api.SaveSettings({ theme: 'classic', features: ['memory'] })
          const off = yield* api.Say({ text: 'un œuf, rappeler le garage lundi', photo: null })
          expect(kinds(off)).toStrictEqual(['thing'])
          expect(off.dropped).toHaveLength(4)
          expect(yield* Effect.flip(api.Say({ text: 'signed-out', photo: null }))).toMatchObject({
            _tag: 'Refused',
            message: expect.stringMatching(/^Le serveur n’est plus connecté à ton abonnement/u),
          })
        })
      )
    )
  })
})
