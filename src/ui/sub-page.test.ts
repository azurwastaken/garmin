// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Result } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../test/over.ts'
import { Refused } from '../api/rpcs.ts'
import { codeTyped } from '../food/code.ts'

import { appOver, diaryOf, OATS, opened, TODAY, YESTERDAY, YOGHURT } from './food/testing.ts'
import { LATEST, weightOf } from './nutrition/testing.ts'
import { drawn } from './testing.ts'

// What holds of every page opened from another, over each of them: one title, and a form that waits for
// its answer, then goes on (leave.ts) or says why it is refused

type Play = Effect.Success<typeof opened>
type Calls = NonNullable<Parameters<typeof diaryOf>[2]>

const button = (name: string) => HtmlLocator.role('button', { name })
const field = (name: string) => HtmlLocator.label(name)
const alert = HtmlLocator.role('alert')
const AMOUNT = field('Quantité mangée (g)')
const DIGITS = field('Chiffres sous les barres')
const page = Locator.tag('main')

const CODE = Result.getOrThrow(codeTyped('2012345678903'))
const PRODUCT = {
  code: CODE,
  name: 'Yaourt nature',
  unit: 'g' as const,
  nutrients: { kcal: 62, protein_g: 4.1, carb_g: 4.7, fat_g: 3 },
}
const EDIT = `/repas/${TODAY}/aliment/${encodeURIComponent(OATS.id)}`
const AGAIN = `/repas/${YESTERDAY}/refaire/breakfast`
const SCAN = '/repas/code'
const PHASE = '/nutrition/phase'
const PROTEINS = '/nutrition/proteines'
const LIST = '/nutrition/mensurations'
const SHEET = `${LIST}/noter`
const PART = `${LIST}/waist`

const diary = (calls: Calls) =>
  diaryOf([OATS, YOGHURT], {}, { FindProduct: () => Effect.succeed(PRODUCT), ...calls })
const weight = (calls: Calls) => weightOf({ sheets: [LATEST] }, calls)

// Each form: how it is filled, then sent, the call it makes, how many figures it asks for, and where it goes
// once answered
const FORMS = [
  {
    of: 'a food put right',
    url: EDIT,
    server: diary,
    fill: (play: Play) => play.type(AMOUNT, '60'),
    send: button('Enregistrer'),
    call: 'EditFood',
    figures: 5,
    to: '/repas?said=edited',
  },
  {
    of: 'a meal copied',
    url: AGAIN,
    server: diary,
    fill: () => Effect.void,
    send: button('Refaire ce repas'),
    call: 'RepeatMeal',
    figures: 0,
    to: '/repas?said=repeated&meal=breakfast',
  },
  {
    of: 'a product added',
    // A past day, whose meal is asked
    url: `${SCAN}?day=${YESTERDAY}`,
    server: diary,
    fill: (play: Play) =>
      Effect.gen(function* () {
        yield* play.type(DIGITS, CODE)
        yield* play.submit(DIGITS)
        yield* play.click(HtmlLocator.role('radio', { name: 'Déjeuner' }))
        yield* play.type(AMOUNT, '125')
      }),
    send: button('Ajouter au repas'),
    call: 'LogFood',
    figures: 5,
    to: `/repas?day=${YESTERDAY}&said=added`,
  },
  {
    of: 'the bounds of a gain',
    url: PHASE,
    server: weight,
    fill: (play: Play) => play.type(field('Maximum'), '0,3'),
    send: button('Enregistrer'),
    call: 'SetGain',
    figures: 2,
    to: '/nutrition',
  },
  {
    of: 'a sheet saved',
    url: SHEET,
    server: weight,
    fill: (play: Play) => play.type(field('Taille'), '76'),
    send: button('Enregistrer'),
    call: 'SaveMeasurements',
    figures: 8,
    to: `${LIST}?said=saved`,
  },
  {
    of: 'a sheet erased',
    url: SHEET,
    server: weight,
    fill: (play: Play) => play.click(button('Effacer les mesures du 28 décembre')),
    send: button('Effacer les 8 mesures'),
    call: 'EraseMeasurements',
    figures: 0,
    to: `${LIST}?day=${LATEST.day}&said=erased`,
  },
] as const

// Another page, whose data never come: the form stays on screen a second (PATIENCE of app.ts)
const ELSEWHERE = '/activities'
const slow: Calls = { Activities: () => Effect.never }

// Each of what is found there, one after the other
const eachOf = (play: Play, found: Locator.Locator) =>
  Arr.map(play.root.all(found), (_, index) =>
    Locator.make(`${found.description}, number ${index}`, (root) =>
      Arr.take(Arr.drop(found.all(root), index), 1)
    )
  )

describe('a form', () => {
  test.effect.each(FORMS)(
    'on its way is sent once, and changes nothing whatever is pressed or typed on its page: $of',
    ({ url, server, fill, send, call }) => {
      let calls = 0
      const { layer, history } = appOver(
        url,
        server({
          [call]: () =>
            Effect.suspend(() => {
              calls += 1
              return Effect.never
            }),
        })
      )
      const radio = Locator.attr('type', 'radio')
      // The one chosen has no press of its own
      const unchosen = Locator.make('a radio not chosen', (root) =>
        Arr.filter(radio.all(root), ({ props }) => props?.['checked'] === false)
      )
      const fields = Locator.and(Locator.tag('input'), Locator.not(radio))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        yield* play.click(send)
        const was = drawn(play, page)
        const buttons = eachOf(play, Locator.inside(page, Locator.tag('button')))
        for (const control of [...buttons, ...eachOf(play, Locator.inside(page, unchosen))]) {
          yield* play.click(control)
        }
        for (const control of eachOf(play, Locator.inside(page, fields))) {
          yield* play.type(control, '1')
        }
        assert.deepStrictEqual(drawn(play, page), was)
        assert.strictEqual(calls, 1)
        assert.deepStrictEqual(history.entries(), [url])
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    'answered on the way elsewhere moves nobody, and goes on if Back comes before that page: $of',
    ({ url, server, fill, send, to }) => {
      const given = server(slow)
      const { layer, history } = appOver(url, given)
      const at = () => history.entries()[history.index()]
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        given.server.write = '200 millis'
        yield* fill(play)
        yield* play.click(send)
        yield* router.navigate(ELSEWHERE)
        yield* TestClock.adjust('400 millis')
        yield* play.expect(send).toHaveAttribute('aria-disabled', 'true')
        assert.strictEqual(at(), ELSEWHERE)
        yield* router.back
        yield* play.expect(send).toBeAbsent()
        assert.strictEqual(at(), to)
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    'refused, it says why and is sent again by the next press, the focus on it: $of',
    ({ url, server, fill, send, call }) => {
      let calls = 0
      const { layer } = appOver(
        url,
        server({
          [call]: () =>
            Effect.suspend(() => {
              calls += 1
              return calls === 1
                ? Effect.fail(new Refused({ status: 500, message: 'boom' }))
                : Effect.never
            }),
        })
      )
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        yield* play.expect(alert).toBeAbsent()
        yield* play.click(send)
        yield* play.expect(alert).toHaveText('boom')
        yield* play.expect(send).toBeFocused()
        yield* play.click(send)
        yield* play.expect(alert).toBeAbsent()
        yield* play.expect(send).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(send).toBeFocused()
        assert.strictEqual(calls, 2)
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    'is left as it was by Back before another page shows, to be sent: $of',
    ({ url, server, fill, send, to }) => {
      const { layer, history } = appOver(url, server(slow))
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* fill(play)
        yield* router.navigate(ELSEWHERE)
        yield* TestClock.adjust('400 millis')
        yield* router.back
        yield* TestClock.adjust('5 seconds')
        yield* play.click(send)
        yield* play.expect(send).toBeAbsent()
        // What was typed went with it: a form left as it was goes back, and says nothing
        assert.strictEqual(history.entries()[history.index()], to)
      }).pipe(over(layer))
    }
  )
})

test.effect.each(FORMS)(
  '« Annuler » of a form sends nothing: $of',
  ({ url, server, fill, call }) => {
    let calls = 0
    const { layer } = appOver(
      url,
      server({
        [call]: () =>
          Effect.suspend(() => {
            calls += 1
            return Effect.never
          }),
      })
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* fill(play)
      yield* play.click(button('Annuler'))
      assert.strictEqual(calls, 0)
    }).pipe(over(layer))
  }
)

describe('a form of figures', () => {
  const form = Locator.inside(page, Locator.tag('form'))
  // All but a date's
  const figures = Locator.inside(form, Locator.and(Locator.tag('input'), Locator.attr('inputmode')))

  test.effect.each(Arr.filter(FORMS, ({ figures: count }) => count > 0))(
    'asks for numbers alone, and says itself what is wrong with them: $of',
    ({ url, server, fill, figures: count }) => {
      const { layer } = appOver(url, server({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        yield* play.expect(figures).toHaveCount(count)
        for (const one of play.root.all(figures)) {
          assert.deepInclude(one.attrs, { inputmode: 'decimal', autocomplete: 'off' })
        }
        // Without it, the browser would stop the press before the form is heard
        yield* play.expect(form).toHaveAttribute('novalidate', '')
      }).pipe(over(layer))
    }
  )
})

describe('a page', () => {
  const title = Locator.tag('h1')

  test.effect.each([
    { url: EDIT, server: diary, under: 'Repas' },
    { url: AGAIN, server: diary, under: 'Repas' },
    { url: SCAN, server: diary, under: 'Repas' },
    { url: PHASE, server: weight, under: 'Poids' },
    { url: PROTEINS, server: weight, under: 'Poids' },
    { url: LIST, server: weight, under: 'Poids' },
    { url: SHEET, server: weight, under: 'Poids' },
    { url: PART, server: weight, under: 'Poids' },
  ])('lights the one it is under among its place’s: $url', ({ url, server, under }) => {
    const { layer } = appOver(url, server({}))
    const lit = Locator.inside(Locator.className('strip'), Locator.attr('aria-current', 'true'))
    return Effect.gen(function* () {
      const play = yield* opened
      assert.deepStrictEqual(drawn(play, lit), [under])
    }).pipe(over(layer))
  })

  const DIARY = { server: diary, failed: 'Le journal des repas ne se charge pas.' }
  const MEASURES = { server: weight, failed: 'Les mensurations ne se chargent pas.' }
  const PAGES = [
    { url: EDIT, name: 'Corriger un aliment', ...DIARY },
    { url: AGAIN, name: 'Petit-déjeuner', ...DIARY },
    { url: PHASE, name: 'Phase de poids', server: weight, failed: 'Le poids ne se charge pas.' },
    {
      url: PROTEINS,
      name: 'Protéines',
      server: weight,
      failed: 'Les protéines ne se chargent pas.',
    },
    { url: LIST, name: 'Mensurations', ...MEASURES },
    { url: SHEET, name: 'Noter les mesures', ...MEASURES },
    { url: PART, name: 'Taille', ...MEASURES },
  ]

  test.effect.each(PAGES)(
    'has one title, the tab’s too, over what says it waits for its data, then over them: $url',
    ({ url, name, server }) => {
      const given = server({})
      given.server.read = '5 seconds'
      const { layer } = appOver(url, given)
      return Effect.gen(function* () {
        const play = yield* opened
        assert.deepStrictEqual(drawn(play, page), [name, 'Chargement…'])
        assert.strictEqual(play.root.head().title, `${name} · Health`)
        yield* TestClock.adjust('5 seconds')
        yield* play.expect(Locator.text('Chargement…')).toBeAbsent()
        assert.deepStrictEqual(drawn(play, title), [name])
      }).pipe(over(layer))
    }
  )

  test.effect.each(PAGES)(
    'says under its title that its data do not load: $url',
    ({ url, name, server, failed }) => {
      const given = server({})
      given.server.down = true
      const { layer } = appOver(url, given)
      return Effect.gen(function* () {
        const play = yield* opened
        assert.deepStrictEqual(drawn(play, page), [name, failed])
        yield* play.expect(alert).toHaveText(failed)
      }).pipe(over(layer))
    }
  )
})
