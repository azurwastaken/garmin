// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, String as Str } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { Entry } from '../../nutrition/measure.ts'
import { appOver, follow, opened } from '../food/testing.ts'
import { BEFORE, LATEST, OLDEST, weightOf } from '../nutrition/testing.ts'
import { drawn } from '../testing.ts'

// The body's measurements, through the whole app: the last sheet, a part over time, what was just done

const LIST = '/nutrition/mensurations'
const NOTE = `${LIST}/noter`

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const link = (name: string | RegExp) => HtmlLocator.role('link', { name })
const lead = Locator.className('lead')
const notice = Locator.className('plate-done')
const PAGE = Locator.tag('main')
const rows = Locator.inside(Locator.className('plate-rows'), Locator.tag('a'))

interface Shown {
  readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<Locator.Node> }
}
const textOf = (node: Locator.Node) => Str.replaceAll('\u00A0', ' ')(Locator.textOf(node))
const textsOf = ({ root }: Shown, at: Locator.Locator) =>
  Arr.map(root.all(at), (node) => textOf(node))
const linksOf = ({ root }: Shown, at: Locator.Locator) =>
  Arr.map(root.all(at), (node) => [textOf(node), node.attrs?.['href']])

const MARKS = [
  'Repères',
  'En centimètres, une saisie par jour. Chaque côté est suivi séparément.',
  '‹arrow-left› Retour au poids',
]

describe('the last sheet', () => {
  test.effect('asks for a first one while there is none, however small', () => {
    const { layer } = appOver(LIST, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Mensurations')).toExist()
      assert.strictEqual(play.root.head().title, 'Mensurations · Health')
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Mensurations',
        'Aucune mesure pour le moment.',
        'Première saisie',
        '‹ruler›',
        'Tu peux commencer par une seule mesure.',
        '‹plus› Noter des mesures',
        ...MARKS,
      ])
      yield* play.expect(link('Noter des mesures')).toHaveAttribute('href', NOTE)
      yield* play.expect(link('Retour au poids')).toHaveAttribute('href', '/nutrition')
      yield* play.expect(notice).toBeAbsent()
      // Under « Poids », in the place Repas
      yield* play
        .expect(Locator.inside(Locator.className('strip'), link('Poids')))
        .toHaveAttribute('aria-current', 'true')
    }).pipe(over(layer))
  })

  test.effect('lays out each part against the time before, its page behind it', () => {
    const { layer } = appOver(LIST, weightOf({ sheets: [BEFORE, LATEST, OLDEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Mensurations',
        '28 décembre · Écart avec le 14 décembre en cm',
        'Tes mesures',
        '‹ruler›',
        'Taille 77 cm · −1 cm‹chevron-right›',
        'Poitrine 93 cm · +1 cm‹chevron-right›',
        'Épaules 111 cm · 0 cm‹chevron-right›',
        'Bras gauche 30,5 cm · +0,5 cm‹chevron-right›',
        'Bras droit 31 cm · 0 cm‹chevron-right›',
        'Cuisse gauche 53,5 cm · +0,5 cm‹chevron-right›',
        'Cuisse droite 54,5 cm · +0,5 cm‹chevron-right›',
        'Hanches 94 cm · 0 cm‹chevron-right›',
        '‹pencil› Noter ou corriger des mesures',
        ...MARKS,
      ])
      assert.deepStrictEqual(
        Arr.map(linksOf(play, rows), ([, href]) => href),
        Arr.map(
          [
            'waist',
            'chest',
            'shoulders',
            'left_arm',
            'right_arm',
            'left_thigh',
            'right_thigh',
            'hips',
          ],
          (part) => `${LIST}/${part}`
        )
      )
      yield* play.expect(link('Noter ou corriger des mesures')).toHaveAttribute('href', NOTE)
    }).pipe(over(layer))
  })

  test.effect.each([
    {
      of: 'the first one, with nothing before it',
      sheets: [{ day: '2026-12-28', waist: 77 }],
      says: '28 décembre · En cm',
      waist: 'Taille 77 cm',
      hips: 'Hanches Aucune mesure',
    },
    {
      of: 'a part taken another day than the others before',
      sheets: [
        { day: '2026-12-28', waist: 77, hips: 94 },
        { day: '2026-12-14', waist: 78 },
        { day: '2026-10-03', waist: 79, hips: 95 },
      ],
      says: '28 décembre · Écart avec le 14 décembre en cm',
      waist: 'Taille 77 cm · −1 cm',
      hips: 'Hanches 94 cm · −1 cm depuis le 3 octobre',
    },
    {
      of: 'a part not taken that day, the day it was not being named',
      sheets: [
        { day: '2026-12-28', waist: 77 },
        { day: '2026-12-14', hips: 95 },
        { day: '2025-12-27', waist: 79, hips: 96 },
      ],
      says: '28 décembre · Écart avec le 27 décembre 2025 en cm',
      waist: 'Taille 77 cm · −2 cm',
      hips: 'Hanches Aucune mesure',
    },
  ] as const)(
    'is compared part by part, the latest day in its head: $of',
    ({ sheets, says, waist, hips }) => {
      const { layer } = appOver(LIST, weightOf({ sheets }))
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(lead).toHaveText(says)
        const lines = textsOf(play, rows)
        assert.strictEqual(lines.length, 8)
        assert.deepStrictEqual([lines[0], lines[7]], [waist, hips])
      }).pipe(over(layer))
    }
  )

  test.effect.each([
    { query: 'said=saved', says: 'Mesures enregistrées.' },
    { query: 'said=erased&day=2026-12-28', says: 'Mesures du 28 décembre effacées.' },
    { query: 'said=erased-one&day=2025-12-28', says: 'Mesure du 28 décembre 2025 effacée.' },
  ])('comes under what was just done, which takes the focus: $query', ({ query, says }) => {
    const { layer } = appOver(`${LIST}?${query}`, weightOf({ sheets: [BEFORE] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(notice).toHaveAttributes({ role: 'status', tabindex: '-1', autofocus: '' })
      assert.deepStrictEqual(Arr.take(drawn(play, PAGE), 3), [
        'Mensurations',
        '14 décembre · En cm',
        `‹circle-check› ${says}`,
      ])
    }).pipe(over(layer))
  })

  test.effect('says it once: neither Back nor the way forward brings it again', () => {
    const { layer, history } = appOver(LIST, weightOf({ sheets: [BEFORE] }))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(`${LIST}?said=saved`)
      yield* play.expect(notice).toExist()
      for (const way of [-1, 1]) {
        history.go(way)
        yield* TestClock.adjust('1 second')
        yield* play.expect(notice).toBeAbsent()
      }
      assert.strictEqual(history.index(), 1)
      yield* follow(play, link(/^Taille/u))
      yield* play.expect(title('Taille')).toExist()
      yield* router.back
      yield* play.expect(title('Mensurations')).toExist()
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says nothing of a day erased that its address does not name', () => {
    const { layer } = appOver(`${LIST}?said=erased`, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(lead).toHaveText('Aucune mesure pour le moment.')
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect.each([
    { url: LIST, name: 'Mensurations' },
    { url: `${LIST}/hips`, name: 'Hanches' },
  ])('has its title over measurements that do not load: $url', ({ url, name }) => {
    const { layer, server } = appOver(url, weightOf())
    server.down = true
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title(name)).toExist()
      yield* play
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Les mensurations ne se chargent pas.')
    }).pipe(over(layer))
  })
})

describe('a part over time', () => {
  const paper = Locator.className('plate-paper')

  test.effect('says its last measure against the one before, then each day it was taken', () => {
    const { layer } = appOver(`${LIST}/waist`, weightOf({ sheets: [BEFORE, OLDEST, LATEST] }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Taille')).toExist()
      assert.strictEqual(play.root.head().title, 'Taille · Health')
      assert.deepStrictEqual(drawn(play, PAGE), [
        'Taille',
        'Mensurations',
        '‹ruler› Évolution',
        '77 cm',
        '−1 cm depuis le 14 décembre',
        'Mesures',
        '28 décembre 77 cm‹pencil›',
        '14 décembre 78 cm‹pencil›',
        '30 novembre 77,5 cm‹pencil›',
        '‹arrow-left› Toutes les mesures',
      ])
      // Each to its sheet, today's without its day
      assert.deepStrictEqual(
        Arr.map(linksOf(play, rows), ([, href]) => href),
        [NOTE, `${NOTE}?day=2026-12-14`, `${NOTE}?day=2026-11-30`]
      )
      yield* play.expect(link('Toutes les mesures')).toHaveAttribute('href', LIST)
    }).pipe(over(layer))
  })

  const FIRST: Entry = { day: '2026-12-14', hips: 94 }
  test.effect.each([
    {
      of: 'taken once',
      sheets: [FIRST],
      says: 'Évolution94 cmPremière saisie',
      lines: ['14 décembre 94 cm'],
    },
    {
      of: 'not taken the last day, nor one between',
      sheets: [
        { day: '2026-12-28', waist: 77 },
        { day: '2026-12-20', waist: 77 },
        FIRST,
        { day: '2025-12-27', hips: 95 },
      ],
      says: 'ÉvolutionMesure absenteAucune mesure ce jour-là.',
      lines: ['28 décembre –', '14 décembre 94 cm', '27 décembre 2025 95 cm'],
    },
    {
      of: 'taken before the last time but one',
      sheets: [
        { day: '2026-12-28', hips: 93.5 },
        { day: '2026-12-20', waist: 77 },
        { day: '2025-12-27', hips: 95 },
      ],
      says: 'Évolution93,5 cm−1,5 cm depuis le 27 décembre 2025',
      lines: ['28 décembre 93,5 cm', '27 décembre 2025 95 cm'],
    },
  ])('tells where it stands: $of', ({ sheets, says, lines }) => {
    const { layer } = appOver(`${LIST}/hips`, weightOf({ sheets }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(paper).toHaveText(says)
      assert.deepStrictEqual(textsOf(play, rows), lines)
    }).pipe(over(layer))
  })

  test.effect('leads back when nothing was noted yet', () => {
    const { layer } = appOver(`${LIST}/hips`, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Hanches')).toExist()
      yield* play.expect(lead).toHaveText('Aucune mesure pour le moment.')
      yield* play
        .expect(Locator.and(Locator.className('back'), link('Mensurations')))
        .toHaveAttribute('href', LIST)
      yield* play.expect(paper).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('is the app’s own page not found when it is none', () => {
    const { layer } = appOver(`${LIST}/neck`, weightOf())
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(title('Page introuvable')).toExist()
    }).pipe(over(layer))
  })
})
