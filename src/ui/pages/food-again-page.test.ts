// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import {
  appOver,
  BANANA,
  diaryOf,
  entry,
  follow,
  OATS,
  opened,
  TODAY,
  YESTERDAY,
  YOGHURT,
} from '../food/testing.ts'
import { drawn } from '../testing.ts'

// A past meal copied into today's, through the whole app: what it lists, what becomes of it, its refusals

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const AGAIN = button('Refaire ce repas')
const alert = HtmlLocator.role('alert')
const notice = Locator.className('plate-done')
const PAPER = Locator.className('plate-paper')
const breakfast = HtmlLocator.role('list', { name: 'Petit-déjeuner' })

const ADDRESS = `/repas/${YESTERDAY}/refaire/breakfast`

describe('a past meal', () => {
  test.effect('is listed, then copied into today’s, which says so', () => {
    const { layer, server, repeated, history } = appOver('/repas', diaryOf([YOGHURT, BANANA, OATS]))
    server.meal = 'breakfast'
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* follow(play, link('Reprendre un repas'))
      yield* play.expect(title('Petit-déjeuner')).toExist()
      assert.strictEqual(play.root.head().title, 'Petit-déjeuner · Health')
      assert.deepStrictEqual(drawn(play, Locator.tag('main')), [
        'Petit-déjeuner',
        'Mercredi 9 décembre',
        '‹history› Hier · 8 h 30',
        'Yaourt nature et banane',
        'Yaourt nature 125 g',
        'Banane 100 g',
        'Copier les mêmes quantités dans le petit-déjeuner d’aujourd’hui.',
        '‹repeat-2› Refaire ce repas',
        '‹arrow-left› Annuler',
      ])
      yield* play.submit(AGAIN)
      yield* play.expect(notice).toHaveText('Petit-déjeuner recopié pour aujourd’hui.')
      assert.deepStrictEqual(repeated, [{ day: YESTERDAY, meal: 'breakfast' }])
      yield* play
        .expect(breakfast)
        .toHaveText(/^Flocons d’avoine.*Yaourt nature125\s?g.*Banane100\s?g/u)
      assert.deepStrictEqual(history.entries(), ['/repas', '/repas?said=repeated&meal=breakfast'])
      yield* router.back
      yield* play.expect(title('Repas')).toExist()
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect.each([
    { meal: 'lunch', name: 'Déjeuner', into: 'le déjeuner', said: 'Déjeuner recopié' },
    { meal: 'snack', name: 'Collation', into: 'la collation', said: 'Collation recopiée' },
    { meal: 'dinner', name: 'Dîner', into: 'le dîner', said: 'Dîner recopié' },
  ] as const)('is named as it is said: $name', ({ meal, name, into, said }) => {
    const rice = entry({ day: '2026-12-07', time: '2026-12-07 20:00:00', meal, name: 'Riz' })
    const { layer } = appOver(`/repas/2026-12-07/refaire/${meal}`, diaryOf([rice]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title(name)).toExist()
      yield* play.expect(Locator.className('lead')).toHaveText('Lundi 7 décembre')
      yield* play
        .expect(Locator.inside(PAPER, Locator.className('kicker')))
        .toHaveText('Lundi 7 décembre · 20 h')
      yield* play
        .expect(Locator.inside(PAPER, Locator.className('note')))
        .toHaveText(`Copier les mêmes quantités dans ${into} d’aujourd’hui.`)
      yield* play.submit(AGAIN)
      yield* play.expect(notice).toHaveText(`${said} pour aujourd’hui.`)
    }).pipe(over(layer))
  })

  test.effect('gives its first hour, its names in one sentence, each food its own amount', () => {
    const later = { day: YESTERDAY, time: `${YESTERDAY} 08:45:00` }
    const meal = [
      YOGHURT,
      entry({ ...later, name: 'Pain complet', unit: 'portion', amount: 1.25 }),
      entry({ ...later, name: 'BN chocolat', unit: 'portion', amount: 2 }),
      entry({ ...later, name: 'Café', unit: 'ml', amount: null }),
    ]
    const { layer } = appOver(ADDRESS, diaryOf(meal))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play
        .expect(Locator.inside(PAPER, Locator.className('kicker')))
        .toHaveText('Hier · 8 h 30')
      yield* play
        .expect(Locator.inside(PAPER, Locator.tag('h2')))
        .toHaveText('Yaourt nature, pain complet, BN chocolat et café')
      assert.deepStrictEqual(
        Arr.map(play.root.all(Locator.inside(PAPER, Locator.className('game-stat'))), (line) =>
          Locator.textOf(line)
        ),
        ['Yaourt nature 125 g', 'Pain complet 1,3 portion', 'BN chocolat 2 portions', 'Café –']
      )
    }).pipe(over(layer))
  })
})

describe('a copy refused', () => {
  test.effect('is said there: the foods are in today’s already', () => {
    const { layer, server, repeated } = appOver(ADDRESS, diaryOf([YOGHURT, BANANA]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.submit(AGAIN)
      yield* play.expect(notice).toExist()
      const router = yield* Router.Router
      yield* router.navigate(ADDRESS)
      yield* play.submit(AGAIN)
      yield* play
        .expect(alert)
        .toHaveText('Ces aliments sont déjà notés aujourd’hui pour ce repas.')
      yield* play.expect(AGAIN).toHaveAttribute('aria-disabled', false)
      assert.strictEqual(repeated.length, 2)
      assert.strictEqual(Arr.filter(server.rows, (row) => row.day === TODAY).length, 2)
    }).pipe(over(layer))
  })

  test.effect('is said of its own meal alone', () => {
    const rice = entry({ day: YESTERDAY, meal: 'dinner', name: 'Riz' })
    const { layer } = appOver(
      ADDRESS,
      diaryOf(
        [YOGHURT, rice],
        {},
        { RepeatMeal: () => Effect.fail(new Refused({ status: 500, message: 'boom' })) }
      )
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.submit(AGAIN)
      yield* play.expect(alert).toHaveText('boom')
      yield* (yield* Router.Router).navigate(`/repas/${YESTERDAY}/refaire/dinner`)
      yield* play.expect(title('Dîner')).toExist()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('leaves no meal to copy, its foods deleted in another window', () => {
    const { layer, server, history } = appOver(ADDRESS, diaryOf([YOGHURT]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(AGAIN).toExist()
      server.rows = []
      yield* play.submit(AGAIN)
      yield* play.expect(title('Repas introuvable')).toExist()
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Ce repas n’a plus d’aliment à copier.')
      assert.deepStrictEqual(server.rows, [])
      assert.deepStrictEqual(history.entries(), [ADDRESS])
    }).pipe(over(layer))
  })
})

describe('leaving', () => {
  test.effect('holds both buttons until the next page shows: one press, one call', () => {
    const { layer, server, repeated } = appOver(ADDRESS, diaryOf([YOGHURT]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(AGAIN).toExist()
      server.write = '3 seconds'
      server.read = '5 seconds'
      const isHeld = Effect.gen(function* () {
        yield* play.expect(AGAIN).toHaveAttribute('aria-disabled', 'true')
        yield* play.submit(AGAIN)
        yield* play.click(button('Annuler'))
        yield* play.expect(title('Petit-déjeuner')).toExist()
        assert.strictEqual(repeated.length, 1)
      })
      yield* play.submit(AGAIN)
      yield* isHeld
      // On its way to today's page, which waits for its own data
      yield* TestClock.adjust('3500 millis')
      yield* isHeld
      yield* TestClock.adjust('10 seconds')
      yield* play.expect(notice).toHaveText('Petit-déjeuner recopié pour aujourd’hui.')
    }).pipe(over(layer))
  })

  test.effect('left while it is sent, it is ready to be sent again by the way forward', () => {
    let calls = 0
    const cut = diaryOf(
      [YOGHURT],
      {},
      {
        RepeatMeal: () =>
          Effect.suspend(() => {
            calls += 1
            return calls === 1
              ? Effect.never
              : Effect.fail(new Refused({ status: 500, message: 'boom' }))
          }),
      }
    )
    const { layer, history } = appOver('/repas', cut)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(ADDRESS)
      yield* play.submit(AGAIN)
      yield* play.expect(AGAIN).toHaveAttribute('aria-disabled', 'true')
      yield* router.back
      yield* play.expect(title('Repas')).toExist()
      history.go(1)
      yield* play.expect(AGAIN).toHaveAttribute('aria-disabled', false)
      yield* play.submit(AGAIN)
      yield* play.expect(alert).toHaveText('boom')
    }).pipe(over(layer))
  })

  test.effect('goes back to the page before, else to the meal’s day', () => {
    const { layer, history } = appOver('/repas', diaryOf([YOGHURT]))
    const alone = appOver(ADDRESS, diaryOf([YOGHURT]))
    const leave = Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Repas')).toExist()
      yield* play.expect(notice).toBeAbsent()
    })
    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        yield* (yield* Router.Router).navigate(ADDRESS)
        yield* leave
      }).pipe(over(layer))
      assert.strictEqual(history.index(), 0)
      yield* leave.pipe(over(alone.layer))
      assert.deepStrictEqual(alone.history.entries(), [`/repas?day=${YESTERDAY}`])
    })
  })
})

describe('an address that leads to no meal', () => {
  test.effect.each([
    { of: 'one without a food', url: `/repas/${YESTERDAY}/refaire/dinner` },
    { of: 'today’s own', url: `/repas/${TODAY}/refaire/breakfast` },
    // The server answers a day to come with today's foods
    { of: 'one of a day to come', url: '/repas/2026-12-11/refaire/breakfast' },
  ])('says so, with the way back: $of', ({ url }) => {
    const { layer } = appOver(url, diaryOf([YOGHURT, OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      assert.deepStrictEqual(drawn(play, Locator.tag('main')), [
        '‹chevron-left› Repas',
        'Repas introuvable',
        'Ce repas n’a plus d’aliment à copier.',
      ])
      yield* play
        .expect(Locator.and(Locator.className('back'), link('Repas')))
        .toHaveAttribute('href', '/repas')
    }).pipe(over(layer))
  })

  test.effect('is the app’s own page not found when it is none', () => {
    const { layer } = appOver(`/repas/${YESTERDAY}/refaire/brunch`, diaryOf([YOGHURT]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Page introuvable')).toExist()
    }).pipe(over(layer))
  })
})
