// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Deferred, Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { DEFAULT_PROGRAM } from '../../strength/program.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { deviceOf, viewOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

// The number of sessions a week, asked through the whole app of a made-up programme of two

const RENFO = '/renfo'
const FORM = '/renfo/programme'

const at = (url: string, save: Effect.Effect<void, Refused> = Effect.void) => {
  let count = DEFAULT_PROGRAM.sessions_per_week
  const asked: Array<number> = []
  const history = Router.memoryHistory(url)
  return {
    asked,
    history,
    layer: Layer.mergeAll(
      deviceOf().layer,
      Router.memory({ routes: AppRoute, history }),
      apiOf({
        Settings: () =>
          Effect.succeed({ theme: 'refuge' as const, features: ['strength' as const] }),
        Strength: ({ variant }) =>
          Effect.sync(() =>
            viewOf(variant, { program: { ...DEFAULT_PROGRAM, sessions_per_week: count } })
          ),
        StrengthWeekly: ({ sessions }) => {
          asked.push(sessions)
          return Effect.andThen(
            save,
            Effect.sync(() => {
              count = sessions
            })
          )
        },
      })
    ).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const opened = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
  const { navigate, back } = yield* Router.Router
  return { ...play, navigate, back }
})

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const count = Locator.inside(Locator.className('dose-field'), Locator.tag('select'))
const said = Locator.className('renfo-said')
const row = Locator.inside(Locator.className('choices'), Locator.tag('a'))

describe('the sessions of a week', () => {
  test.effect('are asked, and /renfo says so once', () => {
    const { layer, history, asked } = at(RENFO)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(row).toHaveAttribute('href', FORM)
      yield* play.expect(row).toHaveText('Programme2 séances demandées par semaine')

      yield* play.navigate(FORM)
      yield* play.expect(title('Ton programme')).toExist()
      yield* play.expect(count).toHaveValue('2')
      yield* play.expect(count).toHaveText('1 séance2 séances3 séances4 séances5 séances6 séances')
      yield* play.change(count, '1')
      yield* play.click(button('Enregistrer'))
      assert.deepStrictEqual(asked, [1])
      yield* play.expect(title('Renfo')).toExist()
      yield* play.expect(said).toHaveText('Programme mis à jour.')
      yield* play.expect(row).toHaveText('Programme1 séance demandée par semaine')
      // The form gives its place
      assert.deepStrictEqual(history.entries(), [RENFO, '/renfo?said=program'])

      yield* play.navigate('/renfo?variant=maison')
      yield* play.expect(said).toBeAbsent()
      yield* play.back
      yield* play.expect(title('Renfo')).toExist()
      yield* play.expect(said).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('stay as they are when they are not kept, with why', () => {
    const { layer, history, asked } = at(
      RENFO,
      Effect.fail(new Refused({ status: 400, message: 'Le programme ne se lit pas.' }))
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.navigate(FORM)
      yield* play.expect(title('Ton programme')).toExist()
      yield* play.change(count, '5')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Le programme ne se lit pas.')
      yield* play.expect(count).toHaveValue('5')
      // Free again, then left as it was
      yield* play.click(button('Enregistrer'))
      assert.deepStrictEqual(asked, [5, 5])
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Renfo')).toExist()
      yield* play.expect(said).toBeAbsent()
      // Back, nothing added
      assert.deepStrictEqual(history.entries(), [RENFO, FORM])
    }).pipe(over(layer))
  })

  test.effect('are sent once, however long the answer takes', () =>
    Effect.gen(function* () {
      const answer = yield* Deferred.make<undefined>()
      const { layer, asked } = at(FORM, Deferred.await(answer))
      yield* Effect.gen(function* () {
        const play = yield* opened
        yield* play.change(count, '3')
        yield* play.click(button('Enregistrer'))
        yield* play.expect(button('Enregistrer')).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(count).toBeDisabled()
        yield* play.submit(count)
        yield* play.click(button('Annuler'))
        yield* play.expect(title('Ton programme')).toExist()
        assert.deepStrictEqual(asked, [3])
        yield* Deferred.succeed(answer, undefined)
        yield* play.expect(title('Renfo')).toExist()
      }).pipe(over(layer))
    })
  )
})
