// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { DEFAULT_PLAN } from '../../nutrition/plan.ts'
import { appOver, follow, opened } from '../food/testing.ts'
import { weightOf } from '../nutrition/testing.ts'
import { drawn } from '../testing.ts'

// The bounds of the gain under way put right, through the whole app

const PHASE = '/nutrition/phase'

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const TITLE = title('Phase de poids')
const MIN = HtmlLocator.label('Minimum')
const MAX = HtmlLocator.label('Maximum')
const SAVE = button('Enregistrer')
const CANCEL = button('Annuler')
const alert = HtmlLocator.role('alert')

describe('the form', () => {
  test.effect('changes the two bounds, and goes back to the weight that follows them', () => {
    const { layer, history, gains } = appOver('/nutrition', weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, HtmlLocator.role('link', { name: 'Modifier la phase' }))
      yield* play.expect(TITLE).toExist()
      assert.strictEqual(play.root.head().title, 'Phase de poids · Health')
      assert.deepStrictEqual(drawn(play, Locator.tag('main')), [
        'Phase de poids',
        'Modifier la phase du plan',
        'Prise de poids',
        'Variation prévue en kg par semaine',
        'Minimum',
        'Maximum',
        'La tendance sera comparée à cet intervalle.',
        '‹check› Enregistrer',
        '‹arrow-left› Annuler',
      ])
      yield* play.expect(MIN).toHaveValue('0,15')
      yield* play.expect(MAX).toHaveValue('0,25')
      yield* play.type(MAX, '0,3')
      yield* play.submit(MAX)
      yield* play.expect(title('Poids')).toExist()
      yield* play
        .expect(Locator.className('weight-plan'))
        .toHaveText(/Intervalle du plan · \+0,15 à \+0,3 kg par semaine/u)
      assert.deepStrictEqual(gains, [{ min: 0.15, max: 0.3 }])
      // In its place
      assert.deepStrictEqual(history.entries(), ['/nutrition', '/nutrition'])
    }).pipe(over(layer))
  })

  test.effect.each([
    { of: 'no least', field: MIN, typed: '', right: '0,1' },
    { of: 'under the least', field: MAX, typed: '0,1', right: '0,2' },
  ])('says which bound to look at, and gives it the focus: $of', ({ field, typed, right }) => {
    const { layer, gains } = appOver(PHASE, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(field, typed)
      yield* play.submit(MIN)
      yield* play.expect(alert).toHaveText('Vérifie les deux bornes de la phase.')
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveAttribute('aria-invalid', 'true')
      yield* play.expect(Locator.attr('aria-invalid')).toHaveCount(1)
      assert.deepStrictEqual(gains, [])
      yield* play.type(field, right)
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('sends nothing of bounds left as they were, and goes back', () => {
    const { layer, history, gains } = appOver('/settings', weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate('/nutrition')
      yield* router.navigate(PHASE)
      // Written another way, the same
      yield* play.type(MIN, '0.150')
      yield* play.submit(MIN)
      yield* play.expect(title('Poids')).toExist()
      assert.deepStrictEqual(gains, [])
      assert.strictEqual(history.index(), 1)
    }).pipe(over(layer))
  })

  test.effect('holds the form until the next page shows: one press, one call', () => {
    const { layer, server, gains } = appOver(PHASE, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(MAX, '0,3')
      server.write = '3 seconds'
      server.read = '5 seconds'
      yield* play.submit(MAX)
      for (const passed of ['4 seconds', '3 seconds'] as const) {
        yield* play.expect(MAX).toHaveAttribute('readonly', '')
        yield* play.expect(SAVE).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(CANCEL).toHaveAttribute('aria-disabled', 'true')
        yield* play.type(MAX, '0,4')
        yield* play.submit(MAX)
        yield* play.click(CANCEL)
        yield* play.expect(MAX).toHaveValue('0,3')
        yield* TestClock.adjust(passed)
      }
      yield* TestClock.adjust('10 seconds')
      yield* play.expect(title('Poids')).toExist()
      assert.deepStrictEqual(gains, [{ min: 0.15, max: 0.3 }])
    }).pipe(over(layer))
  })

  test.effect('keeps what was typed when it is refused, said until the next key', () => {
    const { layer } = appOver(
      PHASE,
      weightOf({}, { SetGain: () => Effect.fail(new Refused({ status: 500, message: 'boom' })) })
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(MAX, '0,3')
      yield* play.submit(MAX)
      yield* play.expect(alert).toHaveText('boom')
      yield* play.expect(MAX).toHaveValue('0,3')
      yield* play.expect(MAX).toHaveAttribute('readonly', false)
      yield* play.type(MIN, '0,1')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('keeps what was typed for the way forward, ready to be sent', () => {
    const { layer, history } = appOver('/nutrition', weightOf({}, { SetGain: () => Effect.never }))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(PHASE)
      yield* play.type(MAX, '0,3')
      yield* play.submit(MAX)
      yield* router.back
      yield* play.expect(title('Poids')).toExist()
      history.go(1)
      yield* play.expect(MAX).toHaveValue('0,3')
      yield* play.expect(SAVE).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer))
  })

  test.effect('goes back by « Annuler », nothing sent, else to the weight', () => {
    const { layer, history, gains } = appOver('/nutrition', weightOf())
    const alone = appOver(PHASE, weightOf())
    const leave = Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(MAX, '0,3')
      yield* play.click(CANCEL)
      yield* play.expect(title('Poids')).toExist()
    })
    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        yield* (yield* Router.Router).navigate(PHASE)
        yield* leave
      }).pipe(over(layer))
      assert.strictEqual(history.index(), 0)
      yield* leave.pipe(over(alone.layer))
      assert.deepStrictEqual(alone.history.entries(), ['/nutrition'])
      assert.deepStrictEqual([...gains, ...alone.gains], [])
    })
  })

  test.effect('is not there without a gain under way, that the coach agrees', () => {
    const { layer } = appOver(PHASE, weightOf({ plan: DEFAULT_PLAN }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(TITLE).toExist()
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Aucune prise de poids n’est en cours. Elle se convient avec le coach.')
      yield* play
        .expect(Locator.and(Locator.className('back'), HtmlLocator.role('link', { name: 'Poids' })))
        .toHaveAttribute('href', '/nutrition')
      yield* play.expect(MIN).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('has its title over a weight that does not load', () => {
    const { layer, server } = appOver(PHASE, weightOf())
    server.down = true
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(TITLE).toExist()
      yield* play.expect(alert).toHaveText('Le poids ne se charge pas.')
    }).pipe(over(layer))
  })
})
