// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { GameView } from '../../game/game.ts'
import { NO_SEASON } from '../game/testing-seasons.ts'
import {
  COMEBACK,
  ENDURANCE,
  FIRST_MILESTONE,
  FRESH,
  HEAVY,
  PIANO_RANK,
  PIANO_RECORDS,
  READING_RECORDS,
  VIEW,
} from '../game/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { ProgressionPage } from './progression-page.ts'

// The /progression page on a test host, over a made-up view of Thursday 24 December 2026

// (its seasons: progression-seasons.test.ts)
const page = (over: Partial<GameView> = {}, calls: Parameters<typeof apiOf>[0] = {}) =>
  apiOf({
    Progression: () => Effect.succeed({ ...VIEW, ...over }),
    Seasons: () => Effect.succeed(NO_SEASON),
    ...calls,
  }).pipe(Layer.provideMerge(TestHost.layer()))

const lead = Locator.className('lead')
const button = (name: string) => HtmlLocator.role('button', { name })
const h2 = Locator.inside(Locator.className('game-grid'), HtmlLocator.role('heading', { level: 2 }))
const aside = HtmlLocator.role('complementary')
const domains = Locator.className('game-domain')
const feats = Locator.className('game-feat')
const text = (part: string) => Locator.text(part, { exact: false })
// The piano's milestones on the goals' page, open
const MILESTONES =
  '/objectifs?milestones=2026-09-07T07%3A00%3A00.000Z#jalons-2026-09-07T07:00:00.000Z'

// What a page holds, read whole
interface Shown {
  readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<Locator.Node> }
}
const textsOf = ({ root }: Shown, locator: Locator.Locator) =>
  Arr.map(root.all(locator), (node) => Locator.textOf(node))

describe('ProgressionPage', () => {
  test.effect('shows its title until the levels arrive', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      assert.strictEqual(play.root.head().title, 'Progression')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Progression', level: 1 })).toExist()
      yield* play.expect(text('Chargement…')).toExist()
      yield* play.expect(aside).toBeAbsent()
    }).pipe(over(page({}, { Progression: () => Effect.never })))
  )

  test.effect('says so when they do not load', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('La progression ne se charge pas.')
    }).pipe(
      over(
        page({}, { Progression: () => Effect.fail(new Refused({ status: 500, message: 'boom' })) })
      )
    )
  )

  test.effect('gives each domain its own level, in its colour, and what the next one asks', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      // A figure and its word are never apart at the end of a line
      assert.deepStrictEqual(textsOf(play, lead), [
        'Tu as cumulé 32\u00A0h sur «\u00A0Apprendre le piano\u00A0».',
      ])
      assert.deepStrictEqual(textsOf(play, Locator.className('game-label')), [
        'Apprendre le piano',
        'Lire vingt livres',
        'Endurance',
        'Renfo',
        'Récupération',
      ])
      assert.deepStrictEqual(textsOf(play, Locator.className('game-tier')), [
        'Régulier',
        'Débutant',
        'Solide',
        'Régulier',
        'Avancé',
      ])
      yield* play
        .expect(Locator.text('Encore 4\u00A0h d’endurance pour atteindre le niveau\u00A07.'))
        .toExist()
      // Read out as one sentence after another, the figure of the ring left out
      const endurance = Locator.and(domains, Locator.attr('data-place', 'sport'))
      yield* play
        .expect(Locator.inside(endurance, Locator.tag('summary')))
        .toHaveText(
          'Niveau 6 sur 10. 6Endurance Solide Encore 4 h d’endurance pour atteindre le niveau 7.'
        )
      yield* play
        .expect(Locator.inside(endurance, Locator.className('game-ring')))
        .toHaveAttribute('aria-hidden', 'true')
      assert.deepStrictEqual(
        Arr.map(play.root.all(domains), ({ attrs }) => attrs?.['data-place']),
        ['ahead', 'meals', 'sport', 'day', 'health']
      )
    }).pipe(over(page()))
  )

  test.effect('draws the way to the next level, its ends round while they are apart', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      const arcs = Locator.className('arc')
      const drawn = (percent: number) =>
        Locator.and(arcs, Locator.attr('stroke-dasharray', `${percent} 100`))
      const open = Locator.inside(Locator.className('game-ring-open'), arcs)
      yield* play.expect(arcs).toHaveCount(4)
      yield* play.expect(drawn(99)).toHaveCount(1)
      yield* play.expect(drawn(92)).toHaveCount(1)
      yield* play.expect(drawn(100)).toHaveCount(1)
      yield* play.expect(drawn(0)).toHaveCount(1)
      yield* play.expect(open).toHaveCount(1)
      yield* play.expect(open).toHaveAttribute('stroke-dasharray', '92 100')
    }).pipe(
      over(
        page({
          pillars: [
            PIANO_RANK,
            ENDURANCE,
            { ...ENDURANCE, kind: 'strength', level: 10, progress: 1 },
            { ...ENDURANCE, kind: 'recovery', level: 1, progress: 0 },
          ],
        })
      )
    )
  )

  test.effect(
    'opens a domain on the days it reads and its measures, a goal’s on its milestones',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
        const measures = Locator.className('game-measures')
        assert.deepStrictEqual(textsOf(play, measures), [
          'Depuis le début de l’objectifDurée cumulée 32 h sur 30 hJalons validés 2 sur 3Voir les jalons',
          'Depuis le début de l’objectifNombre de fois 9 sur 15Jalons validés 0 sur 1Voir les jalons',
          'Sur les 90 derniers joursActivité aérobie 46 h sur 50 hSemaines actives 11 sur 13VO₂ max 48 ml/kg/min',
          'Sur les 90 derniers joursSéances terminées 17 sur 19Force estimée 1,28 × ton poids',
          'Sur les 28 derniers joursNuits de 7 h ou plus 21 sur 22',
        ])
        const links = HtmlLocator.role('link', { name: 'Voir les jalons', hidden: true })
        assert.deepStrictEqual(
          Arr.map(play.root.all(links), ({ attrs }) => attrs?.['href']),
          [
            MILESTONES,
            '/objectifs?milestones=2026-11-02T18%3A00%3A00.000Z#jalons-2026-11-02T18:00:00.000Z',
          ]
        )
      }).pipe(over(page()))
  )

  test.effect('has three views, one shown at a time, the sentence with it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.expect(HtmlLocator.role('heading', { level: 1 })).toHaveCount(1)
      yield* play.expect(HtmlLocator.role('group', { name: 'Progression' })).toExist()
      yield* play.expect(button('Domaines')).toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(button('Records')).toHaveAttribute('aria-pressed', 'false')
      yield* play.click(button('Records'))
      yield* play.expect(button('Domaines')).toHaveAttribute('aria-pressed', 'false')
      yield* play.expect(button('Records')).toHaveAttribute('aria-pressed', 'true')
      yield* play
        .expect(lead)
        .toHaveText(
          'Ta meilleure semaine pour « Lire vingt livres » compte trois actions validées.'
        )
      yield* play.expect(domains).toBeAbsent()
      yield* play.click(button('Hauts faits'))
      yield* play
        .expect(lead)
        .toHaveText('Tu as obtenu deux hauts faits. Le dernier date du 20 décembre.')
      yield* play.expect(Locator.tag('table')).toBeAbsent()
      yield* play.expect(feats).toHaveCount(6)
    }).pipe(over(page()))
  )

  test.effect(
    'gives the records of each goal, then of the lifts, and nothing it does not have',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
        yield* play.click(button('Records'))
        const cards = Locator.className('game-records')
        assert.deepStrictEqual(textsOf(play, cards), [
          'Apprendre le pianoRecords personnelsMeilleure semaine 4 h 10Série la plus longue 4 semainesSéance la plus longue 1 h 20',
          'Lire vingt livresMeilleure semaine 3 fois',
          'RenfoExerciceChargeForce estiméePresse à cuisses80 kg96 kgMollets debout12,5 kg–Que signifie «\u00A0force estimée\u00A0» ?Une estimation de la charge sur une répétition, calculée à partir du poids et du nombre de répétitions de tes séries.',
        ])
        // The first goal's alone is on paper
        yield* play.expect(Locator.and(cards, Locator.className('game-paper'))).toHaveCount(1)
        yield* play.expect(HtmlLocator.role('rowheader', { name: 'Presse à cuisses' })).toExist()
        // Beside, the latest feat and how to read a level
        assert.deepStrictEqual(
          textsOf(play, Locator.inside(aside, HtmlLocator.role('heading', { level: 2 }))),
          ['Dernier haut fait']
        )
      }).pipe(over(page()))
  )

  test.effect.each([
    { lifts: 12, folded: 0 },
    { lifts: 13, folded: 3 },
  ])('folds $folded of $lifts lifts under the ten heaviest', (told) => {
    const lifts = Arr.makeBy(told.lifts, (index) => ({
      key: `LIFT/${index}`,
      name: `Mouvement ${index + 1}`,
      top_kg: 100 - index,
      e1rm_kg: null,
    }))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.click(button('Records'))
      const rows = Locator.attr('scope', 'row')
      yield* play.expect(rows).toHaveCount(told.lifts)
      yield* play.expect(Locator.inside(Locator.tag('details'), rows)).toHaveCount(told.folded)
      yield* play
        .expect(Locator.text(`Les ${told.folded} autres mouvements`))
        .toHaveCount(told.folded > 0 ? 1 : 0)
    }).pipe(over(page({ records: { goals: [], lifts } })))
  })

  test.effect('counts one week in a row as one', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.click(button('Records'))
      yield* play
        .expect(Locator.className('game-records'))
        .toHaveText(
          'Lire vingt livresRecords personnelsMeilleure semaine 3 foisSérie la plus longue 1 semaine'
        )
    }).pipe(over(page({ records: { goals: [{ ...READING_RECORDS, longest_row: 1 }], lifts: [] } })))
  )

  test.effect('puts the feats earned first, the latest on top, then how far the others are', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.click(button('Hauts faits'))
      assert.deepStrictEqual(textsOf(play, h2), [
        'Hauts faits obtenus',
        'En cours',
        'Ta meilleure semaine',
      ])
      assert.deepStrictEqual(textsOf(play, HtmlLocator.role('heading', { level: 3 })), [
        'Habitude ancrée',
        'Premier jalon',
        'Retour au sommet',
        'Cent heures',
        'Une fois et demie ton poids',
        'Huit semaines de renfo',
      ])
      const earned = Locator.className('game-earned')
      assert.deepStrictEqual(textsOf(play, Locator.inside(earned, Locator.className('kicker'))), [
        'Obtenu le 20 décembre',
        'Obtenu le 20 novembre',
      ])
      // Nothing measures the fifth yet: no figure
      assert.deepStrictEqual(textsOf(play, Locator.className('game-progress')), [
        '0\u00A0sur\u00A02\u00A0semaines',
        '32\u00A0sur\u00A0100\u00A0h',
        '6\u00A0sur\u00A08\u00A0semaines',
      ])
      const drawn = Locator.inside(Locator.className('game-progress'), Locator.tag('i'))
      assert.deepStrictEqual(
        Arr.map(play.root.all(drawn), ({ attrs }) => attrs?.['style']),
        ['--share:0%', '--share:32%', '--share:75%']
      )
    }).pipe(over(page()))
  )

  test.effect(
    'shows the latest of the two other views beside, and leads there with the focus',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
        const cards = Locator.inside(aside, Locator.className('card'))
        // Its week began last
        assert.deepStrictEqual(textsOf(play, cards), [
          'Record personnel · 21 décembreTa meilleure semaine3 foisLire vingt livresTous les records',
          'Dernier haut faitObtenu le 20 décembreHabitude ancréeTu as tenu au moins 80\u00A0% de ton programme pendant quatre semaines de suite.Voir les hauts faits',
          'Comment lire les niveaux ?Le nombre dans chaque anneau indique ton niveau sur dix. Le trait montre le chemin vers le suivant. Chaque domaine avance séparément.Pour un objectif, il faut à la fois assez de pratique et des jalons validés. Les niveaux de sport et de récupération suivent les périodes indiquées.',
        ])
        yield* play.click(button('Voir les hauts faits'))
        yield* play.expect(button('Hauts faits')).toHaveAttribute('aria-pressed', 'true')
        yield* play.expect(button('Hauts faits')).toBeFocused()
        yield* play.expect(button('Voir les hauts faits')).toBeAbsent()
        yield* play.click(button('Tous les records'))
        yield* play.expect(button('Records')).toBeFocused()
        yield* play.expect(button('Tous les records')).toBeAbsent()
      }).pipe(over(page()))
  )

  test.effect.each([
    { best_week: PIANO_RECORDS.best_week, day: '14 décembre', told: '4 h 10', its: ' · 5 séances' },
    // Too short to be a session: no count of them
    {
      best_week: { week: '2026-12-21', times: 0, minutes: 5 },
      day: '21 décembre',
      told: '5 min',
      its: '',
    },
    {
      best_week: { week: '2025-12-15', times: 1, minutes: 60 },
      day: '15 décembre 2025',
      told: '1 h',
      its: ' · 1 séance',
    },
  ])('says how long the latest week was, the $day', ({ best_week, day, told, its }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play
        .expect(Locator.inside(aside, Locator.className('game-paper')))
        .toHaveText(
          `Record personnel · ${day}Ta plus longue semaine${told}Apprendre le piano${its}Tous les records`
        )
    }).pipe(over(page({ records: { goals: [{ ...PIANO_RECORDS, best_week }], lifts: [] } })))
  )

  test.effect('gives the lifts, and a share of the weight to the hundredth, without a goal', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.click(button('Records'))
      yield* play.expect(h2).toHaveText('Renfo')
      yield* play.expect(HtmlLocator.role('rowheader')).toHaveCount(2)
      yield* play.click(button('Hauts faits'))
      yield* play.expect(Locator.className('game-progress')).toHaveText('1,28 sur 1,5 × ton poids')
    }).pipe(
      over(
        page({
          pillars: Arr.drop(VIEW.pillars, 2),
          records: { ...VIEW.records, goals: [] },
          feats: [{ ...HEAVY, state: 'under_way', now: 1.28, target: 1.5, unit: '× ton poids' }],
        })
      )
    )
  )

  test.effect('waits for a first day without a record nor a feat', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.expect(lead).toHaveText('Tes domaines prendront forme au fil des jours.')
      assert.deepStrictEqual(textsOf(play, Locator.className('game-measures')), [
        'En attente des premières données.Voir les jalons',
        'En attente des premières données.',
        'En attente des premières données.',
        'En attente des premières données.',
      ])
      // How to read a level alone beside
      yield* play.expect(Locator.inside(aside, Locator.className('card'))).toHaveCount(1)
      yield* play.click(button('Records'))
      yield* play
        .expect(Locator.className('game-awaited'))
        .toHaveText(
          'Tes recordsTu verras ici la meilleure semaine de chaque objectif en cours et la charge la plus lourde de chaque exercice.Voir les jalons'
        )
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Voir les jalons' }))
        .toHaveAttribute('href', MILESTONES)
      yield* play.click(button('Hauts faits'))
      yield* play.expect(h2).toHaveText('Ton premier haut fait')
      yield* play.expect(text('Commence par valider un jalon de ton objectif.')).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Voir les jalons' }))
        .toHaveAttribute('href', MILESTONES)
      yield* play.expect(feats).toBeAbsent()
    }).pipe(over(page(FRESH)))
  )

  test.effect('says nothing of the goals to who has the strength alone', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.expect(text('Pour un objectif')).toBeAbsent()
      yield* play.click(button('Records'))
      yield* play
        .expect(Locator.className('game-awaited'))
        .toHaveText('Tes recordsTu verras ici la charge la plus lourde de chaque exercice.')
      yield* play.click(button('Hauts faits'))
      yield* play
        .expect(Locator.className('game-awaited'))
        .toHaveText(
          'Ton premier haut faitTu peux obtenir le haut fait « Huit semaines de renfo » en suivant le rythme de ton programme pendant huit semaines de suite.'
        )
      yield* play.expect(text('jalon')).toBeAbsent()
    }).pipe(
      over(
        page({
          pillars: Arr.drop(FRESH.pillars, 1),
          records: { goals: [], lifts: [] },
          feats: [HEAVY, { ...COMEBACK, id: 'strength_block_8w' }],
        })
      )
    )
  )

  test.effect('lists the feats once a domain has its measure, all of them to do', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.click(button('Hauts faits'))
      yield* play.expect(lead).toHaveText('Voici comment obtenir ton premier haut fait.')
      yield* play.expect(h2).toHaveText('En cours')
      yield* play.expect(feats).toHaveCount(2)
    }).pipe(over(page({ records: FRESH.records, feats: [COMEBACK, HEAVY] })))
  )

  test.effect('lists them from the first day to who has no goal yet', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.click(button('Hauts faits'))
      yield* play.expect(h2).toHaveText('En cours')
      yield* play.expect(text('Valide un premier jalon dans un objectif.')).toExist()
      // Nor a milestone to see
      yield* play.click(button('Records'))
      yield* play.expect(text('Voir les jalons')).toBeAbsent()
    }).pipe(over(page({ ...FRESH, pillars: Arr.drop(FRESH.pillars, 1) })))
  )

  test.effect('keeps a feat earned on a page without a measure', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play.click(button('Hauts faits'))
      yield* play.expect(h2).toHaveText('Hauts faits obtenus')
    }).pipe(over(page({ ...FRESH, feats: [FIRST_MILESTONE] })))
  )

  test.effect('is the levels alone while neither the goals nor the strength are on', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression() })
      yield* play
        .expect(lead)
        .toHaveText('Retrouve les chiffres qui déterminent ton niveau dans chaque domaine.')
      yield* play.expect(HtmlLocator.role('group', { name: 'Progression' })).toBeAbsent()
      yield* play.expect(domains).toHaveCount(1)
      yield* play.expect(HtmlLocator.role('button')).toBeAbsent()
    }).pipe(over(page({ pillars: [ENDURANCE], records: { goals: [], lifts: [] }, feats: [] })))
  )
})
