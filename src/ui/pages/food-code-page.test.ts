// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Result } from 'effect'
import type { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { codeTyped } from '../../food/code.ts'
import type { Code } from '../../food/code.ts'
import type { Product } from '../../food/product.ts'
import { ReadCodes } from '../food/read-codes.ts'
import { appOver, CUT, diaryOf, follow, OATS, opened, YESTERDAY } from '../food/testing.ts'
import { drawn } from '../testing.ts'

// A food added by its bar code, through the whole app: when the camera films, the digits typed, what the
// search comes to, the product checked and added. The camera's own life is read-codes.ts's

const YOGHURT = Result.getOrThrow(codeTyped('2012345678903'))
const OTHER = Result.getOrThrow(codeTyped('20123451'))
const NUTRIENTS = { kcal: 62, protein_g: 4.1, carb_g: 4.7, fat_g: 3 }
const PRODUCT: Product = {
  code: YOGHURT,
  name: 'Yaourt nature',
  unit: 'g',
  nutrients: NUTRIENTS,
}

// The diary, and an Open Food Facts that has the yoghurt alone, unless a test says
const shopOf = (
  find: (code: Code) => Effect.Effect<Product | null, Refused | RpcClientError.RpcClientError> = (
    code
  ) => Effect.succeed(code === YOGHURT ? PRODUCT : null),
  calls: Parameters<typeof diaryOf>[2] = {}
) => {
  const asked: Array<Code> = []
  const diary = diaryOf(
    [OATS],
    {},
    {
      FindProduct: ({ code }) => {
        asked.push(code)
        return find(code)
      },
      ...calls,
    }
  )
  return { asked, diary }
}

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const alert = HtmlLocator.role('alert')
const status = HtmlLocator.role('status')
const field = (name: string) => HtmlLocator.label(name)
const DIGITS = field('Chiffres sous les barres')
const BLIND = Locator.text('La caméra n’est pas disponible')
const AMOUNT = field('Quantité mangée (g)')
const LEAD = Locator.className('lead')
const FILM = Locator.tag('video')
const FILMING = title('Code-barres')
const TYPING = title('Saisir le code')
const CHECK = button('Vérifier le produit')
const PAGE = Locator.tag('main')
const FORM = Locator.inside(PAGE, Locator.tag('form'))
// What the search sends, said before it does
const LEAVES =
  '‹shield› La recherche envoie uniquement le code à Open Food Facts. L’image reste sur cet appareil.'

const read = (code: Code) => ({ kind: 'read' as const, code })

type Play = Effect.Success<typeof opened>
// The digits typed and searched
const search = (play: Play, digits: string) =>
  Effect.gen(function* () {
    yield* play.type(DIGITS, digits)
    yield* play.submit(DIGITS)
  })

const ADDRESS = '/repas/code'

describe('the camera', () => {
  // The typed code, nothing said
  const isTyped = (play: Play) =>
    Effect.gen(function* () {
      yield* play.expect(TYPING).toExist()
      yield* play.expect(DIGITS).toHaveValue('')
      yield* play.expect(FILM).toBeAbsent()
      yield* play.expect(BLIND).toBeAbsent()
    })

  test.effect('films after a press, and never again by Back, forward or a reload', () => {
    const { diary } = shopOf()
    const { layer, history } = appOver('/repas', diary)
    // The app opened again where its history is, with nothing of what its pages kept
    const again = () => over(appOver('/repas', diary, history).layer)
    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* follow(play, link('Code-barres'))
        yield* play.expect(FILMING).toExist()
        yield* play.expectMount(FILM, ReadCodes())
        // In its frame on a phone, which plays alone only what has no sound
        yield* play.expect(FILM).toHaveAttributes({ playsinline: '', 'aria-hidden': 'true' })
        assert.strictEqual(play.root.get(FILM).props?.['muted'], true)
        assert.strictEqual(play.root.head().title, 'Code-barres · Health')
        yield* router.back
        yield* play.expect(title('Repas')).toExist()
        yield* router.forward
        yield* isTyped(play)
        assert.strictEqual(play.root.head().title, 'Saisir le code · Health')
        yield* router.back
        yield* play.expect(title('Repas')).toExist()
      }).pipe(over(layer))
      yield* Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* play.expect(title('Repas')).toExist()
        yield* router.forward
        yield* isTyped(play)
      }).pipe(again())
      yield* Effect.flatMap(opened, isTyped).pipe(again())
      assert.strictEqual(history.entries()[history.index()], ADDRESS)
    })
  })

  test.effect(
    'opened by its address, it is the typed code; pressed twice at once, one film',
    () => {
      const { diary } = shopOf()
      const { layer } = appOver(ADDRESS, diary)
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* isTyped(play)
        yield* router.navigate('/repas')
        yield* play.expect(title('Repas')).toExist()
        yield* Effect.all([follow(play, link('Code-barres')), follow(play, link('Code-barres'))])
        yield* play.expect(FILMING).toExist()
        yield* play.expect(FILM).toHaveCount(1)
      }).pipe(over(layer))
    }
  )

  test.effect('goes on over another page tapped by mistake, then Back', () => {
    const { diary } = shopOf()
    const { layer } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* follow(play, link('Code-barres'))
      yield* play.mounted(ReadCodes, read(YOGHURT))
      // Its foods take their time: the camera's page is still there
      diary.server.read = '10 seconds'
      yield* router.navigate(`/repas?day=${YESTERDAY}`)
      yield* router.back
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(FILMING).toExist()
      yield* play.expect(FILM).toExist()
      yield* play.expect(status).toHaveText(`Code lu : ${YOGHURT}`)
    }).pipe(over(layer))
  })

  test.effect('names each step by its title, described by its lead', () => {
    const { diary } = shopOf()
    const { layer } = appOver(ADDRESS, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(TYPING).toHaveAttribute('aria-describedby', 'code-lead')
      yield* play.expect(Locator.attr('id', 'code-lead')).toHaveText('Code-barres')
    }).pipe(over(layer))
  })

  test.effect('without it, the code is typed, and why is said', () => {
    const { diary } = shopOf()
    const { layer } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Code-barres'))
      yield* play.mounted(ReadCodes, { kind: 'blind' })
      yield* play.expect(TYPING).toBeFocused()
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Saisir le code',
        'Code-barres',
        '‹circle-alert› La caméra n’est pas disponible. Saisis le code.',
        'Chiffres sous les barres ‹›',
        LEAVES,
        '‹check› Rechercher',
        '‹arrow-left› Annuler',
      ])
      yield* play
        .expect(DIGITS)
        .toHaveAttributes({ inputmode: 'numeric', autocomplete: 'off', maxlength: '24' })
      // What is wrong with them is said by the page, not by the browser
      yield* play.expect(FORM).toHaveAttribute('novalidate', '')
    }).pipe(over(layer))
  })
})

describe('the code', () => {
  test.effect('is searched once read, the film let go at once', () => {
    const { diary, asked } = shopOf((code) =>
      Effect.as(Effect.sleep('3 seconds'), code === YOGHURT ? PRODUCT : null)
    )
    const { layer } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Code-barres'))
      yield* play.expect(status).toHaveText('')
      yield* play.expect(CHECK).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(CHECK)
      yield* play.expect(FILMING).toExist()
      assert.deepStrictEqual(asked, [])

      yield* play.mounted(ReadCodes, read(OTHER))
      yield* play.mounted(ReadCodes, read(YOGHURT))
      yield* play.expect(status).toHaveText(`Code lu : ${YOGHURT}`)
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Code-barres',
        'Lecture avec la caméra',
        'Cadre le code du produit',
        '‹film›',
        `Code lu : ${YOGHURT}`,
        LEAVES,
        '‹scan-barcode› Vérifier le produit',
        'Saisir le code',
        '‹arrow-left› Annuler',
      ])
      yield* play.expect(CHECK).toHaveAttribute('aria-disabled', false)
      yield* play.click(CHECK)
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Code-barres',
        'Recherche en cours…',
        YOGHURT,
        '‹arrow-left› Annuler',
      ])
      yield* play.expect(FILMING).toBeFocused()
      const searching = play.root.get(FILMING)
      yield* TestClock.adjust('3 seconds')
      const checking = title('Vérifie le produit')
      yield* play.expect(checking).toBeFocused()
      // Another title: one that had the focus already would not be read
      assert.notStrictEqual(play.root.get(checking), searching)
      yield* play.expect(LEAD).toHaveText(`Open Food Facts · ${YOGHURT}`)
      assert.deepStrictEqual(asked, [YOGHURT])
    }).pipe(over(layer))
  })

  test.effect('is typed from the film, its digits kept, and said to leave alone', () => {
    const { diary } = shopOf()
    const { layer } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Code-barres'))
      yield* play.mounted(ReadCodes, read(OTHER))
      yield* play.click(button('Saisir le code'))
      yield* play.expect(TYPING).toBeFocused()
      yield* play.expect(DIGITS).toHaveValue(OTHER)
      yield* play.expect(BLIND).toBeAbsent()
      assert.include(drawn(play, PAGE), LEAVES)
    }).pipe(over(layer))
  })

  test.effect('that is none is said on its field, its digits kept, and asked of nobody', () => {
    const { diary, asked } = shopOf()
    const { layer } = appOver(ADDRESS, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* search(play, '2012345678904')
      yield* play.expect(alert).toHaveText('Ce code n’est pas valide. Vérifie les chiffres.')
      assert.deepStrictEqual(drawn(play, FORM), [
        'Chiffres sous les barres ‹2012345678904›',
        LEAVES,
        'Ce code n’est pas valide. Vérifie les chiffres.',
        '‹check› Rechercher',
        '‹arrow-left› Annuler',
      ])
      yield* play.expect(DIGITS).toHaveAttribute('aria-invalid', 'true')
      yield* play.expect(DIGITS).toBeFocused()
      yield* play.expect(DIGITS).toHaveValue('2012345678904')
      // Nothing waits: it can be typed again, sent again or left
      yield* play.expect(DIGITS).toHaveAttribute('readonly', false)
      yield* play.expect(button('Rechercher')).toHaveAttribute('aria-disabled', false)
      yield* play.expect(button('Annuler')).toHaveAttribute('aria-disabled', false)
      yield* play.type(DIGITS, '201234567890')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(DIGITS).toHaveAttribute('aria-invalid', false)
      yield* play.submit(DIGITS)
      yield* play.expect(alert).toHaveText('Saisis les 8 ou 13 chiffres du code.')
      assert.deepStrictEqual(asked, [])
      yield* search(play, '2 012345 678903')
      yield* play.expect(title('Vérifie le produit')).toExist()
      assert.deepStrictEqual(asked, [YOGHURT])
    }).pipe(over(layer))
  })

  const DOWN = 'Open Food Facts ne répond pas. Réessaie dans un moment.'
  test.effect.each([
    {
      name: 'not theirs',
      find: () => Effect.succeed(null),
      icon: 'search',
      says: 'Produit introuvable',
      why: 'Aucune fiche pour ce code dans Open Food Facts.',
    },
    {
      name: 'refused',
      find: () => Effect.fail(new Refused({ status: 400, message: DOWN })),
      icon: 'circle-alert',
      says: 'Recherche impossible',
      why: DOWN,
    },
    {
      name: 'not answered',
      find: () => Effect.fail(CUT),
      icon: 'wifi-off',
      says: 'Recherche hors ligne',
      why: 'Le produit n’a pas pu être vérifié. Réessaie avec une connexion.',
    },
  ])('a search $name says why, and gives the digits back', ({ find, icon, says, why }) => {
    const { diary } = shopOf(find)
    const { layer, logged, history } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Code-barres'))
      yield* play.click(button('Saisir le code'))
      yield* search(play, OTHER)
      yield* play.expect(FILMING).toBeFocused()
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Code-barres',
        'Aucun aliment ajouté',
        `‹${icon}›`,
        says,
        why,
        OTHER,
        'Vérifier le code',
        '‹arrow-left› Retour aux repas',
      ])
      yield* play.click(button('Vérifier le code'))
      yield* play.expect(TYPING).toBeFocused()
      yield* play.expect(DIGITS).toHaveValue(OTHER)
      yield* play.submit(DIGITS)
      yield* play.click(button('Retour aux repas'))
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(logged, [])
      assert.strictEqual(history.index(), 0)
    }).pipe(over(layer))
  })

  test.effect.each([
    { at: 'filmed', go: () => Effect.void },
    { at: 'typed', go: (play: Play) => play.click(button('Saisir le code')) },
  ])('left while it is $at: back to where it was asked for', ({ go }) => {
    const { diary } = shopOf()
    const { layer, history } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Code-barres'))
      yield* play.expect(FILM).toExist()
      yield* go(play)
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Repas')).toExist()
      assert.strictEqual(history.index(), 0)
    }).pipe(over(layer))
  })

  test.effect('left while it is searched: nobody is moved by the answer', () => {
    const { diary } = shopOf(() => Effect.as(Effect.sleep('3 seconds'), PRODUCT))
    const { layer } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* follow(play, link('Code-barres'))
      yield* play.mounted(ReadCodes, read(YOGHURT))
      yield* play.click(CHECK)
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Repas')).toExist()
      yield* TestClock.adjust('3 seconds')
      yield* play.expect(title('Repas')).toExist()
      // Come back to, its digits are there, to be searched by a press
      yield* router.forward
      yield* play.expect(TYPING).toExist()
      yield* play.expect(DIGITS).toHaveValue(YOGHURT)
    }).pipe(over(layer))
  })

  test.effect('left, opened by its own address: to the day it was for', () => {
    const { diary } = shopOf()
    const { layer, history } = appOver(`${ADDRESS}?day=${YESTERDAY}&meal=lunch`, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(history.entries(), [`/repas?day=${YESTERDAY}`])
    }).pipe(over(layer))
  })

  test.effect('of one day and meal is never another’s', () => {
    const { diary } = shopOf()
    const { layer } = appOver(`${ADDRESS}?day=${YESTERDAY}&meal=lunch`, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* search(play, YOGHURT)
      yield* play.type(AMOUNT, '125')
      yield* router.navigate(`${ADDRESS}?day=${YESTERDAY}&meal=dinner`)
      yield* play.expect(AMOUNT).toBeAbsent()
      yield* play.expect(FILM).toExist()
      yield* router.navigate(`${ADDRESS}?day=2026-12-08&meal=dinner`)
      yield* play.expect(AMOUNT).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('the product', () => {
  test.effect('is added by the amount eaten, to today’s meal of now, and the day says so', () => {
    const { diary } = shopOf()
    const { layer, logged, history } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Code-barres'))
      yield* play.mounted(ReadCodes, read(YOGHURT))
      yield* play.click(CHECK)
      yield* play.expect(HtmlLocator.role('heading', { name: 'Yaourt nature', level: 2 })).toExist()
      yield* play.expect(HtmlLocator.role('group', { name: 'Pour quel repas' })).toBeAbsent()
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText('Précise la quantité mangée.')
      assert.deepStrictEqual(logged, [])
      yield* play.type(AMOUNT, '125')
      yield* play.click(button('Ajouter au repas'))
      yield* play.expect(title('Repas')).toExist()
      yield* play.expect(Locator.className('plate-done')).toHaveText('Aliment ajouté.')
      assert.deepStrictEqual(logged, [
        {
          id: instantOf(0),
          foods: [
            {
              name: 'Yaourt nature',
              nutrients: NUTRIENTS,
              quantity: { amount: 125, per: 100, unit: 'g' },
            },
          ],
        },
      ])
      assert.deepStrictEqual(history.entries(), ['/repas', '/repas?said=added'])
    }).pipe(over(layer))
  })

  test.effect('goes to the day and the meal it was opened for', () => {
    const { diary } = shopOf()
    const { layer, logged, history } = appOver(`/repas?day=${YESTERDAY}`, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Ajouter un aliment au dîner'))
      yield* follow(play, link('Code-barres'))
      yield* play.mounted(ReadCodes, read(YOGHURT))
      yield* play.click(CHECK)
      yield* play.type(AMOUNT, '125')
      yield* play.expect(HtmlLocator.role('group', { name: 'Pour quel repas' })).toBeAbsent()
      yield* play.submit(AMOUNT)
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(
        Arr.map(logged, ({ day, meal }) => ({ day, meal })),
        [{ day: YESTERDAY, meal: 'dinner' }]
      )
      assert.deepStrictEqual(history.entries(), [
        `/repas?day=${YESTERDAY}`,
        `/repas?day=${YESTERDAY}&said=added`,
      ])
    }).pipe(over(layer))
  })

  test.effect('on a past day without a meal, asks which one before it is added', () => {
    const { diary } = shopOf()
    const { layer, logged } = appOver(`${ADDRESS}?day=${YESTERDAY}`, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* search(play, YOGHURT)
      const meal = (name: string) => HtmlLocator.role('radio', { name })
      yield* play.expect(HtmlLocator.role('group', { name: 'Pour quel repas' })).toExist()
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Vérifie le produit',
        `Open Food Facts · ${YOGHURT}`,
        'Pour quel repas',
        '‹false› Petit-déj',
        '‹false› Déjeuner',
        '‹false› Collation',
        '‹false› Dîner',
        'Yaourt nature',
        'Quantité mangée (g) ‹›',
        'Pour 100 g',
        'Énergie (kcal) ‹62›',
        'Protéines (g) ‹4,1›',
        'Glucides (g) ‹4,7›',
        'Lipides (g) ‹3›',
        '‹check› Ajouter au repas',
        '‹arrow-left› Annuler',
        'Pour ta portion',
        'Énergie – kcal',
        'Protéines – g',
        'Glucides – g',
        'Lipides – g',
        'Les valeurs suivent la quantité mangée.',
        'Fiche d’Open Food Facts, sous licence ODbL.',
      ])
      // One choice among the four
      assert.deepStrictEqual(
        Arr.map(play.root.all(HtmlLocator.role('radio')), ({ attrs }) => attrs?.['name']),
        Arr.makeBy(4, () => 'food-meal')
      )
      yield* play.type(AMOUNT, '125')
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText('Choisis le repas.')
      yield* play.expect(meal('Petit-déj')).toBeFocused()
      assert.deepStrictEqual(logged, [])
      yield* play.click(meal('Collation'))
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(AMOUNT).toHaveValue('125')
      yield* play.submit(AMOUNT)
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(
        Arr.map(logged, ({ day, meal: into }) => ({ day, meal: into })),
        [{ day: YESTERDAY, meal: 'snack' }]
      )
    }).pipe(over(layer))
  })

  test.effect('without all its figures, they are asked for, never taken for 0', () => {
    const drink: Product = {
      ...PRODUCT,
      unit: 'ml',
      nutrients: { kcal: 42, protein_g: null, carb_g: 0, fat_g: null },
    }
    const { diary } = shopOf(() => Effect.succeed(drink))
    const { layer, logged } = appOver(ADDRESS, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* search(play, YOGHURT)
      const page = drawn(play, PAGE)
      assert.include(
        page,
        '‹circle-alert› Il manque les protéines et les lipides. Recopie les valeurs de l’étiquette.'
      )
      assert.include(page, 'Pour 100 ml')
      const proteins = field('Protéines (g)')
      yield* play.expect(proteins).toHaveValue('')
      yield* play.expect(field('Glucides (g)')).toHaveValue('0')
      const amount = field('Quantité mangée (ml)')
      yield* play.type(amount, '330')
      yield* play.submit(amount)
      yield* play.expect(alert).toHaveText('Complète les valeurs à partir de l’étiquette.')
      yield* play.expect(proteins).toBeFocused()
      assert.deepStrictEqual(logged, [])
      yield* play.type(proteins, '0,2')
      yield* play.type(field('Lipides (g)'), '0')
      yield* play.submit(amount)
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(
        Arr.flatMap(logged, ({ foods }) => foods),
        [
          {
            name: 'Yaourt nature',
            nutrients: { kcal: 42, protein_g: 0.2, carb_g: 0, fat_g: 0 },
            quantity: { amount: 330, per: 100, unit: 'ml' },
          },
        ]
      )
    }).pipe(over(layer))
  })

  test.effect('names where it comes from, its page and its licence linked', () => {
    const { diary } = shopOf()
    const { layer } = appOver(ADDRESS, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* search(play, YOGHURT)
      // Beside the form, which stays as it is, and without telling them where one comes from
      const elsewhere = { target: '_blank', rel: 'noreferrer' }
      yield* play.expect(link('Open Food Facts')).toHaveAttributes({
        href: `https://world.openfoodfacts.org/product/${YOGHURT}`,
        ...elsewhere,
      })
      yield* play
        .expect(link('ODbL'))
        .toHaveAttributes({ href: 'https://opendatacommons.org/licenses/odbl/1-0/', ...elsewhere })
    }).pipe(over(layer))
  })

  const ADD = button('Ajouter au repas')

  test.effect('is added once when a meal is tapped while it is sent', () => {
    const { diary } = shopOf()
    const { layer, server, logged } = appOver(`${ADDRESS}?day=${YESTERDAY}`, diary)
    server.write = '2 seconds'
    return Effect.gen(function* () {
      const play = yield* opened
      yield* search(play, YOGHURT)
      const meal = (name: string) => HtmlLocator.role('radio', { name })
      yield* play.click(meal('Déjeuner'))
      yield* play.type(AMOUNT, '125')
      yield* play.submit(AMOUNT)
      yield* play.click(meal('Dîner'))
      yield* play.expect(ADD).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(meal('Dîner')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(meal('Déjeuner')).toBeChecked()
      yield* play.submit(AMOUNT)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(title('Repas')).toExist()
      assert.deepStrictEqual(
        Arr.map(logged, ({ meal: into }) => into),
        ['lunch']
      )
    }).pipe(over(layer))
  })

  test.effect('refused, it says why until something is typed again, and keeps what was', () => {
    const { diary } = shopOf(undefined, {
      LogFood: () => Effect.fail(new Refused({ status: 400, message: 'Ce jour est à venir.' })),
    })
    const { layer } = appOver(`${ADDRESS}?day=2026-12-11&meal=lunch`, diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* search(play, YOGHURT)
      yield* play.type(AMOUNT, '125')
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText('Ce jour est à venir.')
      yield* play.expect(AMOUNT).toHaveValue('125')
      yield* play.expect(ADD).toHaveAttribute('aria-disabled', false)
      yield* play.type(AMOUNT, '120')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('left, it goes back to where the code was asked for, nothing added', () => {
    const { diary } = shopOf()
    const { layer, logged, history } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* follow(play, link('Code-barres'))
      yield* play.mounted(ReadCodes, read(YOGHURT))
      yield* play.click(CHECK)
      yield* play.type(AMOUNT, '125')
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Repas')).toExist()
      assert.strictEqual(history.index(), 0)
      assert.deepStrictEqual(logged, [])
    }).pipe(over(layer))
  })
})

// One form is one food, however it is sent again; the clock goes on between two presses, as it does
describe('a product its form sends again', () => {
  type Diary = ReturnType<typeof shopOf>['diary']
  const DONE = Locator.className('plate-done')
  const REPAS = title('Repas')
  const wait = TestClock.adjust('2 seconds')

  // What is on file of the yoghurt
  const onFile = ({ server }: Diary) =>
    Arr.filterMap(server.rows, ({ name, amount, meal }) =>
      name === PRODUCT.name ? Result.succeed([amount, meal] as const) : Result.failVoid
    )
  const filled = (amount: string) =>
    Effect.gen(function* () {
      const play = yield* opened
      yield* search(play, YOGHURT)
      yield* play.type(AMOUNT, amount)
      yield* wait
      return play
    })
  // Pressed, and on file before its answer comes
  const unanswered = (play: Play, { server }: Diary) =>
    Effect.suspend(() => {
      server.answer = '1 minute'
      return play.submit(AMOUNT)
    })
  const lost = (play: Play, { server }: Diary) =>
    Effect.gen(function* () {
      server.isLost = true
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      server.isLost = false
    })
  const added = (play: Play, { server }: Diary) =>
    Effect.gen(function* () {
      server.answer = 0
      yield* play.submit(AMOUNT)
      yield* play.expect(DONE).toHaveText('Aliment ajouté.')
    })
  const left = (play: Play, to: 'back' | 'repas') =>
    Effect.gen(function* () {
      const router = yield* Router.Router
      yield* wait
      yield* to === 'back' ? router.back : router.navigate('/repas')
      yield* play.expect(REPAS).toExist()
      yield* wait
    })

  // The first press, until its form is there again, and the page it was opened from, if any. isLoaded: the
  // page after it is loaded again by the browser, which leaves the app nothing but its history, then Back
  const WAY = { from: null, isLoaded: false } as const
  const back = Effect.flatMap(Router.Router, (router) => router.back)
  const WAYS = [
    { ...WAY, when: 'its answer lost', sent: lost },
    {
      ...WAY,
      when: 'its answer lost, then refused',
      sent: (play: Play, diary: Diary) =>
        Effect.gen(function* () {
          yield* lost(play, diary)
          diary.server.refusal = 'boom'
          yield* play.submit(AMOUNT)
          yield* play.expect(alert).toHaveText('boom')
          diary.server.refusal = null
        }),
    },
    {
      ...WAY,
      when: 'left before its answer, then Back',
      sent: (play: Play, diary: Diary) =>
        Effect.gen(function* () {
          yield* unanswered(play, diary)
          yield* left(play, 'repas')
          yield* back
        }),
    },
    {
      ...WAY,
      when: 'left by Back before its answer, then forward',
      from: '/repas',
      sent: (play: Play, diary: Diary) =>
        Effect.gen(function* () {
          yield* unanswered(play, diary)
          yield* left(play, 'back')
          yield* (yield* Router.Router).forward
        }),
    },
    {
      ...WAY,
      when: 'sent while another page was on its way, then Back',
      sent: (play: Play, diary: Diary) =>
        Effect.gen(function* () {
          const router = yield* Router.Router
          diary.server.read = '900 millis'
          yield* router.navigate('/repas')
          yield* unanswered(play, diary)
          yield* wait
          yield* play.expect(REPAS).toExist()
          diary.server.read = 0
          yield* router.back
        }),
    },
    {
      ...WAY,
      when: 'left before its answer, the page after loaded again, then Back',
      sent: (play: Play, diary: Diary) =>
        Effect.gen(function* () {
          yield* unanswered(play, diary)
          yield* left(play, 'repas')
        }),
      isLoaded: true,
    },
    {
      ...WAY,
      when: 'answered while another page was on its way, that page loaded again, then Back',
      sent: (play: Play, diary: Diary) =>
        Effect.gen(function* () {
          const router = yield* Router.Router
          diary.server.read = '900 millis'
          diary.server.answer = '100 millis'
          yield* play.submit(AMOUNT)
          yield* router.navigate('/repas')
          yield* wait
          yield* play.expect(REPAS).toExist()
          diary.server.read = 0
        }),
      isLoaded: true,
    },
  ] as const

  test.effect.each(WAYS)('is the same food, its amount put right: $when', (way) => {
    const { from, sent, isLoaded } = way
    const { diary } = shopOf()
    const { layer, history, logged } = appOver(from ?? ADDRESS, diary)
    const sentAgain = (play: Play) =>
      Effect.gen(function* () {
        assert.deepStrictEqual(onFile(diary), [[125, 'lunch']])
        yield* play.expect(AMOUNT).toHaveValue('125')
        yield* play.type(AMOUNT, '150')
        yield* added(play, diary)
        assert.deepStrictEqual(onFile(diary), [[150, 'lunch']])
        // One id, whichever press
        assert.strictEqual(new Set(Arr.map(logged, ({ id }) => id)).size, 1)
      })
    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        if (from !== null) {
          yield* (yield* Router.Router).navigate(ADDRESS)
        }
        const play = yield* filled('125')
        yield* sent(play, diary)
        if (!isLoaded) {
          yield* sentAgain(play)
        }
      }).pipe(over(layer))
      if (isLoaded) {
        yield* Effect.gen(function* () {
          const play = yield* opened
          yield* back
          yield* sentAgain(play)
        }).pipe(over(appOver(ADDRESS, diary, history).layer))
      }
    })
  })

  test.effect('pressed twice before its answer, is sent once', () => {
    const { diary } = shopOf()
    const { layer, logged } = appOver(ADDRESS, diary)
    return Effect.gen(function* () {
      const play = yield* filled('125')
      diary.server.answer = '1 second'
      yield* play.submit(AMOUNT)
      yield* play.submit(AMOUNT)
      yield* wait
      yield* play.expect(DONE).toExist()
      assert.lengthOf(logged, 1)
      assert.deepStrictEqual(onFile(diary), [[125, 'lunch']])
    }).pipe(over(layer))
  })

  test.effect('into another meal of a past day, moves there', () => {
    const { diary } = shopOf()
    const { layer } = appOver(`${ADDRESS}?day=${YESTERDAY}`, diary)
    const meal = (name: string) => HtmlLocator.role('radio', { name })
    return Effect.gen(function* () {
      const play = yield* filled('125')
      yield* play.click(meal('Déjeuner'))
      yield* unanswered(play, diary)
      yield* left(play, 'repas')
      assert.deepStrictEqual(onFile(diary), [[125, 'lunch']])
      yield* back
      yield* play.click(meal('Dîner'))
      yield* added(play, diary)
      assert.deepStrictEqual(onFile(diary), [[125, 'dinner']])
    }).pipe(over(layer))
  })

  test.effect('is two foods from two forms, one after the other', () => {
    const { diary } = shopOf()
    const { layer } = appOver('/repas', diary)
    return Effect.gen(function* () {
      const router = yield* Router.Router
      yield* router.navigate(ADDRESS)
      const play = yield* filled('125')
      yield* added(play, diary)
      yield* follow(play, link('Code-barres'))
      yield* play.click(button('Saisir le code'))
      yield* search(play, YOGHURT)
      yield* play.type(AMOUNT, '125')
      yield* added(play, diary)
      assert.deepStrictEqual(onFile(diary), [
        [125, 'lunch'],
        [125, 'lunch'],
      ])
    }).pipe(over(layer))
  })

  test.effect('is two foods from two tabs, each put right by its own form', () => {
    const { diary } = shopOf()
    const tab = () => over(appOver(ADDRESS, diary).layer)
    return Effect.gen(function* () {
      const one = yield* filled('125')
      yield* Effect.gen(function* () {
        const other = yield* filled('200')
        yield* lost(one, diary)
        yield* lost(other, diary)
        assert.deepStrictEqual(onFile(diary), [
          [125, 'lunch'],
          [200, 'lunch'],
        ])
        yield* one.type(AMOUNT, '130')
        yield* added(one, diary)
        yield* other.type(AMOUNT, '210')
        yield* added(other, diary)
        assert.deepStrictEqual(onFile(diary), [
          [130, 'lunch'],
          [210, 'lunch'],
        ])
      }).pipe(tab())
    }).pipe(tab())
  })

  test.effect('removed since, does not come back unsaid: one more press adds it as another', () => {
    const { diary } = shopOf()
    const { layer, deleted } = appOver(ADDRESS, diary)
    return Effect.gen(function* () {
      const play = yield* filled('125')
      yield* unanswered(play, diary)
      yield* left(play, 'repas')
      diary.server.answer = 0
      yield* play.click(button('Supprimer : Yaourt nature'))
      assert.lengthOf(deleted, 1)
      yield* wait
      yield* back
      yield* play.submit(AMOUNT)
      yield* play.expect(alert).toHaveText('Cet aliment n’est plus dans le journal de ce jour.')
      yield* play.expect(AMOUNT).toHaveValue('125')
      assert.deepStrictEqual(onFile(diary), [])
      // The other one too, however often it is sent
      yield* lost(play, diary)
      yield* added(play, diary)
      assert.deepStrictEqual(onFile(diary), [[125, 'lunch']])
    }).pipe(over(layer))
  })
})
