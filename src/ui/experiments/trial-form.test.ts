// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Latch } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { Idea } from '../../experiments/ideas.ts'
import { trialOf } from '../../experiments/testing.ts'
import { PIANO } from '../../goals/testing.ts'

import { IDEAS, trialsAppOf } from './testing.ts'
import { TrialForm } from './trial-form.ts'

// The form of a trial alone, on Sunday the 15th of November 2026: what it refuses, what it sends

const TODAY = '2026-11-15'
const [READ, COOK, PLAY] = IDEAS

const formOf = (
  idea: Idea | null = null,
  goals: ReadonlyArray<{ id: typeof PIANO; title: string }> = []
) => HtmlPlay.make(TrialForm, { idea, view: { today: TODAY, next_day: '2026-11-16', goals } })
const GOALS = [{ id: PIANO, title: 'Apprendre le piano' }]

const alert = HtmlLocator.role('alert')
const field = (name: string) => HtmlLocator.label(name)
const choice = (name: string) => HtmlLocator.role('combobox', { name })
const save = HtmlLocator.role('button', { name: 'Enregistrer l’essai' })
const back = HtmlLocator.role('link', { name: 'Annuler' })
const compared = Locator.text('à comparer à la période', { exact: false })
// Reached by its role, once its fold is open
const reference = HtmlLocator.role('textbox', { name: 'Jours précédant l’essai' })
const invalid = Locator.attr('aria-invalid', 'true')

describe('TrialForm', () => {
  test.effect('refuses one thing at a time, in the order of its fields, and leads to it', () => {
    const { called, layer } = trialsAppOf({ today: TODAY })
    return Effect.gen(function* () {
      const play = yield* formOf(null, GOALS)
      const refuses = (words: string, at: Locator.Locator) =>
        Effect.gen(function* () {
          yield* play.click(save)
          yield* play.expect(alert).toHaveText(words)
          yield* play.expect(at).toBeFocused()
          yield* play.expect(at).toHaveAttribute('aria-invalid', 'true')
          yield* play.expect(invalid).toHaveCount(1)
        })
      yield* play.type(field('Nom de l’essai'), '   ')
      yield* refuses('Nomme ton essai.', field('Nom de l’essai'))
      yield* play.type(field('Nom de l’essai'), 'Le piano plus tôt')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(invalid).toBeAbsent()
      yield* refuses('Indique ce que tu vas changer.', field('Ce que je vais changer'))
      yield* play.type(field('Ce que je vais changer'), 'Je joue après le déjeuner.')
      yield* refuses('Indique ce que tu souhaites vérifier.', field('Ce que je veux vérifier'))
      yield* play.type(field('Ce que je veux vérifier'), 'Est-ce que je jouerai plus ?')
      yield* play.change(choice('Mesure à comparer'), 'goal_adherence')
      yield* refuses('Choisis un objectif.', choice('Objectif'))
      yield* play.change(choice('Objectif'), PIANO)
      yield* play.type(field('Premier jour'), '')
      yield* refuses('Choisis une date.', field('Premier jour'))
      yield* play.type(field('Premier jour'), '2026-11-17')
      yield* play.change(choice('Durée de l’essai'), 'other')
      yield* play.expect(choice('Durée de l’essai')).toHaveValue('other')
      yield* play.expect(field('Nombre de jours')).toHaveValue('21')
      yield* play.type(field('Nombre de jours'), '6')
      yield* refuses('Choisis entre 7 et 56 jours.', field('Nombre de jours'))
      yield* play.type(field('Nombre de jours'), '7')
      yield* play.type(field('Jours précédant l’essai'), '13')
      yield* play.expect(reference).toBeAbsent()
      yield* refuses('Choisis entre 14 et 56 jours.', reference)
      yield* play.type(reference, '14')
      assert.deepStrictEqual(called, [])
      yield* play.click(save)
      assert.deepStrictEqual(called, [
        [
          'SaveExperiment',
          {
            title: 'Le piano plus tôt',
            intervention: 'Je joue après le déjeuner.',
            hypothesis: 'Est-ce que je jouerai plus ?',
            measure: { metric: 'goal_adherence', goal: PIANO },
            from: '2026-11-17',
            days: 7,
            baseline_days: 14,
          },
        ],
      ])
    }).pipe(over(layer('/essais')))
  })

  test.effect('asks for a goal for its two measures alone, once there is one', () => {
    const { layer } = trialsAppOf({ today: TODAY })
    return Effect.gen(function* () {
      const none = yield* formOf()
      yield* none
        .expect(Locator.inside(choice('Mesure à comparer'), Locator.tag('option')))
        .toHaveCount(6)
      const play = yield* formOf(null, GOALS)
      yield* play
        .expect(Locator.inside(choice('Mesure à comparer'), Locator.tag('option')))
        .toHaveCount(8)
      yield* play.expect(choice('Objectif')).toBeAbsent()
      yield* play.change(choice('Mesure à comparer'), 'goal_volume')
      yield* play.expect(choice('Objectif')).toHaveText('Choisis un objectifApprendre le piano')
      yield* play.change(choice('Mesure à comparer'), 'steps')
      yield* play.expect(choice('Objectif')).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('says the days it compares, while they are ones', () => {
    const { layer } = trialsAppOf({ today: TODAY })
    return Effect.gen(function* () {
      const play = yield* formOf()
      yield* play.expect(back).toHaveAttribute('href', '/essais')
      yield* play
        .expect(compared)
        .toHaveText('Du 16 au 29 nov., à comparer à la période du 19 oct. au 15 nov.')
      yield* play.change(choice('Durée de l’essai'), '28')
      yield* play
        .expect(compared)
        .toHaveText('Du 16 nov. au 13 déc., à comparer à la période du 19 oct. au 15 nov.')
      yield* play.type(field('Premier jour'), '')
      yield* play.expect(compared).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('holds an idea of Claude, to read again and change', () => {
    const { called, layer } = trialsAppOf({ today: TODAY })
    return Effect.gen(function* () {
      assert.ok(COOK !== undefined && PLAY !== undefined)
      const goal = yield* formOf(PLAY, GOALS)
      yield* goal.expect(choice('Mesure à comparer')).toHaveValue('goal_adherence')
      yield* goal.expect(choice('Objectif')).toHaveValue(PIANO)
      const play = yield* formOf(COOK)
      yield* play.expect(field('Nom de l’essai')).toHaveValue(COOK.title)
      yield* play.expect(field('Ce que je vais changer')).toHaveValue(COOK.intervention)
      yield* play.expect(field('Ce que je veux vérifier')).toHaveValue(COOK.hypothesis)
      yield* play.expect(choice('Durée de l’essai')).toHaveValue('28')
      yield* play.expect(back).toHaveAttribute('href', '/essais?view=ideas')
      yield* play.type(field('Nom de l’essai'), 'Cuisiner tôt')
      yield* play.click(save)
      assert.deepStrictEqual(called, [
        [
          'SaveExperiment',
          { ...COOK, title: 'Cuisiner tôt', from: '2026-11-16', baseline_days: 28 },
        ],
      ])
    }).pipe(over(layer('/essais')))
  })

  test.effect('saves once however often it is tapped, its fields held meanwhile', () => {
    const answered = Latch.makeUnsafe()
    const { called, layer } = trialsAppOf({
      today: TODAY,
      waits: { SaveExperiment: [answered.await] },
    })
    return Effect.gen(function* () {
      assert.ok(READ !== undefined)
      const play = yield* formOf(READ)
      yield* play.click(save)
      yield* play.expect(save).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(save).toBeFocused()
      yield* play.expect(field('Nom de l’essai')).toHaveAttribute('disabled', '')
      yield* play.click(save)
      assert.deepStrictEqual(play.root.emitted, [{ _tag: 'Sent' }])
      yield* answered.open
      yield* play.expect(alert).toBeAbsent()
      assert.strictEqual(called.length, 1)
      assert.deepStrictEqual(
        Arr.map(play.root.emitted, ({ _tag }) => _tag),
        ['Sent', 'Saved']
      )
    }).pipe(over(layer('/essais')))
  })

  test.effect('puts what the server refuses on the first day, a cut call on no field', () => {
    const cut = new RpcClientError.RpcClientError({
      reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
    })
    const { called, layer } = trialsAppOf({
      today: TODAY,
      trials: [trialOf()],
      waits: { SaveExperiment: [Effect.void, Effect.fail(cut)] },
    })
    return Effect.gen(function* () {
      assert.ok(READ !== undefined)
      const play = yield* formOf(READ)
      yield* play.click(save)
      yield* play
        .expect(alert)
        .toHaveText(
          'Essaie un seul changement à la fois. « Le dernier café avant 14 h » dure jusqu’au 29 novembre.'
        )
      yield* play.expect(field('Premier jour')).toBeFocused()
      yield* play.expect(field('Premier jour')).toHaveAttribute('aria-invalid', 'true')
      yield* play.expect(save).toHaveAttribute('aria-disabled', false)
      yield* play.focus(save)
      yield* play.click(save)
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(invalid).toBeAbsent()
      yield* play.expect(save).toBeFocused()
      yield* play.expect(field('Nom de l’essai')).toHaveValue(READ.title)
      yield* play.type(field('Premier jour'), '2026-11-30')
      yield* play.click(save)
      yield* play.expect(alert).toBeAbsent()
      assert.strictEqual(called.length, 3)
      assert.deepStrictEqual(
        Arr.map(play.root.emitted, ({ _tag }) => _tag),
        ['Sent', 'Sent', 'Sent', 'Saved']
      )
    }).pipe(over(layer('/essais')))
  })
})
