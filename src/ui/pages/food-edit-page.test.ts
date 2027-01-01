// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Deferred, Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import {
  appOver,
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

// A food of the diary put right, through the whole app: its form, what becomes of it, the ways out of it

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const AMOUNT = HtmlLocator.label('Quantité mangée (g)')
const KCAL = HtmlLocator.label('Énergie (kcal)')
const PROTEIN = HtmlLocator.label('Protéines (g)')
const CARB = HtmlLocator.label('Glucides (g)')
const FAT = HtmlLocator.label('Lipides (g)')
const SAVE = button('Enregistrer')
const CANCEL = button('Annuler')
const alert = HtmlLocator.role('alert')
const notice = Locator.className('plate-done')
const MISSING = Locator.text('Il manque')
const TITLE = title('Corriger un aliment')

const addressOf = (id: string, day = TODAY) => `/repas/${day}/aliment/${encodeURIComponent(id)}`
const EDIT = addressOf(OATS.id)

interface Shown {
  readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<Locator.Node> }
}
// The figures a part lists, a line each
const linesOf = ({ root }: Shown, part: Locator.Locator) =>
  Arr.map(root.all(Locator.inside(part, Locator.className('game-stat'))), (line) =>
    Locator.textOf(line)
  )
const PORTION = Locator.className('plate-portion')
const LOST = Locator.className('plate-lost')
const PAGE = Locator.tag('main')

// 80 g of them now, put right in another window
const ELSEWHERE = { ...OATS, amount: 80, kcal: 304, carb_g: 52, protein_g: 9.6, fat_g: 6.4 }

describe('the form', () => {
  test.effect('puts a food right from its day’s list, that says so, its place given there', () => {
    const { layer, history, edited } = appOver('/repas', diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* follow(play, link('Corriger : Flocons d’avoine'))
      yield* play.expect(TITLE).toExist()
      assert.strictEqual(play.root.head().title, 'Corriger un aliment · Health')
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Corriger un aliment',
        'Petit-déjeuner · Aujourd’hui',
        'Flocons d’avoine',
        'Quantité mangée (g) ‹50›',
        // From what 50 g hold
        'Pour 100 g',
        'Énergie (kcal) ‹380›',
        'Protéines (g) ‹12›',
        'Glucides (g) ‹65›',
        'Lipides (g) ‹8›',
        '‹check› Enregistrer',
        '‹arrow-left› Annuler',
        'Pour ta portion',
        'Énergie 190 kcal',
        'Protéines 6 g',
        'Glucides 32,5 g',
        'Lipides 4 g',
        'Les valeurs suivent la quantité mangée.',
      ])
      // The portion's follow the amount, to the tenth
      yield* play.type(AMOUNT, '58')
      assert.deepStrictEqual(linesOf(play, PORTION), [
        'Énergie 220,4 kcal',
        'Protéines 7 g',
        'Glucides 37,7 g',
        'Lipides 4,6 g',
      ])
      // A plain list: read out at each key, it would talk over the typing
      yield* play.expect(Locator.inside(PAGE, HtmlLocator.role('status'))).toBeAbsent()
      yield* play.type(AMOUNT, '60')
      yield* play.submit(AMOUNT)
      yield* play.expect(notice).toHaveText('Aliment corrigé.')
      yield* play
        .expect(HtmlLocator.role('list', { name: 'Petit-déjeuner' }))
        .toHaveText(/^Flocons d’avoine60\s?g228\s?kcal$/u)
      assert.strictEqual(edited.length, 1)
      assert.deepStrictEqual(history.entries(), ['/repas', '/repas?said=edited'])
      // Back never opens the form that is done with
      yield* router.back
      yield* play.expect(title('Repas')).toExist()
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect.each([
    { day: YESTERDAY, meal: 'snack' as const, lead: 'Collation · Hier' },
    { day: '2026-12-07', meal: 'dinner' as const, lead: 'Dîner · Lundi 7 décembre' },
  ])(
    'says the meal and the day of its food, and goes back to them: $lead',
    ({ day, meal, lead }) => {
      const rice = entry({ day, meal, name: 'Riz' })
      const { layer, history } = appOver(addressOf(rice.id, day), diaryOf([rice]))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(Locator.className('lead')).toHaveText(lead)
        yield* play.type(AMOUNT, '120')
        yield* play.submit(AMOUNT)
        yield* play.expect(notice).toHaveText('Aliment corrigé.')
        assert.deepStrictEqual(history.entries(), [`/repas?day=${day}&said=edited`])
      }).pipe(over(layer))
    }
  )

  test.effect.each([
    { unit: 'ml', amount: 200, field: 'Quantité mangée (ml)', basis: 'Pour 100 ml' },
    {
      unit: 'portion',
      amount: 1.5,
      field: 'Quantité mangée (portions)',
      basis: 'Pour une portion',
    },
    { unit: null, amount: null, field: null, basis: 'En tout' },
  ])(
    'asks for the figures of what the food is counted in: $basis',
    ({ unit, amount, field, basis }) => {
      const soup = entry({ name: 'Soupe', unit, amount })
      const { layer } = appOver(addressOf(soup.id), diaryOf([soup]))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(TITLE).toExist()
        const form = Locator.className('plate-form')
        yield* play.expect(Locator.inside(form, Locator.className('kicker'))).toHaveText(basis)
        yield* play
          .expect(Locator.inside(form, Locator.tag('input')))
          .toHaveCount(field === null ? 4 : 5)
        yield* play.expect(Locator.text('Les valeurs suivent')).toHaveCount(field === null ? 0 : 1)
        if (field !== null) {
          yield* play.expect(HtmlLocator.label(field)).toExist()
        }
      }).pipe(over(layer))
    }
  )

  test.effect('keeps unknown what nobody gave, and says what is missing', () => {
    const today = { ...YOGHURT, day: TODAY, id: OATS.id }
    const { layer, server } = appOver(EDIT, diaryOf([today]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(FAT).toHaveValue('')
      assert.strictEqual(linesOf(play, PORTION)[3], 'Lipides – g')
      // A macro may stay so
      yield* play.expect(MISSING).toBeAbsent()
      yield* play.type(AMOUNT, '250')
      yield* play.submit(AMOUNT)
      yield* play.expect(notice).toExist()
      assert.deepStrictEqual(
        Arr.map(server.rows, ({ amount, kcal, fat_g }) => [amount, kcal, fat_g]),
        [[250, 155, null]]
      )
    }).pipe(over(layer))
  })

  test.effect('asks for the energy of a food that has none', () => {
    const unknown = { ...OATS, kcal: null, carb_g: null, protein_g: null, fat_g: null }
    const { layer, edited } = appOver(EDIT, diaryOf([unknown]))
    return Effect.gen(function* () {
      const play = yield* opened
      assert.include(
        drawn(play, PAGE),
        '‹circle-alert› Il manque l’énergie. Recopie les valeurs de l’étiquette.'
      )
      yield* play.type(PROTEIN, '12')
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText('Complète les valeurs à partir de l’étiquette.')
      yield* play.expect(KCAL).toBeFocused()
      assert.deepStrictEqual(edited, [])
    }).pipe(over(layer))
  })

  test.effect.each([
    { of: 'no amount', field: AMOUNT, typed: '', says: 'Précise la quantité mangée.' },
    { of: 'too much', field: AMOUNT, typed: '5001', says: 'La quantité va de 0,1 à 5 000.' },
    {
      of: 'no energy',
      field: KCAL,
      typed: '',
      says: 'Complète les valeurs à partir de l’étiquette.',
    },
    {
      of: 'a macro that is no number',
      field: CARB,
      typed: 'beaucoup',
      says: 'Complète les valeurs à partir de l’étiquette.',
    },
  ])('says what is wrong, its field taking the focus: $of', ({ field, typed, says }) => {
    const { layer, edited } = appOver(EDIT, diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(field, typed)
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText(says)
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveAttribute('aria-invalid', 'true')
      yield* play.expect(Locator.attr('aria-invalid')).toHaveCount(1)
      assert.deepStrictEqual(edited, [])
      // Put right, it is no longer said
      yield* play.type(field, '60')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('a food changed in another window', () => {
  const CHANGED =
    'Cet aliment a changé entre-temps.Voici ses valeurs actuelles. Ta saisie n’a pas été enregistrée.'

  test.effect('is not written over: its values of now, and beside them what was typed', () => {
    const { layer, server, edited, history } = appOver(EDIT, diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(AMOUNT, '60')
      yield* play.type(KCAL, '375')
      yield* play.type(FAT, '7')
      server.rows = [{ ...ELSEWHERE, fat_g: null }]
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText(CHANGED)
      yield* play.expect(alert).toBeFocused()
      yield* play
        .expect(Locator.inside(LOST, Locator.tag('details')))
        .toHaveAttribute('open', false)
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Corriger un aliment',
        'Petit-déjeuner · Aujourd’hui',
        'Flocons d’avoine',
        '‹history›',
        'Cet aliment a changé entre-temps.',
        'Voici ses valeurs actuelles. Ta saisie n’a pas été enregistrée.',
        'Revoir ma saisie',
        'Quantité mangée 60 g',
        'Pour 100 g',
        'Énergie 375 kcal',
        'Protéines 12 g',
        'Glucides 65 g',
        'Lipides 7 g',
        'Quantité mangée (g) ‹80›',
        'Pour 100 g',
        'Énergie (kcal) ‹380›',
        'Protéines (g) ‹12›',
        'Glucides (g) ‹65›',
        'Lipides (g) ‹›',
        '‹check› Enregistrer',
        '‹arrow-left› Annuler',
        'Pour ta portion',
        'Énergie 304 kcal',
        'Protéines 9,6 g',
        'Glucides 52 g',
        'Lipides – g',
        'Les valeurs suivent la quantité mangée.',
      ])
      assert.strictEqual(edited.length, 1)
      assert.deepStrictEqual(history.entries(), [EDIT])
      // Pressed again, it goes over the values read since
      yield* play.type(AMOUNT, '70')
      yield* play.expect(alert).toHaveText(CHANGED)
      yield* play.submit(AMOUNT)
      yield* play.expect(notice).toHaveText('Aliment corrigé.')
      assert.deepStrictEqual(
        Arr.map(server.rows, ({ amount, kcal }) => [amount, kcal]),
        [[70, 266]]
      )
    }).pipe(over(layer))
  })

  test.effect('says it again when it changes again, with what was typed last', () => {
    const { layer, server } = appOver(EDIT, diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(AMOUNT, '60')
      server.rows = [ELSEWHERE]
      yield* play.submit(AMOUNT)
      yield* play.expect(AMOUNT).toHaveValue('80')
      yield* play.type(AMOUNT, '70')
      server.rows = [{ ...ELSEWHERE, amount: 90, kcal: 342 }]
      yield* play.submit(AMOUNT)
      yield* play.expect(AMOUNT).toHaveValue('90')
      yield* play.expect(alert).toBeFocused()
      assert.strictEqual(linesOf(play, LOST)[0], 'Quantité mangée 70 g')
    }).pipe(over(layer))
  })

  test.effect(
    'is told too once the form is come back to: it still goes over what it began with',
    () => {
      const { layer, server, history } = appOver('/repas', diaryOf([OATS]))
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* router.navigate(EDIT)
        yield* play.type(AMOUNT, '60')
        yield* router.back
        yield* play.expect(title('Repas')).toExist()
        server.rows = [ELSEWHERE]
        // Its day is read again on the way
        yield* TestClock.adjust('2 minutes')
        history.go(1)
        yield* play.expect(AMOUNT).toHaveValue('60')
        yield* play.submit(AMOUNT)
        yield* play.expect(alert).toHaveText(CHANGED)
        yield* play.expect(AMOUNT).toHaveValue('80')
        assert.strictEqual(linesOf(play, LOST)[0], 'Quantité mangée 60 g')
        assert.deepStrictEqual(server.rows, [ELSEWHERE])
      }).pipe(over(layer))
    }
  )

  test.effect.each([
    { of: 'portions', unit: 'portion', amount: 1, typed: ['Quantité mangée 2 portions'] },
    { of: 'whole', unit: null, amount: null, typed: [] },
  ])(
    'gives what was typed as the food is counted, what was left unknown too: $of',
    ({ unit, amount, typed }) => {
      const soup = entry({ name: 'Soupe', unit, amount, kcal: 90, fat_g: null })
      const { layer, server } = appOver(addressOf(soup.id), diaryOf([soup]))
      return Effect.gen(function* () {
        const play = yield* opened
        if (unit !== null) {
          yield* play.type(HtmlLocator.label('Quantité mangée (portions)'), '2')
        }
        yield* play.type(KCAL, '95')
        server.rows = [{ ...soup, kcal: 100 }]
        yield* play.submit(KCAL)
        yield* play.expect(alert).toExist()
        assert.deepStrictEqual(linesOf(play, LOST), [
          ...typed,
          'Énergie 95 kcal',
          'Protéines 10 g',
          'Glucides 10 g',
          'Lipides – g',
        ])
      }).pipe(over(layer))
    }
  )

  test.effect('is gone, maybe: its day, read again, says so', () => {
    const { layer, server, edited } = appOver(EDIT, diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(AMOUNT, '60')
      server.rows = []
      yield* play.submit(AMOUNT)
      yield* play.expect(title('Aliment introuvable')).toExist()
      yield* play.expect(notice).toBeAbsent()
      assert.strictEqual(edited.length, 1)
      assert.deepStrictEqual(server.rows, [])
    }).pipe(over(layer))
  })
})

test.effect('each food has its own form, what was typed of another kept for it', () => {
  const rice = entry({ name: 'Riz', id: `${TODAY}T07:20:00.000Z`, amount: 120 })
  const { layer } = appOver(EDIT, diaryOf([OATS, rice]))
  return Effect.gen(function* () {
    const play = yield* opened
    const router = yield* Router.Router
    yield* play.type(AMOUNT, '60')
    yield* router.navigate(addressOf(rice.id))
    yield* play.expect(AMOUNT).toHaveValue('120')
    yield* router.back
    yield* play.expect(AMOUNT).toHaveValue('60')
  }).pipe(over(layer))
})

describe('saving', () => {
  test.effect('sends nothing of a food left as it was, and goes back', () => {
    const { layer, edited, history } = appOver('/repas', diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Corriger : Flocons d’avoine'))
      yield* play.submit(AMOUNT)
      yield* play.expect(title('Repas')).toExist()
      yield* play.expect(notice).toBeAbsent()
      assert.deepStrictEqual(edited, [])
      assert.strictEqual(history.index(), 0)
    }).pipe(over(layer))
  })

  test.effect('sends nothing of a food in a unit of Yazio’s left as it was', () => {
    // Copied from a past day: no amount is asked, and its own is kept
    const soup = { ...OATS, name: 'Soupe', amount: 1, unit: 'serving' }
    const { layer, edited } = appOver(EDIT, diaryOf([soup]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(KCAL).toHaveValue('190')
      yield* play.submit(KCAL)
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(edited, [])
    }).pipe(over(layer))
  })

  test.effect('holds the form until the next page shows: one press, one call', () => {
    const { layer, server, edited } = appOver(EDIT, diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(AMOUNT, '60')
      server.write = '3 seconds'
      server.read = '5 seconds'
      const isHeld = Effect.gen(function* () {
        yield* play.expect(TITLE).toExist()
        yield* play.expect(AMOUNT).toHaveAttribute('readonly', '')
        yield* play.expect(SAVE).toHaveAttribute('aria-disabled', 'true')
        yield* play.expect(CANCEL).toHaveAttribute('aria-disabled', 'true')
        // Whatever is pressed meanwhile
        yield* play.type(AMOUNT, '90')
        yield* play.submit(AMOUNT)
        yield* play.click(CANCEL)
        yield* play.expect(AMOUNT).toHaveValue('60')
        assert.strictEqual(edited.length, 1)
      })
      yield* play.submit(AMOUNT)
      yield* isHeld
      // Written, its day read again
      yield* TestClock.adjust('4 seconds')
      yield* isHeld
      // On its way to its day, whose page waits for its own data
      yield* TestClock.adjust('4500 millis')
      yield* isHeld
      yield* TestClock.adjust('10 seconds')
      yield* play.expect(notice).toHaveText('Aliment corrigé.')
      assert.strictEqual(edited.length, 1)
    }).pipe(over(layer))
  })

  test.effect('keeps what was typed when it is refused, said until the next key', () => {
    const { layer } = appOver(
      EDIT,
      diaryOf(
        [OATS],
        {},
        { EditFood: () => Effect.fail(new Refused({ status: 500, message: 'boom' })) }
      )
    )
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.type(AMOUNT, '60')
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText('boom')
      yield* play.expect(AMOUNT).toHaveValue('60')
      yield* play.expect(AMOUNT).toHaveAttribute('readonly', false)
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
      yield* play.type(KCAL, '381')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('leaving', () => {
  test.effect('goes one page back, « Annuler » pressed twice', () => {
    const { layer, history, server } = appOver('/settings', diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate('/repas')
      yield* router.navigate(EDIT)
      yield* play.type(AMOUNT, '60')
      // The page before is read again: the form stays on screen meanwhile
      yield* TestClock.adjust('2 minutes')
      server.read = '500 millis'
      yield* play.click(CANCEL)
      yield* play.click(CANCEL)
      yield* TestClock.adjust('1 second')
      yield* play.expect(title('Repas')).toExist()
      assert.strictEqual(history.index(), 1)
    }).pipe(over(layer))
  })

  test.effect('asks the browser once, « Annuler » pressed twice before it goes back', () => {
    const asked: Array<number> = []
    // It goes back in its own time
    const slow = { ...Router.memoryHistory('/repas'), go: (by: number) => void asked.push(by) }
    const { layer } = appOver('/repas', diaryOf([OATS]), slow)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* (yield* Router.Router).navigate(EDIT)
      yield* play.click(CANCEL)
      yield* play.click(CANCEL)
      assert.deepStrictEqual(asked, [-1])
    }).pipe(over(layer))
  })

  test.effect('goes to its day from a form opened by its own address', () => {
    const { layer, history } = appOver(addressOf(YOGHURT.id, YESTERDAY), diaryOf([YOGHURT]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(CANCEL)
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(history.entries(), [`/repas?day=${YESTERDAY}`])
    }).pipe(over(layer))
  })

  test.effect('moves nobody with an answer that comes once one is on the way elsewhere', () => {
    const answer = Deferred.makeUnsafe<true>()
    const diary = diaryOf(
      [OATS],
      {},
      {
        EditFood: ({ id }) =>
          Effect.as(Deferred.await(answer), {
            kind: 'corrected' as const,
            saved: {
              id,
              time: '',
              meal: 'breakfast' as const,
              name: '',
              amount: 60,
              unit: 'g',
              nutrients: null,
            },
            replaced: {
              id,
              time: '',
              meal: 'breakfast' as const,
              name: '',
              amount: 50,
              unit: 'g',
              nutrients: null,
            },
          }),
      }
    )
    const { layer, history, server } = appOver(EDIT, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.type(AMOUNT, '60')
      yield* play.submit(AMOUNT)
      server.read = '500 millis'
      yield* router.navigate(`/repas?day=${YESTERDAY}`)
      yield* play.expect(TITLE).toExist()
      yield* Deferred.succeed(answer, true)
      yield* TestClock.adjust('5 seconds')
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(history.entries(), [EDIT, `/repas?day=${YESTERDAY}`])
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect(
    'keeps what was typed for the way forward, a call cut on the way ready to be sent',
    () => {
      let calls = 0
      const { layer, history } = appOver(
        '/repas',
        diaryOf(
          [OATS],
          {},
          {
            EditFood: () =>
              Effect.suspend(() => {
                calls += 1
                return calls === 1
                  ? Effect.never
                  : Effect.fail(new Refused({ status: 500, message: 'boom' }))
              }),
          }
        )
      )
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* router.navigate(EDIT)
        yield* play.type(AMOUNT, '60')
        yield* play.submit(AMOUNT)
        yield* play.expect(SAVE).toHaveAttribute('aria-disabled', 'true')
        yield* router.back
        yield* play.expect(title('Repas')).toExist()
        history.go(1)
        yield* play.expect(AMOUNT).toHaveValue('60')
        yield* play.expect(SAVE).toHaveAttribute('aria-disabled', false)
        yield* play.submit(AMOUNT)
        yield* play.expect(alert).toHaveText('boom')
      }).pipe(over(layer))
    }
  )
})

describe('an address that leads to no food', () => {
  test.effect.each([
    { of: 'one that is gone', url: addressOf(`${TODAY}T09:00:00.000Z`) },
    // The server answers a day to come with today's foods
    { of: 'one of a day to come', url: addressOf(OATS.id, '2026-12-11') },
  ])('says so, with the way back: $of', ({ url }) => {
    const { layer } = appOver(url, diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      assert.deepStrictEqual(drawn(play, PAGE), [
        '‹chevron-left› Repas',
        'Aliment introuvable',
        'Pas d’aliment à cette adresse. Il a peut-être été supprimé.',
      ])
      yield* play
        .expect(Locator.and(Locator.className('back'), link('Repas')))
        .toHaveAttribute('href', '/repas')
    }).pipe(over(layer))
  })

  test.effect.each([
    '/repas/hier/aliment/2026-12-10T07%3A10%3A00.000Z',
    '/repas/2026-12-10/aliment/12',
  ])('is the app’s own page not found when it is none: %s', (url) => {
    const { layer } = appOver(url, diaryOf([OATS]))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Page introuvable')).toExist()
    }).pipe(over(layer))
  })
})
