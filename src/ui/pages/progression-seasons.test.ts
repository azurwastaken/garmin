// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { quoted, unbroken } from '../../format.ts'
import type { SeasonSeen, SeasonsView } from '../../game/seasons.ts'
import {
  BOOK,
  CHAPTER,
  GONE,
  LAKE,
  NO_SEASON,
  PATHS,
  QUAYS,
  SEASONS,
  SPRING,
  SUMMER,
  UNDER_WAY,
  WINTER,
  WOODS,
} from '../game/testing-seasons.ts'
import { VIEW } from '../game/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { ProgressionPage } from './progression-page.ts'

// The seasons over the levels of /progression, on a test host, made up, today Saturday 26 December 2026

const page = (seasons: Partial<SeasonsView> = {}, calls: Parameters<typeof apiOf>[0] = {}) =>
  over(
    apiOf({
      Progression: () => Effect.succeed(VIEW),
      Seasons: () => Effect.succeed({ ...SEASONS, ...seasons }),
      ...calls,
    }).pipe(Layer.provideMerge(TestHost.layer()))
  )
const headed = (head: Partial<SeasonSeen>, seasons: Partial<SeasonsView> = {}) =>
  page({ head: { ...UNDER_WAY, ...head }, ...seasons })

type Search = (typeof AppRoute.cases.Progression.Type)['search']
const shown = (search: Search = {}) =>
  HtmlPlay.make(ProgressionPage, { route: AppRoute.Progression({ search }) })

const lead = Locator.className('lead')
const sheet = Locator.className('season-paper')
const tests = Locator.className('season-bosses')
const levels = Locator.className('game-grid')
const link = (name: string) => HtmlLocator.role('link', { name })
const folds = (within: string) => Locator.inside(Locator.className(within), Locator.tag('summary'))
const EDIT = `/progression/saison?id=${encodeURIComponent(WINTER.id)}`
const editOf = (name: string) => link(`Modifier la saison ${quoted(name)}`)
// The trail's two lines
const WALKED = Locator.attr('stroke-width', '2.8')
const TO_COME = Locator.attr('stroke-dasharray', '3 5')

interface Shown {
  readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<Locator.Node> }
}
const textsOf = ({ root }: Shown, locator: Locator.Locator) =>
  Arr.map(root.all(locator), (node) => Locator.textOf(node))
const attrsOf = ({ root }: Shown, locator: Locator.Locator, name: string) =>
  Arr.map(root.all(locator), ({ attrs }) => attrs?.[name])

describe('the season at the head', () => {
  test.effect('is on its sheet, under way, beside its tests and over the levels', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(lead).toHaveText('Ton prochain rendez-vous est dans 8 jours.')
      yield* play
        .expect(sheet)
        .toHaveText(
          'Saison en coursCap sur l’hiverModifierDu 2 nov. 2026 au 24 janv. 2027Semaine 8 sur 12 29 jours restantsGarder mes matinées pour lire et courir le dimanche.2 objectifs en avantLire vingt livresCourir 10 km'
        )
      yield* play.expect(editOf('Cap sur l’hiver')).toHaveAttribute('href', EDIT)
      yield* play.expect(tests).toExist()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Ta progression' })).toExist()
      yield* play.expect(link('Nouvelle saison')).toHaveAttribute('href', '/progression/saison')
      yield* play.expect(levels).toExist()
      yield* play.expect(Locator.className('season-notice')).toBeAbsent()
    }).pipe(page())
  )

  test.effect('draws its trail, a point a week, hidden from a screen reader', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      const relief = Locator.className('season-relief')
      yield* play.expect(relief).toHaveAttribute('aria-hidden', 'true')
      const dots = Locator.inside(relief, Locator.attr('stroke-width', '2'))
      // Eight walked, the present one ringed, four to come
      yield* play.expect(dots).toHaveCount(13)
      yield* play.expect(Locator.and(dots, Locator.attr('fill', 'currentColor'))).toHaveCount(8)
      yield* play.expect(Locator.and(dots, Locator.attr('r', '10'))).toHaveCount(1)
      yield* play.expect(Locator.inside(relief, WALKED)).toHaveCount(1)
      yield* play.expect(Locator.inside(relief, TO_COME)).toHaveCount(1)
    }).pipe(page())
  )

  test.effect('counts its next test down, with what was done for it and how it is counted', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play
        .expect(Locator.className('boss-now'))
        .toHaveText(
          'Prochain bossJ-8Dans 8 jours10 km des quaisCourse · 3 janvier10 kmDepuis le début de la saison 18 sur 21 sortiesVoir la préparationLe total réunit les sorties déjà faites depuis le début de la saison et celles qui restent au calendrier avant la course.'
        )
      assert.deepStrictEqual(
        attrsOf(play, Locator.inside(Locator.className('boss-now'), Locator.tag('i')), 'style'),
        ['--share:86%']
      )
    }).pipe(page())
  )

  test.effect('folds the others, those to come first, then the latest decided', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      assert.deepStrictEqual(textsOf(play, Locator.className('boss-fold')), [
        'Finir le deuxième livre Jalon · 10 janvier J-15Dans 15 joursLire vingt livresDepuis le début de la saison 14 h sur 16 h 40',
        'Cross des bois Course · 6 décembre Manqué8 kmLa date est passée sans résultat enregistré.Depuis le début de la saison 9 sorties',
        'Lire le premier chapitre Jalon · 20 novembre VaincuLire vingt livresTu as validé ce jalon le 20 novembre.Depuis le début de la saison 8 h',
      ])
      assert.deepStrictEqual(attrsOf(play, Locator.className('boss-status'), 'data-state'), [
        'ahead',
        'ahead',
        'missed',
        'defeated',
      ])
    }).pipe(page())
  )

  test.effect('says one that is gone, and leads to the list of the tests', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play
        .expect(Locator.className('boss-fold'))
        .toHaveText(
          'Course indisponible IntrouvableLa course liée est introuvable. Tu peux modifier la saison pour choisir une autre course.Modifier la saison'
        )
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Modifier la saison', hidden: true }))
        .toHaveAttribute('href', `${EDIT}&boss=true#boss`)
    }).pipe(headed({ bosses: [QUAYS, GONE] }))
  )

  test.effect.each([
    { bosses: [CHAPTER, WOODS], name: 'Aucun boss en attente', words: 'Modifier les boss' },
    { bosses: [], name: 'Aucune échéance choisie', words: 'Choisir un boss' },
  ])('leads to its tests when none is to come: $name', ({ bosses, name, words }) =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(lead).toHaveText('Tu avances à ton rythme cette saison.')
      yield* play.expect(HtmlLocator.role('heading', { name })).toExist()
      yield* play.expect(link(words)).toHaveAttribute('href', `${EDIT}&boss=true#boss`)
      yield* play.expect(Locator.className('boss-fold')).toHaveCount(bosses.length)
    }).pipe(headed({ bosses, season: { ...WINTER, bosses: Arr.map(bosses, ({ ref }) => ref) } }))
  )

  test.effect.each([
    { off: 'the part of its tests', choices: { ...SEASONS.choices, races: null }, refs: WINTER },
    {
      off: 'both parts',
      choices: { ...SEASONS.choices, races: null, milestones: null },
      refs: { ...WINTER, bosses: [] },
    },
  ])('is its sheet alone while $off are off', ({ choices, refs }) =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(sheet).toExist()
      yield* play.expect(tests).toBeAbsent()
    }).pipe(headed({ bosses: [], season: refs }, { choices }))
  )

  test.effect('tells when the next one begins', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(lead).toHaveText('Ta prochaine saison commence le 25 janvier.')
      yield* play
        .expect(sheet)
        .toHaveText(
          'Prochaine saisonRetour au lacModifierDu 25 janvier au 18 avril 2027Début dans 30 jours'
        )
      // Not a point of its trail walked
      yield* play.expect(Locator.inside(sheet, WALKED)).toBeAbsent()
      yield* play.expect(Locator.inside(sheet, TO_COME)).toHaveCount(1)
    }).pipe(
      headed({
        season: LAKE,
        time: { weeks: 12, state: 'ahead', in_days: 30 },
        focus: [],
        bosses: [],
      })
    )
  )

  test.effect.each([
    { review: null, says: 'Ton bilan est prêt à compléter.', leads: 'Faire le bilan' },
    { review: SUMMER.review, says: 'Bilan enregistré', leads: 'Lire le bilan' },
  ])('is one sheet across once over: $says', ({ review, says, leads }) =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play
        .expect(Locator.className('season-finished'))
        .toHaveText(
          `Saison terminéeAu fil de l’étéDu 29 juin au 20 septembreModifier la saison${says}${leads}`
        )
      yield* play
        .expect(link(leads))
        .toHaveAttribute('href', `/progression/bilan?id=${encodeURIComponent(SUMMER.id)}`)
      // Opened from here, its form comes back here
      yield* play
        .expect(editOf('Au fil de l’été'))
        .toHaveAttribute('href', `/progression/saison?id=${encodeURIComponent(SUMMER.id)}`)
      yield* play.expect(tests).toBeAbsent()
      yield* play.expect(link('Nouvelle saison')).toExist()
    }).pipe(
      headed({
        season: { ...SUMMER, review },
        time: { weeks: 12, state: 'over' },
        focus: [],
        bosses: [],
      })
    )
  )
})

describe('the others', () => {
  const next = Locator.className('season-queue')
  const past = Locator.className('season-archive')

  test.effect('are the next one, those after it folded, and those over', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play
        .expect(next)
        .toHaveText(
          'À venirRetour au lac Du 25 janv. 2027 au 18 avr. 2027ModifierVoir l’autre saison à venirSur les sentiers Du 19 avr. 2027 au 11 juil. 2027Modifier'
        )
      yield* play
        .expect(past)
        .toHaveText(
          'Saisons passéesAu fil de l’été Du 29 juin 2026 au 20 sept. 2026 Lire le bilanUn printemps dehors Du 30 mars 2026 au 21 juin 2026 Faire le bilan'
        )
      yield* play.expect(editOf('Retour au lac')).toExist()
      // Both folds closed
      yield* play.expect(editOf('Sur les sentiers')).toBeAbsent()
      yield* play.expect(editOf('Au fil de l’été')).toBeAbsent()
      const later = Locator.inside(next, Locator.tag('details'))
      yield* play.fire(later, 'toggle', { open: true })
      yield* play.expect(folds('season-queue')).toHaveText('Replier les saisons suivantes')
      yield* play.expect(editOf('Sur les sentiers')).toExist()
      yield* play.fire(Locator.inside(past, Locator.tag('details')), 'toggle', { open: true })
      yield* play.expect(editOf('Un printemps dehors')).toExist()
    }).pipe(page())
  )

  test.effect('counts those after the next', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(folds('season-queue')).toHaveText('Voir les 2 autres saisons à venir')
    }).pipe(page({ ahead: [LAKE, PATHS, { ...PATHS, id: WINTER.id }] }))
  )

  test.effect('are not drawn when there are none', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(Locator.className('season-lists')).toBeAbsent()
    }).pipe(page({ ahead: [], past: [] }))
  )

  test.effect('open on the season just saved, its pencil asking for the focus', () =>
    Effect.gen(function* () {
      const play = yield* shown({ season: PATHS.id, said: 'created' })
      yield* play.expect(Locator.className('season-notice')).toHaveText('La saison a été créée.')
      yield* play.expect(editOf('Sur les sentiers')).toHaveAttribute('autofocus', '')
      yield* play.expect(Locator.attr('id', `saison-${PATHS.id}`)).toExist()
      yield* play.expect(editOf('Au fil de l’été')).toBeAbsent()
      yield* play.expect(Locator.attr('autofocus')).toHaveCount(1)
    }).pipe(page())
  )

  test.effect('leave those after the next folded once the next one was saved', () =>
    Effect.gen(function* () {
      const play = yield* shown({ season: LAKE.id, said: 'changed' })
      yield* play.expect(editOf('Retour au lac')).toHaveAttribute('autofocus', '')
      yield* play.expect(editOf('Sur les sentiers')).toBeAbsent()
    }).pipe(page())
  )

  test.effect('open on one that is over', () =>
    Effect.gen(function* () {
      const play = yield* shown({ season: SPRING.id, said: 'changed' })
      yield* play.expect(editOf('Un printemps dehors')).toHaveAttribute('autofocus', '')
      yield* play.expect(editOf('Sur les sentiers')).toBeAbsent()
    }).pipe(page())
  )

  test.effect('open on those over once one was deleted, their line asking for the focus', () =>
    Effect.gen(function* () {
      const play = yield* shown({ said: 'deleted' })
      yield* play
        .expect(Locator.className('season-notice'))
        .toHaveText('La saison a été supprimée.')
      yield* play.expect(folds('season-archive')).toHaveAttribute('autofocus', '')
      yield* play.expect(editOf('Un printemps dehors')).toExist()
      // Closed by hand, they stay so
      yield* play.fire(Locator.inside(past, Locator.tag('details')), 'toggle', { open: false })
      yield* play.expect(editOf('Un printemps dehors')).toBeAbsent()
    }).pipe(page())
  )
})

describe('without a season', () => {
  test.effect('offers to create one, over the levels and their own sentence', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(lead).toHaveText('Tu as cumulé 32 h sur « Apprendre le piano ».')
      yield* play
        .expect(Locator.className('season-none'))
        .toHaveText(
          'Ta première saisonChoisis tes rendez-vous pour les semaines à venir.Créer une saison'
        )
      yield* play.expect(link('Créer une saison')).toHaveAttribute('href', '/progression/saison')
      yield* play.expect(link('Nouvelle saison')).toBeAbsent()
      yield* play.expect(levels).toExist()
    }).pipe(page(NO_SEASON))
  )

  test.effect('says once in its sentence that the last one was deleted', () =>
    Effect.gen(function* () {
      const play = yield* shown({ said: 'deleted' })
      yield* play.expect(lead).toHaveText('La saison a été supprimée.')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Une nouvelle saison' })).toExist()
      yield* play.expect(Locator.className('season-notice')).toBeAbsent()
    }).pipe(page(NO_SEASON))
  )
})

describe('the two reads', () => {
  const refused = () => Effect.fail(new Refused({ status: 500, message: 'boom' }))
  const alert = HtmlLocator.role('alert')

  test.effect('wait for each other', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(Locator.text('Chargement…')).toHaveCount(1)
      yield* play.expect(levels).toBeAbsent()
    }).pipe(page({}, { Seasons: () => Effect.never }))
  )

  test.effect('leave the levels whole when the seasons do not load', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(alert).toHaveText('Les saisons ne se chargent pas.')
      yield* play.expect(lead).toHaveText('Tu as cumulé 32 h sur « Apprendre le piano ».')
      yield* play.expect(levels).toExist()
      yield* play.expect(link('Nouvelle saison')).toBeAbsent()
    }).pipe(page({}, { Seasons: refused }))
  )

  test.effect('leave the season whole when the levels do not load', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(alert).toHaveText('La progression ne se charge pas.')
      yield* play.expect(lead).toHaveText('Ton prochain rendez-vous est dans 8 jours.')
      yield* play.expect(sheet).toExist()
      yield* play.expect(tests).toExist()
    }).pipe(page({}, { Progression: refused }))
  )
})

test.effect('keeps the season’s sentence and the open lists while the levels’ view changes', () =>
  Effect.gen(function* () {
    const play = yield* shown()
    yield* play.fire(
      Locator.inside(Locator.className('season-archive'), Locator.tag('details')),
      'toggle',
      { open: true }
    )
    yield* play.click(HtmlLocator.role('button', { name: 'Records' }))
    yield* play.expect(Locator.className('game-records')).toHaveCount(3)
    yield* play.expect(lead).toHaveText('Ton prochain rendez-vous est dans 8 jours.')
    yield* play.expect(editOf('Un printemps dehors')).toExist()
    // Nothing of a sentence cut at its figures
    assert.deepStrictEqual(textsOf(play, lead), [
      unbroken('Ton prochain rendez-vous est dans 8 jours.'),
    ])
  }).pipe(headed({ bosses: [QUAYS, BOOK] }))
)
