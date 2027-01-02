// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Deferred, Effect, Layer, pipe, String as Str } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { LoggedView } from '../../strength/strength.ts'
import { App } from '../app.ts'
import { AppRoute } from '../routes.ts'
import { deviceOf, viewOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { TakeFocus } from './strength-log-page.ts'

// The logbook through the whole app, made up, on Thursday 10 December 2026 (testing.ts)

const LOG = '/renfo/carnet'
const REMOVE = '/renfo/carnet?step=remove'

const LOGGED: ReadonlyArray<LoggedView> = [
  {
    time: '2026-11-28T18:00:00.000Z',
    day: '2026-11-28',
    title: 'Haut du corps',
    minutes: 41,
    source: 'program',
    exercises: [{ name: 'Tirage à la barre', summary: '3 × 10 à 30 kg' }],
    volume_kg: 720,
  },
  {
    time: '2025-11-17T09:30:00.000Z',
    day: '2025-11-17',
    title: 'Bas du corps',
    minutes: null,
    source: 'hevy',
    exercises: [{ name: 'Squat gobelet', summary: '2 × 10 à 12 kg' }],
    volume_kg: 240,
  },
]

// The logbook behind the page: what it holds, and what it was asked
const at = (
  url: string,
  {
    remove = Effect.void,
    takeBack = Effect.void,
    imported = 1043,
    confirm = true,
  }: {
    // Before it is done: a refusal leaves it undone
    readonly remove?: Effect.Effect<void, Refused>
    readonly takeBack?: Effect.Effect<void, Refused>
    readonly imported?: number
    readonly confirm?: boolean
  } = {}
) => {
  const { device, layer } = deviceOf({ confirm })
  const book = { logged: LOGGED, imported, reads: 0, asked: [] as Array<string | number> }
  const history = Router.memoryHistory(url)
  return {
    book,
    device,
    history,
    layer: Layer.mergeAll(
      layer,
      Router.memory({ routes: AppRoute, history }),
      apiOf({
        Settings: () =>
          Effect.succeed({ theme: 'refuge' as const, features: ['strength' as const] }),
        Strength: ({ variant }) =>
          Effect.sync(() => {
            book.reads += 1
            return viewOf(variant, { logged: book.logged, imported: book.imported })
          }),
        StrengthDelete: ({ time }) => {
          book.asked.push(time)
          return Effect.andThen(
            remove,
            Effect.sync(() => {
              book.logged = Arr.filter(book.logged, (session) => session.time !== time)
            })
          )
        },
        HevyTakeBack: ({ sessions }) => {
          book.asked.push(sessions)
          return Effect.andThen(
            takeBack,
            Effect.sync(() => {
              book.imported = 0
              book.logged = Arr.filter(book.logged, ({ source }) => source !== 'hevy')
              return sessions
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
  return { play, navigate, back }
})
type Play = Effect.Success<typeof opened>['play']

const title = HtmlLocator.role('heading', { name: 'Carnet', level: 1 })
const question = (words: string) => HtmlLocator.role('heading', { name: words, level: 2 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const bin = (day: string) => button(`Supprimer la séance du ${day}`)
const rowsIn = ({ root }: Play) =>
  pipe(
    root.all(Locator.className('gym-session')),
    Arr.map((row) => Str.replaceAll(Locator.textOf(row), /\s/gu, ' '))
  )
const alert = HtmlLocator.role('alert')
const block = Locator.className('gym-refused')
const said = Locator.className('status')

const MINE = 'Haut du corps28 novembre · 1 exercice41 min · 720 kg soulevés'
const gone = Effect.fail(
  new Refused({ status: 400, message: 'Cette séance n’est plus dans le carnet.' })
)
const changed = Effect.fail(
  new Refused({
    status: 400,
    message: 'L’import a changé entre-temps. Vérifie le nombre de séances.',
  })
)
const unknown = Effect.fail(new Refused({ status: 500, message: 'An error has occurred' }))

describe('the logbook', () => {
  test.effect('has what was done of each session, with what is known of it', () => {
    const { layer } = at(LOG)
    return Effect.gen(function* () {
      const { play } = yield* opened
      assert.deepStrictEqual(rowsIn(play), [
        `${MINE}Tirage à la barre 3 × 10 à 30 kg`,
        'Bas du corps17 novembre 2025 · Hevy240 kg soulevésSquat gobelet 2 × 10 à 12 kg',
      ])
      yield* play
        .expect(Locator.inside(Locator.className('gym-rule'), Locator.className('dose-text')))
        .toHaveText('1 043 séances viennent de Hevy.')
      yield* play.expect(link('Importer depuis Hevy')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('a session goes once asked, every bin held meanwhile', () => {
    const answered = Deferred.makeUnsafe<undefined>()
    const { layer, book, device } = at(LOG, { remove: Deferred.await(answered) })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(bin('sam. 28 nov.'))
      assert.deepStrictEqual(device.questions, ['Supprimer cette séance du carnet ?'])
      for (const control of [bin('sam. 28 nov.'), bin('lun. 17 nov.')]) {
        yield* play.expect(control).toHaveAttribute('aria-disabled', 'true')
      }
      yield* play.expect(link('Retirer les séances de Hevy')).toHaveAttribute('href', false)
      yield* play.click(bin('lun. 17 nov.'))
      yield* Deferred.succeed(answered, undefined)
      yield* play.expect(bin('sam. 28 nov.')).toBeAbsent()
      yield* play.expect(bin('lun. 17 nov.')).toHaveAttribute('aria-disabled', false)
      assert.deepStrictEqual(book.asked, ['2026-11-28T18:00:00.000Z'])
    }).pipe(over(layer))
  })

  test.effect('a session stays when the answer is no', () => {
    const { layer, book } = at(LOG, { confirm: false })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(bin('sam. 28 nov.'))
      yield* play.expect(bin('sam. 28 nov.')).toHaveAttribute('aria-disabled', false)
      assert.deepStrictEqual(book.asked, [])
    }).pipe(over(layer))
  })

  test.effect('one taken out meanwhile is named under the others, and takes the focus', () => {
    const world = at(LOG, {
      remove: Effect.suspend(() => {
        world.book.logged = Arr.drop(LOGGED, 1)
        return gone
      }),
    })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(bin('sam. 28 nov.'))
      yield* play.expect(bin('sam. 28 nov.')).toBeAbsent()
      yield* play
        .expect(block)
        .toHaveText('Haut du corps · 28 novembreCette séance n’est plus dans le carnet.')
      yield* play.expectMount(block, TakeFocus())
      // It goes with the next thing done
      yield* play.click(bin('lun. 17 nov.'))
      yield* play.expect(bin('lun. 17 nov.')).toExist()
      assert.strictEqual(world.book.asked.length, 2)
    }).pipe(over(world.layer))
  })

  test.effect('no answer is not a no: the logbook is looked at, nothing is sent again', () => {
    const { layer, book } = at(LOG, { remove: unknown })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(bin('sam. 28 nov.'))
      yield* play
        .expect(alert)
        .toHaveText('Suppression non confirmée.Vérifie le carnet avant de réessayer.')
      yield* play
        .expect(Locator.inside(Locator.tag('main'), Locator.className('kicker')))
        .toHaveText('Haut du corps · 28 novembre')
      yield* play.expect(title).toBeFocused()
      const { reads } = book
      book.logged = Arr.drop(LOGGED, 1)
      yield* play.click(button('Vérifier le carnet'))
      yield* play.expect(title).toBeFocused()
      yield* play.expect(alert).toBeAbsent()
      assert.strictEqual(rowsIn(play).length, 1)
      assert.isAbove(book.reads, reads)
      assert.strictEqual(book.asked.length, 1)
    }).pipe(over(layer))
  })
})

describe('the sessions of Hevy', () => {
  const TAKE_BACK = 'Retirer les 1 043 séances'

  test.effect('go after a question, which leaves no address behind', () => {
    const { layer, book, history } = at('/renfo')
    return Effect.gen(function* () {
      const { play, navigate } = yield* opened
      yield* navigate(LOG)
      yield* play.expect(title).toExist()
      yield* navigate(REMOVE)
      yield* play.expect(question('Retirer les 1 043 séances importées de Hevy ?')).toExist()
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* play.click(button('Annuler'))
      yield* play.expect(link('Retirer les séances de Hevy')).toBeFocused()
      yield* navigate(REMOVE)
      yield* play.expect(button(TAKE_BACK)).toExist()
      yield* play.click(button(TAKE_BACK))
      yield* play.expect(said).toHaveText('1 043 séances de Hevy retirées.')
      yield* play.expect(title).toBeFocused()
      yield* play.expect(link('Importer depuis Hevy')).toHaveAttribute('href', '/renfo/hevy')
      assert.deepStrictEqual(book.asked, [1043])
      assert.deepStrictEqual(history.entries(), ['/renfo', LOG, LOG])
      // Another look at it has nothing to say
      yield* navigate('/renfo')
      yield* play.expect(title).toBeAbsent()
      yield* navigate(LOG)
      yield* play.expect(title).toExist()
      yield* play.expect(said).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('are asked again under their new number, or not at all', () => {
    const world = at(REMOVE, {
      takeBack: Effect.suspend(() => {
        world.book.imported = world.book.imported === 1043 ? 1 : 0
        return changed
      }),
    })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(button(TAKE_BACK))
      yield* play.expect(question('Retirer la séance importée de Hevy ?')).toExist()
      yield* play
        .expect(alert)
        .toHaveText('L’import a changé entre-temps. Vérifie le nombre de séances.')
      yield* play.expect(button('Annuler')).toBeFocused()
      // None is left: the logbook says why, without a name
      yield* play.click(button('Retirer la séance'))
      yield* play.expect(button('Annuler')).toBeAbsent()
      yield* play
        .expect(block)
        .toHaveText('L’import a changé entre-temps. Vérifie le nombre de séances.')
      yield* play.expectMount(block, TakeFocus())
      assert.deepStrictEqual(world.book.asked, [1043, 1])
    }).pipe(over(world.layer))
  })

  test.effect.each(['the button', 'Back'] as const)(
    'without an answer, %s looks at the logbook',
    (way) => {
      const { layer, book, history } = at(LOG, { takeBack: unknown })
      return Effect.gen(function* () {
        const { play, navigate, back } = yield* opened
        yield* navigate(REMOVE)
        yield* play.expect(button(TAKE_BACK)).toExist()
        yield* play.click(button(TAKE_BACK))
        yield* play
          .expect(alert)
          .toHaveText('Retrait non confirmé.Vérifie le carnet avant de réessayer.')
        yield* play.expect(title).toBeFocused()
        yield* play.expect(button(TAKE_BACK)).toBeAbsent()
        const { reads } = book
        yield* way === 'Back' ? back : play.click(button('Vérifier le carnet'))
        yield* play.expect(alert).toBeAbsent()
        yield* play.expect(title).toBeFocused()
        yield* play.expect(link('Retirer les séances de Hevy')).toExist()
        assert.strictEqual(history.entries()[history.index()], LOG)
        assert.isAbove(book.reads, reads)
        assert.deepStrictEqual(book.asked, [1043])
      }).pipe(over(layer))
    }
  )
})
