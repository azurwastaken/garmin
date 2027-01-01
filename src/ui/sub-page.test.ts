// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Result } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../test/over.ts'
import { instantOf } from '../caffeine/intake.ts'
import { codeTyped } from '../food/code.ts'

import { appOver, diaryOf, OATS, opened, TODAY, YESTERDAY, YOGHURT } from './food/testing.ts'
import { LAKE, TODAY as SEASONS_TODAY, WINTER } from './game/testing-seasons.ts'
import { seasonsOf } from './game/testing-server.ts'
import { BEFORE, LATEST, weightOf } from './nutrition/testing.ts'
import { AppRoute, seasonHref } from './routes.ts'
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
const SAVE = button('Enregistrer')
const CANCEL = button('Annuler')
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
const weight = (calls: Calls) => weightOf({ sheets: [LATEST, BEFORE] }, calls)

// A made-up server, and how the form over it is filled
const filled =
  <Server>(
    server: (calls: Calls) => Server,
    fill: (play: Play, given: Server) => ReturnType<Play['type']>
  ) =>
  (calls: Calls) => {
    const given = server(calls)
    return { ...given, fill: (play: Play) => fill(play, given) }
  }

// Each form: how it is filled, then sent, how many figures it asks for, and where it goes once answered
const FORMS = [
  {
    of: 'a food put right',
    url: EDIT,
    server: filled(diary, (play) => play.type(AMOUNT, '60')),
    send: SAVE,
    figures: 5,
    to: '/repas?said=edited',
  },
  {
    of: 'a food changed in another window',
    url: EDIT,
    server: filled(diary, (play, { server }) =>
      Effect.gen(function* () {
        yield* play.type(AMOUNT, '60')
        server.rows = [{ ...OATS, amount: 80, kcal: 304 }, YOGHURT]
        yield* play.click(SAVE)
        yield* play.type(AMOUNT, '70')
      })
    ),
    send: SAVE,
    figures: 5,
    to: '/repas?said=edited',
  },
  {
    of: 'a meal copied',
    url: AGAIN,
    server: filled(diary, () => Effect.void),
    send: button('Refaire ce repas'),
    figures: 0,
    to: '/repas?said=repeated&meal=breakfast',
  },
  {
    of: 'a product added',
    // A past day, whose meal is asked
    url: `${SCAN}?day=${YESTERDAY}`,
    server: filled(diary, (play) =>
      Effect.gen(function* () {
        yield* play.type(DIGITS, CODE)
        yield* play.submit(DIGITS)
        yield* play.click(HtmlLocator.role('radio', { name: 'Déjeuner' }))
        yield* play.type(AMOUNT, '125')
      })
    ),
    send: button('Ajouter au repas'),
    figures: 5,
    to: `/repas?day=${YESTERDAY}&said=added`,
  },
  {
    of: 'the bounds of a gain',
    url: PHASE,
    server: filled(weight, (play) =>
      Effect.gen(function* () {
        yield* play.type(field('Minimum'), '0,1')
        yield* play.type(field('Maximum'), '0,3')
      })
    ),
    send: SAVE,
    figures: 2,
    to: '/nutrition',
  },
  {
    of: 'a sheet saved',
    url: SHEET,
    server: filled(weight, (play) =>
      Effect.gen(function* () {
        yield* play.type(field('Jour'), BEFORE.day)
        yield* play.type(field('Taille'), '76')
      })
    ),
    send: SAVE,
    figures: 8,
    to: `${LIST}?said=saved`,
  },
] as const

// What a form asks in its place, before it erases: « Annuler » gives the form back
const QUESTIONS = [
  {
    of: 'a sheet erased',
    url: SHEET,
    server: filled(weight, (play) => play.click(button('Effacer les mesures du 28 décembre'))),
    send: button('Effacer les 8 mesures'),
    to: `${LIST}?day=${LATEST.day}&said=erased`,
  },
  {
    of: 'a sheet changed in another window, erased',
    url: SHEET,
    server: filled(weight, (play, { server }) =>
      Effect.gen(function* () {
        yield* play.click(button('Effacer les mesures du 28 décembre'))
        server.sheets = [{ day: LATEST.day, waist: 76, hips: 95 }, BEFORE]
        yield* play.click(button('Effacer les 8 mesures'))
      })
    ),
    send: button('Effacer les 2 mesures'),
    to: `${LIST}?day=${LATEST.day}&said=erased`,
  },
] as const
const SENT = [...FORMS, ...QUESTIONS]

// The form of a season, and what it asks under it before it deletes
const SEASONS = [
  {
    of: 'a season created',
    url: AppRoute.Season.href(),
    server: filled(seasonsOf, (play) => play.type(field('Nom'), 'Un bel automne')),
    send: button('Créer la saison'),
    to: seasonHref(instantOf(Date.parse(`${SEASONS_TODAY}T09:00:00.000Z`)), 'created'),
  },
  {
    of: 'a season changed',
    url: AppRoute.Season.href({ search: { id: WINTER.id } }),
    server: filled(seasonsOf, (play) => play.type(field('Nom'), 'Grand hiver')),
    send: SAVE,
    to: '/progression?said=changed',
  },
  {
    of: 'a season deleted',
    url: AppRoute.Season.href({ search: { id: LAKE.id } }),
    server: filled(seasonsOf, (play) => play.click(button('Supprimer la saison'))),
    send: Locator.inside(Locator.className('season-kill'), button('Supprimer la saison')),
    to: '/progression?said=deleted',
  },
] as const
const DONE = [...SENT, ...SEASONS]

// Another page, whose data never come: the form stays on screen a second (PATIENCE of app.ts)
const ELSEWHERE = '/activities'
const slow: Calls = { Activities: () => Effect.never }

// What the page shows, but what is wrong with what was sent
const wrong = Locator.and(alert, Locator.className('error'))
const shown = (play: Play) => {
  const said = drawn(play, wrong)
  return Arr.filter(drawn(play, page), (line) => !Arr.contains(said, line))
}

// A button that is not held
const ready = (at: Locator.Locator) =>
  Locator.and(at, Locator.not(Locator.attr('aria-disabled', 'true')))

// Each of what is found there, one after the other
const eachOf = (play: Play, found: Locator.Locator) =>
  Arr.map(play.root.all(found), (_, index) =>
    Locator.make(`${found.description}, number ${index}`, (root) =>
      Arr.take(Arr.drop(found.all(root), index), 1)
    )
  )

describe('a form', () => {
  test.effect.each(SENT)(
    'on its way is sent once, and changes nothing whatever is pressed or typed on its page: $of',
    ({ url, server: of, send }) => {
      const { layer, history, server, fill } = appOver(url, of({}))
      const radio = Locator.attr('type', 'radio')
      // The one chosen has no press of its own
      const unchosen = Locator.make('a radio not chosen', (root) =>
        Arr.filter(radio.all(root), ({ props }) => props?.['checked'] === false)
      )
      const fields = Locator.and(Locator.tag('input'), Locator.not(radio))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        const was = drawn(play, page)
        const { writes } = server
        server.write = '1 hour'
        yield* play.click(send)
        assert.deepStrictEqual(drawn(play, page), was)
        const buttons = eachOf(play, Locator.inside(page, Locator.tag('button')))
        for (const control of [...buttons, ...eachOf(play, Locator.inside(page, unchosen))]) {
          yield* play.expect(control).toHaveAttribute('aria-disabled', 'true')
          yield* play.click(control)
        }
        for (const control of eachOf(play, Locator.inside(page, fields))) {
          yield* play.expect(control).toHaveAttribute('readonly', '')
          yield* play.type(control, '1')
        }
        assert.deepStrictEqual(drawn(play, page), was)
        assert.strictEqual(server.writes, writes + 1)
        assert.deepStrictEqual(history.entries(), [url])
      }).pipe(over(layer))
    }
  )

  test.effect.each(SENT)(
    'answered, stays as it was until the next page shows, pressed again in vain: $of',
    ({ url, server: of, send, to }) => {
      const { layer, history, server, fill } = appOver(url, of({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        const was = drawn(play, page)
        const { writes } = server
        server.write = '1 second'
        // Longer than a form, then a page, waits for its data
        server.read = '1 minute'
        yield* play.click(send)
        for (const _ of Arr.range(1, 30)) {
          if (Arr.isReadonlyArrayNonEmpty(play.root.all(send))) {
            assert.deepStrictEqual(drawn(play, page), was)
            yield* play.expect(send).toHaveAttribute('aria-disabled', 'true')
            yield* play.click(send)
          }
          yield* TestClock.adjust('500 millis')
        }
        yield* play.expect(send).toBeAbsent()
        assert.strictEqual(server.writes, writes + 1)
        assert.deepStrictEqual(history.entries(), [to])
      }).pipe(over(layer))
    }
  )

  test.effect.each(DONE)(
    'answered on the way elsewhere moves nobody, and goes on if Back comes before that page: $of',
    ({ url, server: of, send, to }) => {
      const { layer, history, server, fill } = appOver(url, of(slow))
      const at = () => history.entries()[history.index()]
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* fill(play)
        server.write = '200 millis'
        yield* play.click(send)
        yield* router.navigate(ELSEWHERE)
        yield* TestClock.adjust('400 millis')
        // Held, or gone with the season it deleted
        yield* play.expect(ready(send)).toBeAbsent()
        assert.strictEqual(at(), ELSEWHERE)
        yield* router.back
        yield* play.expect(send).toBeAbsent()
        assert.strictEqual(at(), to)
      }).pipe(over(layer))
    }
  )

  test.effect.each(SENT)(
    'refused, it says why, the rest as it was, and is sent again by the next press: $of',
    ({ url, server: of, send }) => {
      const { layer, server, fill } = appOver(url, of({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        const was = drawn(play, page)
        const { writes } = server
        server.refusal = 'boom'
        yield* play.click(send)
        yield* play.expect(wrong).toHaveText('boom')
        yield* play.expect(send).toBeFocused()
        assert.deepStrictEqual(shown(play), was)
        server.write = '1 hour'
        yield* play.click(send)
        yield* play.expect(send).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(send).toBeFocused()
        assert.deepStrictEqual(drawn(play, page), was)
        assert.strictEqual(server.writes, writes + 2)
      }).pipe(over(layer))
    }
  )

  test.effect.each(DONE)(
    'is left as it was by Back before another page shows, to be sent: $of',
    ({ url, server: of, send, to }) => {
      const { layer, history, fill } = appOver(url, of(slow))
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* fill(play)
        const was = drawn(play, page)
        yield* router.navigate(ELSEWHERE)
        yield* TestClock.adjust('400 millis')
        yield* router.back
        yield* TestClock.adjust('5 seconds')
        assert.deepStrictEqual(drawn(play, page), was)
        yield* play.click(send)
        yield* play.expect(send).toBeAbsent()
        assert.strictEqual(history.entries()[history.index()], to)
      }).pipe(over(layer))
    }
  )

  // What a question asked in the form's place is not: Back gives the form
  test.effect.each(
    Arr.flatMap(
      [
        { when: 'not answered', write: '1 hour', refusal: null },
        { when: 'refused', write: '200 millis', refusal: 'boom' },
      ] as const,
      (way) => Arr.map([...FORMS, ...SEASONS], (form) => ({ ...way, ...form }))
    )
  )(
    'left while it is sent, is come back to as it was, to be sent again, $when: $of',
    ({ write, refusal, url, server: of, send, to }) => {
      const { layer, history, server, fill } = appOver(url, of(slow))
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* fill(play)
        const was = drawn(play, page)
        const { writes } = server
        server.write = write
        server.refusal = refusal
        yield* play.click(send)
        yield* router.navigate(ELSEWHERE)
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(send).toBeAbsent()
        yield* router.back
        yield* play.expect(send).toHaveAttribute('aria-disabled', false)
        assert.deepStrictEqual(drawn(play, page), was)
        server.write = 0
        server.refusal = null
        yield* play.click(send)
        yield* play.expect(send).toBeAbsent()
        assert.strictEqual(server.writes, writes + 2)
        assert.strictEqual(history.entries()[history.index()], to)
      }).pipe(over(layer))
    }
  )

  test.effect.each(FORMS)(
    'left by « Annuler », sends nothing and stays as it was until the next page shows: $of',
    ({ url, server: of, send }) => {
      const { layer, server, fill } = appOver(url, of({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        const was = drawn(play, page)
        const { writes } = server
        // What the page before shows is read again on the way
        yield* TestClock.adjust('2 minutes')
        server.read = '1 minute'
        yield* play.click(CANCEL)
        assert.deepStrictEqual(drawn(play, page), was)
        yield* TestClock.adjust('1 second')
        yield* play.expect(send).toBeAbsent()
        assert.strictEqual(server.writes, writes)
      }).pipe(over(layer))
    }
  )

  test.effect.each(QUESTIONS)(
    'asked before it erases, is given back by « Annuler », nothing sent: $of',
    ({ url, server: of, send }) => {
      const { layer, server, fill } = appOver(url, of({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        const { writes } = server
        yield* play.click(CANCEL)
        yield* play.expect(send).toBeAbsent()
        yield* play.expect(SAVE).toExist()
        assert.strictEqual(server.writes, writes)
      }).pipe(over(layer))
    }
  )
})

describe('a form of figures', () => {
  const ASKED = Arr.filter(FORMS, ({ figures: count }) => count > 0)
  const form = Locator.inside(page, Locator.tag('form'))
  // All but a date's
  const figures = Locator.inside(form, Locator.and(Locator.tag('input'), Locator.attr('inputmode')))

  test.effect.each(ASKED)(
    'asks for numbers alone, and says itself what is wrong with them: $of',
    ({ url, server: of, figures: count }) => {
      const { layer, fill } = appOver(url, of({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        yield* play.expect(figures).toHaveCount(count)
        for (const one of play.root.all(figures)) {
          assert.deepInclude(one.attrs, { inputmode: 'decimal' })
        }
        // Without it, the browser would stop the press before the form is heard
        yield* play.expect(form).toHaveAttribute('novalidate', '')
      }).pipe(over(layer))
    }
  )

  // Back from another site, the browser fills a field in once the page is alive, and tells nobody: the date
  // typed stood over another day's sheet
  test.effect.each(ASKED)(
    'has the browser put nothing back in its fields: $of',
    ({ url, server: of }) => {
      const { layer, fill } = appOver(url, of({}))
      const typed = Locator.and(Locator.tag('input'), Locator.not(Locator.attr('type', 'radio')))
      const refilled = Locator.and(typed, Locator.not(Locator.attr('autocomplete', 'off')))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        yield* play.expect(Locator.inside(form, refilled)).toBeAbsent()
      }).pipe(over(layer))
    }
  )

  test.effect.each(ASKED)(
    'keeps in each field what was typed there, whatever is typed in the others: $of',
    ({ url, server: of }) => {
      const { layer, fill } = appOver(url, of({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        const fields = eachOf(play, figures)
        const typed = Arr.map(fields, (_, index) => String(index + 1))
        for (const [one, value] of Arr.zip(fields, typed)) {
          yield* play.type(one, value)
        }
        assert.deepStrictEqual(
          Arr.map(play.root.all(figures), ({ props }) => props?.['value']),
          typed
        )
      }).pipe(over(layer))
    }
  )

  test.effect.each(ASKED)(
    'wrong, marks the first that is, the rest as it was typed, and is not sent: $of',
    ({ url, server: of, send }) => {
      const { layer, server, fill } = appOver(url, of({}))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* fill(play)
        const fields = eachOf(play, figures)
        for (const one of fields) {
          yield* play.type(one, 'x')
        }
        const was = drawn(play, page)
        const { writes } = server
        yield* play.click(send)
        yield* play.expect(wrong).toExist()
        assert.deepStrictEqual(shown(play), was)
        assert.deepStrictEqual(
          Arr.map(play.root.all(figures), ({ attrs }) => attrs?.['aria-invalid']),
          Arr.map(fields, (_, index) => (index === 0 ? 'true' : undefined))
        )
        assert.strictEqual(server.writes, writes)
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
