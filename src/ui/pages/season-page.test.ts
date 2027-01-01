// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Deferred, Effect, Layer, Option } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { quoted } from '../../format.ts'
import type { Choices, Season } from '../../game/season.ts'
import type { SeasonsView } from '../../game/seasons.ts'
import { SlugSchema } from '../../races/slug.ts'
import { App } from '../app.ts'
import {
  BOOK_REF,
  LAKE,
  PATHS,
  QUAYS_REF,
  REPORT,
  RUNNING,
  SEASONS,
  SPRING,
  SUMMER,
  TODAY,
  WINTER,
} from '../game/testing-seasons.ts'
import { VIEW } from '../game/testing.ts'
import { Visits } from '../leave.ts'
import { AppRoute, seasonHref } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { SeasonPage } from './season-page.ts'

// A season's form, made up, today Saturday 26 December 2026: its page alone, then the way in and out of it
// through the whole app

type Calls = Parameters<typeof apiOf>[0]

// The whole of it at an address, its history to read
const at = (url: string, calls: Calls = {}, history = Router.memoryHistory(url)) => {
  return {
    history,
    layer: Layer.mergeAll(
      Visits.layer.pipe(Layer.provideMerge(Router.memory({ routes: AppRoute, history }))),
      apiOf({
        Settings: () =>
          Effect.succeed({
            theme: 'refuge' as const,
            features: ['game' as const, 'goals' as const, 'races' as const],
          }),
        Progression: () => Effect.succeed(VIEW),
        Seasons: () => Effect.succeed(SEASONS),
        ...calls,
      })
    ).pipe(Layer.provideMerge(TestHost.layer())),
  }
}
const FORM = '/progression/saison'
// A browser that goes back in its own time: its moves wait for `moved`
const slow = (url: string) => {
  const history = Router.memoryHistory(url)
  let waiting: ReadonlyArray<number> = []
  return {
    history: {
      ...history,
      go: (delta: number) => {
        waiting = [...waiting, delta]
      },
    },
    moved: () => {
      const moves = waiting
      waiting = []
      for (const delta of moves) {
        history.go(delta)
      }
    },
  }
}
const alone = (seasons: Partial<SeasonsView> = {}, calls: Calls = {}) =>
  over(at(FORM, { Seasons: () => Effect.succeed({ ...SEASONS, ...seasons }), ...calls }).layer)

type Search = (typeof AppRoute.cases.Season.Type)['search']
const shown = (search: Search = {}) =>
  HtmlPlay.make(SeasonPage, { route: AppRoute.Season({ search }) })
const opened = HtmlPlay.make(App, Router.props(AppRoute))

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const box = (name: RegExp) => HtmlLocator.role('checkbox', { name })
const alert = HtmlLocator.role('alert')
const status = Locator.inside(Locator.className('season-form'), HtmlLocator.role('status'))
const name = HtmlLocator.label('Nom')
const first = HtmlLocator.label('Début')
const last = HtmlLocator.label('Fin')
const note = HtmlLocator.label('Note (facultative)')
const length = Locator.inside(Locator.className('season-span'), Locator.attr('tabindex', '-1'))
const TWELVE = 'Régler la fin à 12 semaines du début'
const list = Locator.inside(Locator.className('season-choices'), Locator.tag('details'))
const removal = HtmlLocator.role('group', { name: `Supprimer ${quoted(WINTER.name)} ?` })

interface Shown {
  readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<Locator.Node> }
}
const textsOf = ({ root }: Shown, locator: Locator.Locator) =>
  Arr.map(root.all(locator), (node) => Locator.textOf(node))
// The card of the tests, under that of the goals when there is one
const testsOf = (play: Shown) => Arr.last(textsOf(play, Locator.className('season-choices')))

const query = (id: string) => `id=${encodeURIComponent(id)}`
const refused = () => Effect.fail(new Refused({ status: 500, message: 'boom' }))
const NEW_ID = instantOf(Date.parse('2026-12-26T09:00:00.000Z'))
const NEW: Season = {
  ...LAKE,
  id: NEW_ID,
  name: 'Un bel automne',
  from: '2027-07-12',
  to: '2027-10-03',
}

describe('the form', () => {
  test.effect('is a new one’s, twelve weeks long after the last one', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      assert.strictEqual(play.root.head().title, 'Créer une saison')
      yield* play.expect(title('Créer une saison')).toExist()
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('De 4 à 16 semaines, sans chevaucher une autre saison.')
      yield* play.expect(name).toHaveValue('')
      yield* play.expect(first).toHaveValue('2027-07-12')
      yield* play.expect(last).toHaveValue('2027-10-03')
      yield* play.expect(length).toHaveText('12 semaines · 84 jours')
      // Nothing to set: it is twelve weeks already
      yield* play.expect(button(TWELVE)).toBeAbsent()
      yield* play.expect(button('Créer la saison')).toExist()
      yield* play.expect(button('Supprimer la saison')).toBeAbsent()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(alone())
  )

  test.effect('starts today without any season', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(first).toHaveValue(TODAY)
      yield* play.expect(last).toHaveValue('2027-03-19')
    }).pipe(alone({ head: null, ahead: [], past: [] }))
  )

  test.effect('is filled with the season of its address', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      assert.strictEqual(play.root.head().title, 'Modifier la saison')
      yield* play.expect(title('Modifier la saison')).toExist()
      yield* play.expect(name).toHaveValue('Cap sur l’hiver')
      yield* play.expect(first).toHaveValue('2026-11-02')
      yield* play.expect(last).toHaveValue('2027-01-24')
      yield* play.expect(note).toHaveValue('Garder mes matinées pour lire et courir le dimanche.')
      yield* play.expect(box(/^Lire vingt livres/u)).toBeChecked()
      yield* play.expect(box(/^Courir 10 km/u)).toBeChecked()
      yield* play.expect(button('Enregistrer')).toExist()
      yield* play.expect(button('Supprimer la saison')).toExist()
      assert.deepStrictEqual(textsOf(play, Locator.className('season-heading')), [
        'Objectifs en avant2 sur 2',
        'Boss de la saison4 sur 6',
      ])
      // Its tests a line each while their list is closed
      assert.deepStrictEqual(textsOf(play, Locator.className('season-picked')), [
        'Lire le premier chapitre 20 nov.',
        'Cross des bois 6 déc.',
        '10 km des quais 3 janv.',
        'Finir le deuxième livre 10 janv.',
      ])
    }).pipe(alone())
  )

  test.effect.each([
    { of: 'one to come', season: PATHS },
    { of: 'one that is over', season: SPRING },
  ])('is filled with $of', ({ season }) =>
    Effect.gen(function* () {
      const play = yield* shown({ id: season.id })
      yield* play.expect(name).toHaveValue(season.name)
      yield* play.expect(note).toHaveValue('')
    }).pipe(alone())
  )

  test.effect('says that there is none at its address, with the way back', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: NEW_ID })
      yield* play.expect(title('Saison introuvable')).toExist()
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText('Pas de saison à cette adresse. Elle a peut-être été supprimée.')
      yield* play.expect(link('Progression')).toHaveAttribute('href', '/progression')
      yield* play.expect(Locator.className('season-form')).toBeAbsent()
    }).pipe(alone())
  )

  test.effect('has its title over what does not load', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.expect(title('Modifier la saison')).toExist()
      yield* play.expect(alert).toHaveText('Les saisons ne se chargent pas.')
    }).pipe(alone({}, { Seasons: refused }))
  )
})

describe('what is wrong', () => {
  test.effect.each([
    {
      name: 'no name',
      typed: { name: '  ', from: '2027-07-12', to: '2027-10-03' },
      says: 'Donne un nom à ta saison.',
      field: name,
    },
    {
      name: 'no first day',
      typed: { name: 'Un bel automne', from: '', to: '2027-10-03' },
      says: 'Choisis les deux dates de la saison.',
      field: first,
    },
    {
      name: 'a last day before the first',
      typed: { name: 'Un bel automne', from: '2027-07-12', to: '2027-07-01' },
      says: 'La fin doit être après le début de la saison.',
      field: last,
    },
    {
      name: 'less than four weeks',
      typed: { name: 'Un bel automne', from: '2027-07-12', to: '2027-08-07' },
      says: 'Ta saison doit durer de 4 à 16 semaines, soit de 28 à 112 jours.',
      field: last,
    },
    {
      name: 'over another one',
      typed: { name: 'Un bel automne', from: '2027-07-11', to: '2027-10-03' },
      says: 'Ces dates chevauchent « Sur les sentiers » (19 avr. 2027 au 11 juil. 2027). Choisis une autre période.',
      field: first,
    },
  ])('is said under the dates, its field taking the focus: $name', ({ typed, says, field }) =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.type(name, typed.name)
      yield* play.type(first, typed.from)
      yield* play.type(last, typed.to)
      yield* play.submit(name)
      yield* play.expect(alert).toHaveText(says)
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveAttribute('aria-invalid', 'true')
      yield* play.expect(Locator.attr('aria-invalid')).toHaveCount(1)
      // Put right, it is no longer said
      yield* play.type(field, '2027-07-12')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
    }).pipe(alone())
  )

  test.effect('sets the end at twelve weeks from the start, the length taking the focus', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.type(first, '2027-08-02')
      yield* play.expect(length).toHaveText('9 semaines · 63 jours')
      yield* play.submit(name)
      yield* play.expect(alert).toExist()
      yield* play.click(button(TWELVE))
      yield* play.expect(last).toHaveValue('2027-10-24')
      yield* play.expect(length).toHaveText('12 semaines · 84 jours')
      yield* play.expect(length).toBeFocused()
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(button(TWELVE)).toBeAbsent()
    }).pipe(alone())
  )

  test.effect('asks for the start before it sets the end', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.type(first, '')
      yield* play.expect(length).toHaveText('De 4 à 16 semaines')
      yield* play.click(button(TWELVE))
      yield* play.expect(alert).toHaveText('Indique le début de la saison.')
      yield* play.expect(first).toBeFocused()
      yield* play.expect(last).toHaveValue('2027-10-03')
    }).pipe(alone())
  )
})

describe('the goals in front', () => {
  const COOKING = instantOf(Date.parse('2026-10-09T09:00:00.000Z'))
  const goals = [
    ...(SEASONS.choices.goals ?? []),
    { ref: COOKING, name: 'Cuisiner le soir', until: '2027-01-20' },
  ]
  const cooking = box(/^Cuisiner le soir/u)
  const reading = box(/^Lire vingt livres/u)

  test.effect('are two at most, the others waiting, the count said', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.expect(cooking).toBeDisabled()
      yield* play.expect(reading).toBeDisabled(false)
      yield* play.change(reading, { checked: false })
      yield* play.expect(reading).toBeChecked(false)
      yield* play.expect(status).toHaveText('Objectifs sélectionnés, 1 sur 2.')
      yield* play.expect(cooking).toBeDisabled(false)
      yield* play.change(cooking, { checked: true })
      yield* play.expect(cooking).toBeChecked()
      yield* play.expect(status).toHaveText('Objectifs sélectionnés, 2 sur 2.')
      // One on file, unticked, may still be put back
      yield* play.expect(reading).toExist()
      yield* play.expect(reading).toBeDisabled()
    }).pipe(alone({ choices: { ...SEASONS.choices, goals } }))
  )

  test.effect('are those open on the first day typed, and those of the season', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.expect(cooking).toExist()
      yield* play.type(first, '2027-01-21')
      yield* play.expect(cooking).toBeAbsent()
      yield* play.expect(reading).toBeChecked()
      yield* play.type(first, '2027-01-20')
      yield* play.expect(cooking).toExist()
    }).pipe(
      alone({
        choices: {
          ...SEASONS.choices,
          goals: Arr.map(goals, (goal) => ({ ...goal, until: '2027-01-20' })),
        },
      })
    )
  )

  test.effect('keep one on file on offer once it is taken out, closed before the first day', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.change(reading, { checked: false })
      yield* play.expect(reading).toBeChecked(false)
    }).pipe(
      alone({
        choices: {
          ...SEASONS.choices,
          goals: Arr.map(goals, (goal) => ({ ...goal, until: '2026-10-31' })),
        },
      })
    )
  )

  test.effect.each([
    { of: undefined, verb: 'créer' },
    { of: LAKE.id, verb: 'garder' },
  ])('may be none: « $verb »', ({ of, verb }) =>
    Effect.gen(function* () {
      const play = yield* shown({ id: of })
      yield* play
        .expect(Locator.className('season-choices'))
        .toHaveText(
          `Objectifs en avantTu peux ${verb} ta saison sans objectif et en ajouter un plus tard.`
        )
    }).pipe(
      alone({
        ahead: [{ ...LAKE, focus_goals: [] }],
        choices: { goals: [], races: null, milestones: null },
      })
    )
  )
})

describe('the tests', () => {
  test.effect('open on the list when the address leads to it, its line asking for the focus', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id, boss: true })
      yield* play.expect(Locator.attr('id', 'boss')).toHaveAttribute('autofocus', '')
      yield* play.expect(Locator.className('season-picked')).toBeAbsent()
      assert.deepStrictEqual(textsOf(play, Locator.inside(list, Locator.tag('label'))), [
        'Lire le premier chapitre Jalon · 20 nov. 2026',
        'Cross des bois Course · 6 déc. 2026',
        '10 km des quais Course · 3 janv. 2027',
        'Finir le deuxième livre Jalon · 10 janv. 2027',
      ])
    }).pipe(alone())
  )

  test.effect('keep one on file on offer once it is taken out', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.expect(Locator.attr('id', 'boss')).toHaveAttribute('autofocus', false)
      yield* play.fire(list, 'toggle', { open: true })
      const woods = box(/^Cross des bois/u)
      // Its day is no longer within the season
      yield* play.type(first, '2026-12-28')
      yield* play.change(woods, { checked: false })
      yield* play.expect(woods).toBeChecked(false)
      yield* play.expect(status).toHaveText('Boss sélectionnés, 3 sur 6.')
      yield* play.change(woods, { checked: true })
      yield* play.expect(woods).toBeChecked()
      yield* play.expect(status).toHaveText('Boss sélectionnés, 4 sur 6.')
    }).pipe(alone())
  )

  test.effect('are six at most', () => {
    const races = Arr.makeBy(7, (index) => {
      const day = `2027-07-${index + 12}`
      return {
        ref: { kind: 'race' as const, slug: SlugSchema.make(`${day}-tour-du-lac`) },
        name: `Tour ${index + 1}`,
        until: day,
        day,
      }
    })
    return Effect.gen(function* () {
      const play = yield* shown({ boss: true })
      for (const index of Arr.range(1, 6)) {
        yield* play.change(box(new RegExp(`^Tour ${index}`, 'u')), { checked: true })
      }
      yield* play.expect(status).toHaveText('Boss sélectionnés, 6 sur 6.')
      yield* play.expect(box(/^Tour 7/u)).toBeDisabled()
      yield* play.expect(box(/^Tour 6/u)).toBeDisabled(false)
    }).pipe(alone({ choices: { ...SEASONS.choices, races } }))
  })

  test.effect.each([
    {
      off: 'the races',
      choices: { ...SEASONS.choices, races: null },
      says: 'Tu peux choisir jusqu’à six jalons déjà datés.',
      none: 'Aucun jalon daté sur cette période. Tu peux enregistrer la saison sans boss.',
    },
    {
      off: 'the goals',
      choices: { ...SEASONS.choices, goals: null, milestones: null },
      says: 'Tu peux choisir jusqu’à six courses.',
      none: 'Aucune course sur cette période. Tu peux enregistrer la saison sans boss.',
    },
    {
      off: 'nothing',
      choices: SEASONS.choices,
      says: 'Choisis jusqu’à six courses ou jalons déjà datés.',
      none: 'Aucune course ni aucun jalon daté sur cette période. Tu peux enregistrer la saison sans boss.',
    },
  ])('are those of the parts that are on: $off off', ({ choices, says, none }) =>
    Effect.gen(function* () {
      const play = yield* shown({ boss: true })
      assert.deepStrictEqual(
        testsOf(play),
        Option.some(`Boss de la saison0 sur 6${says}Choisir les boss${none}`)
      )
    }).pipe(alone({ choices }))
  )

  test.effect('are left out, and the goals, with both parts off', () => {
    const choices: Choices = { goals: null, races: null, milestones: null }
    return Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.expect(Locator.className('season-choices')).toBeAbsent()
      yield* play.expect(name).toHaveValue('Cap sur l’hiver')
    }).pipe(alone({ choices }))
  })
})

describe('saving', () => {
  test.effect('sends what was typed, and holds the form meanwhile', () => {
    const answered = Deferred.makeUnsafe<true>()
    const sent: Array<unknown> = []
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play.type(name, '  Un bel automne ')
      yield* play.type(note, '   ')
      yield* play.change(box(/^Courir 10 km/u), { checked: true })
      yield* play.submit(name)
      assert.deepStrictEqual(sent, [
        {
          id: null,
          season: {
            name: 'Un bel automne',
            from: '2027-07-12',
            to: '2027-10-03',
            focus_goals: [RUNNING],
            bosses: [],
            note: null,
          },
        },
      ])
      yield* play.expect(name).toHaveAttribute('readonly', '')
      yield* play.expect(note).toHaveAttribute('readonly', '')
      yield* play.expect(button('Créer la saison')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(button('Annuler')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(box(/^Courir 10 km/u)).toHaveAttribute('aria-disabled', 'true')
      // Whatever is pressed meanwhile
      yield* play.change(box(/^Courir 10 km/u), { checked: false })
      yield* play.expect(box(/^Courir 10 km/u)).toBeChecked()
      yield* play.click(button('Annuler'))
      yield* play.submit(name)
      assert.lengthOf(sent, 1)
      yield* Deferred.succeed(answered, true)
    }).pipe(
      alone(
        {},
        {
          SaveSeason: (payload) =>
            Effect.suspend(() => {
              sent.push(payload)
              return Deferred.await(answered).pipe(Effect.as(NEW))
            }),
        }
      )
    )
  })

  test.effect(
    'sends the tests and the goals of a season on file, those ticked since with them',
    () => {
      const sent: Array<unknown> = []
      return Effect.gen(function* () {
        const play = yield* shown({ id: WINTER.id, boss: true })
        yield* play.change(box(/^Lire vingt livres/u), { checked: false })
        yield* play.change(box(/^Cross des bois/u), { checked: false })
        yield* play.change(box(/^Lire le premier chapitre/u), { checked: false })
        yield* play.submit(name)
        assert.deepStrictEqual(sent, [
          {
            id: WINTER.id,
            season: {
              name: WINTER.name,
              from: WINTER.from,
              to: WINTER.to,
              focus_goals: [RUNNING],
              bosses: [QUAYS_REF, BOOK_REF],
              note: WINTER.note,
            },
          },
        ])
      }).pipe(
        alone(
          {},
          {
            SaveSeason: (payload) =>
              Effect.suspend(() => {
                sent.push(payload)
                return Effect.never
              }),
          }
        )
      )
    }
  )

  test.effect('keeps what was typed when the server refuses it, said under the dates', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.type(name, 'Un bel automne')
      yield* play.submit(name)
      yield* play.expect(alert).toHaveText('boom')
      yield* play.expect(name).toHaveValue('Un bel automne')
      yield* play.expect(name).toHaveAttribute('readonly', false)
      yield* play.expect(Locator.attr('aria-invalid')).toBeAbsent()
      yield* play.expect(button('Créer la saison')).toHaveAttribute('aria-disabled', false)
    }).pipe(alone({}, { SaveSeason: refused }))
  )

  const lakeNow = { ...LAKE, name: 'Retour au grand lac' }
  test.effect.each([
    {
      to: 'its sheet, one at the head',
      from: `?${query(WINTER.id)}`,
      saved: WINTER,
      leads: '/progression?said=changed',
      shows: 'La saison a été modifiée.',
    },
    {
      to: 'its line, one to come',
      from: `?${query(LAKE.id)}`,
      saved: lakeNow,
      leads: `/progression?season=${encodeURIComponent(LAKE.id)}&said=changed#saison-${LAKE.id}`,
      shows: 'La saison a été modifiée.',
    },
    {
      to: 'its line, a new one',
      from: '',
      saved: NEW,
      leads: `/progression?season=${encodeURIComponent(NEW_ID)}&said=created#saison-${NEW_ID}`,
      shows: 'La saison a été créée.',
    },
    {
      to: 'its review, one that is over',
      from: `?${query(SPRING.id)}&from=review`,
      saved: SPRING,
      leads: `/progression/bilan?${query(SPRING.id)}&said=changed`,
      shows: 'La saison a été modifiée.',
    },
    {
      to: 'its line, one whose end is no longer over',
      from: `?${query(SPRING.id)}&from=review`,
      saved: { ...SPRING, from: '2027-07-12', to: '2027-10-03' },
      leads: `/progression?season=${encodeURIComponent(SPRING.id)}&said=changed#saison-${SPRING.id}`,
      shows: 'La saison a été modifiée.',
    },
  ])('gives its place in the history to $to', ({ from, saved, leads, shows }) => {
    const { history, layer } = at(`${FORM}${from}`, {
      SaveSeason: () => Effect.succeed(saved),
      SeasonReview: () =>
        Effect.succeed({ today: TODAY, report: { ...REPORT, season: SPRING }, assistant: false }),
      Seasons: () => Effect.succeed({ ...SEASONS, ahead: [...SEASONS.ahead, NEW] }),
    })
    // Not one of the others while it is typed, on file once it is read again
    const isNew = saved.id === NEW_ID
    return Effect.gen(function* () {
      const play = yield* opened
      if (isNew) {
        yield* play.type(first, '2027-10-04')
        yield* play.type(last, '2027-12-26')
      }
      yield* play.type(name, saved.name)
      yield* play.submit(name)
      yield* play.expect(Locator.className('season-notice')).toHaveText(shows)
      assert.deepStrictEqual(history.entries(), [leads])
    }).pipe(over(layer))
  })

  test.effect('goes back to its review only once it is over, not on its last day', () => {
    const endsToday: Season = { ...SPRING, from: '2026-10-05', to: TODAY }
    const { history, layer } = at(`${FORM}?${query(SPRING.id)}&from=review`, {
      Seasons: () => Effect.succeed({ ...SEASONS, head: null }),
      SaveSeason: () => Effect.succeed(endsToday),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.submit(name)
      yield* play.expect(title('Progression')).toExist()
      assert.deepStrictEqual(history.entries(), ['/progression?said=changed'])
    }).pipe(over(layer))
  })
})

describe('deleting', () => {
  test.effect('asks in place first, « Annuler » taking the focus, then giving it back', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.click(button('Supprimer la saison'))
      yield* play
        .expect(removal)
        .toHaveText(
          'Supprimer « Cap sur l’hiver » ?La saison, sa note et son éventuel bilan seront effacés. Tes objectifs, tes courses et tes séances resteront disponibles.AnnulerSupprimer la saison'
        )
      const keep = Locator.inside(removal, button('Annuler'))
      yield* play.expect(keep).toBeFocused()
      yield* play.click(keep)
      yield* play.expect(removal).toBeAbsent()
      yield* play.expect(button('Supprimer la saison')).toBeFocused()
    }).pipe(alone())
  )

  test.effect('says a refusal in the question, that stays', () =>
    Effect.gen(function* () {
      const play = yield* shown({ id: WINTER.id })
      yield* play.click(button('Supprimer la saison'))
      yield* play.click(Locator.inside(removal, button('Supprimer la saison')))
      yield* play.expect(Locator.inside(removal, alert)).toHaveText('boom')
      yield* play.expect(alert).toHaveCount(1)
      yield* play.click(Locator.inside(removal, button('Annuler')))
      yield* play.expect(alert).toBeAbsent()
    }).pipe(alone({}, { DeleteSeason: refused }))
  )

  test.effect('leads to the others, said, the line of those over asking for the focus', () => {
    let view: SeasonsView = SEASONS
    const deleted: Array<string> = []
    const { history, layer } = at(`${FORM}?${query(LAKE.id)}`, {
      Seasons: () => Effect.sync(() => view),
      DeleteSeason: ({ id }) =>
        Effect.sync(() => {
          deleted.push(id)
          view = { ...SEASONS, ahead: [PATHS] }
          return LAKE
        }),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Supprimer la saison'))
      yield* play.click(
        Locator.inside(Locator.className('season-kill'), button('Supprimer la saison'))
      )
      assert.deepStrictEqual(deleted, [LAKE.id])
      yield* play
        .expect(Locator.className('season-notice'))
        .toHaveText('La saison a été supprimée.')
      yield* play
        .expect(Locator.inside(Locator.className('season-archive'), Locator.tag('summary')))
        .toHaveAttribute('autofocus', '')
      yield* play.expect(link(`Modifier la saison ${quoted(LAKE.name)}`)).toBeAbsent()
      assert.deepStrictEqual(history.entries(), ['/progression?said=deleted'])
    }).pipe(over(layer))
  })

  test.effect('never says of the one just deleted that it was not found', () => {
    let view: SeasonsView = SEASONS
    return Effect.gen(function* () {
      const play = yield* shown({ id: LAKE.id })
      yield* play.click(button('Supprimer la saison'))
      yield* play.click(
        Locator.inside(Locator.className('season-kill'), button('Supprimer la saison'))
      )
      yield* play.expect(title('La saison a été supprimée.')).toExist()
      yield* play.expect(Locator.className('lead')).toBeAbsent()
      yield* play.expect(title('Saison introuvable')).toBeAbsent()
    }).pipe(
      alone(
        {},
        {
          Seasons: () => Effect.sync(() => view),
          DeleteSeason: () =>
            Effect.sync(() => {
              view = { ...SEASONS, ahead: [PATHS] }
              return LAKE
            }),
        }
      )
    )
  })

  test.effect('asks again, ready, for a deletion cut on its way by Back then forward', () => {
    let calls = 0
    const { history, layer } = at('/progression', {
      DeleteSeason: () =>
        Effect.suspend(() => {
          calls += 1
          return calls === 1 ? Effect.never : Effect.succeed(LAKE)
        }),
    })
    const question = HtmlLocator.role('group', { name: `Supprimer ${quoted(LAKE.name)} ?` })
    const confirm = Locator.inside(question, button('Supprimer la saison'))
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(`${FORM}?${query(LAKE.id)}`)
      yield* play.click(button('Supprimer la saison'))
      yield* play.click(confirm)
      yield* play.expect(confirm).toHaveAttribute('aria-disabled', 'true')
      yield* router.back
      yield* play.expect(title('Progression')).toExist()
      history.go(1)
      yield* play.expect(confirm).toHaveAttribute('aria-disabled', false)
      yield* play.click(confirm)
      yield* play
        .expect(Locator.className('season-notice'))
        .toHaveText('La saison a été supprimée.')
      assert.strictEqual(calls, 2)
    }).pipe(over(layer))
  })

  test.effect('says it of its own season alone, Back pressed before the next page shows', () => {
    let isGone = false
    const { layer } = at(`${FORM}?${query(LAKE.id)}`, {
      // The page it leads to is still on its way
      Progression: () => Effect.suspend(() => (isGone ? Effect.never : Effect.succeed(VIEW))),
      DeleteSeason: () =>
        Effect.sync(() => {
          isGone = true
          return PATHS
        }),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(`${FORM}?${query(PATHS.id)}`)
      yield* play.expect(name).toHaveValue(PATHS.name)
      yield* play.click(button('Supprimer la saison'))
      yield* play.click(
        Locator.inside(Locator.className('season-kill'), button('Supprimer la saison'))
      )
      yield* router.back
      yield* play.expect(name).toHaveValue(LAKE.name)
      yield* play.expect(title('La saison a été supprimée.')).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('leaving', () => {
  test.effect('goes back to the page before, that says nothing', () => {
    const { history, layer } = at('/progression?said=changed')
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.expect(Locator.className('season-notice')).toExist()
      yield* router.navigate(`${FORM}?${query(WINTER.id)}`)
      yield* play.type(name, 'Autre chose')
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Progression')).toExist()
      yield* play.expect(Locator.className('season-notice')).toBeAbsent()
      assert.strictEqual(history.index(), 0)
    }).pipe(over(layer))
  })

  test.effect('asks for the focus no more on the line of a save it came from', () => {
    const { layer } = at(seasonHref(PATHS.id, 'changed'))
    const saved = link(`Modifier la saison ${quoted(PATHS.name)}`)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.expect(saved).toHaveAttribute('autofocus', '')
      yield* router.navigate(`${FORM}?${query(LAKE.id)}`)
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Progression')).toExist()
      // Its list still open, its line asking for nothing
      yield* play.expect(saved).toHaveAttribute('autofocus', false)
    }).pipe(over(layer))
  })

  test.effect('goes back once, « Annuler » pressed twice before the browser moves', () => {
    const browser = slow('/progression')
    const { history, layer } = at('/progression', {}, browser.history)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate('/progression?said=changed')
      yield* router.navigate(`${FORM}?${query(WINTER.id)}`)
      yield* play.expect(title('Modifier la saison')).toExist()
      yield* play.click(button('Annuler'))
      yield* play.click(button('Annuler'))
      browser.moved()
      yield* play.expect(title('Progression')).toExist()
      assert.strictEqual(history.index(), 1)
    }).pipe(over(layer))
  })

  // Two minutes on the form, the page before is read again: the app keeps the form on screen meanwhile
  const later = (calls: Calls = {}) => {
    let isBack = false
    const { history, layer } = at('/progression', {
      Progression: () => Effect.suspend(() => (isBack ? Effect.never : Effect.succeed(VIEW))),
      ...calls,
    })
    const back = Effect.gen(function* () {
      yield* TestClock.adjust('2 minutes')
      isBack = true
      yield* (yield* Router.Router).back
    })
    return { history, layer, back }
  }

  test.effect('moves nobody with a deletion answered once Back has left its form', () => {
    const answer = Deferred.makeUnsafe<Season>()
    const { history, layer, back } = later({ DeleteSeason: () => Deferred.await(answer) })
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(`${FORM}?${query(WINTER.id)}`)
      yield* play.click(button('Supprimer la saison'))
      yield* play.click(Locator.inside(removal, button('Supprimer la saison')))
      yield* back
      yield* Deferred.succeed(answer, WINTER)
      yield* play.expect(title('La saison a été supprimée.')).toExist()
      assert.deepStrictEqual(history.entries(), ['/progression', `${FORM}?${query(WINTER.id)}`])
      assert.strictEqual(history.index(), 0)
    }).pipe(over(layer))
  })

  test.effect('moves nobody with « Annuler » pressed once Back has left its form', () => {
    const { history, layer, back } = later()
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate('/progression?said=changed')
      yield* router.navigate(`${FORM}?${query(WINTER.id)}`)
      yield* back
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Modifier la saison')).toExist()
      assert.strictEqual(history.index(), 1)
    }).pipe(over(layer))
  })

  test.effect('goes to Progression from a form opened by its own address', () => {
    const { history, layer } = at(`${FORM}?${query(WINTER.id)}`)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Annuler'))
      yield* play.expect(title('Progression')).toExist()
      assert.deepStrictEqual(history.entries(), ['/progression'])
    }).pipe(over(layer))
  })

  test.effect(
    'keeps what was typed for the way forward, a call cut on the way ready to be sent again',
    () => {
      let calls = 0
      const { history, layer } = at('/progression', {
        SaveSeason: () =>
          Effect.suspend(() => {
            calls += 1
            return calls === 1 ? Effect.never : Effect.succeed({ ...WINTER, name: 'Grand hiver' })
          }),
      })
      return Effect.gen(function* () {
        const play = yield* opened
        const router = yield* Router.Router
        yield* router.navigate(`${FORM}?${query(WINTER.id)}`)
        yield* play.type(name, 'Grand hiver')
        yield* play.submit(name)
        yield* play.expect(button('Enregistrer')).toHaveAttribute('aria-disabled', 'true')
        yield* router.back
        yield* play.expect(title('Progression')).toExist()
        history.go(1)
        yield* play.expect(title('Modifier la saison')).toExist()
        yield* play.expect(name).toHaveValue('Grand hiver')
        yield* play.expect(button('Enregistrer')).toHaveAttribute('aria-disabled', false)
        yield* play.submit(name)
        yield* play
          .expect(Locator.className('season-notice'))
          .toHaveText('La saison a été modifiée.')
        assert.strictEqual(calls, 2)
      }).pipe(over(layer))
    }
  )
})

test.effect('says what was done at its address alone, come back by Back or its link', () => {
  let saves = 0
  const { layer } = at('/progression', {
    SaveSeason: () =>
      Effect.sync(() => {
        saves += 1
        return saves === 1 ? LAKE : PATHS
      }),
  })
  const notice = Locator.className('season-notice')
  return Effect.gen(function* () {
    const play = yield* opened
    const router = yield* Router.Router
    yield* router.navigate(`${FORM}?${query(LAKE.id)}`)
    yield* play.submit(name)
    yield* play.expect(notice).toHaveText('La saison a été modifiée.')
    yield* router.navigate(`${FORM}?${query(PATHS.id)}`)
    yield* play.submit(name)
    yield* play.expect(notice).toHaveText('La saison a été modifiée.')
    // Back where the first one was said
    yield* router.back
    yield* play.expect(title('Progression')).toExist()
    yield* play.expect(notice).toBeAbsent()
    yield* router.navigate(seasonHref(PATHS.id, 'changed'))
    yield* play.expect(notice).toExist()
    // The page's own link, in the navigation
    yield* router.navigate(AppRoute.Progression.href())
    yield* play.expect(notice).toBeAbsent()
  }).pipe(over(layer))
})

test.effect(
  'is each season’s own: Back from one’s form to another’s keeps nothing typed for it',
  () => {
    const { layer } = at(`${FORM}?${query(WINTER.id)}`)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.type(name, 'Grand hiver')
      yield* router.push(AppRoute.Season({ search: { id: SUMMER.id } }))
      yield* play.expect(name).toHaveValue(SUMMER.name)
      yield* router.back
      yield* play.expect(name).toHaveValue('Grand hiver')
      yield* router.push(AppRoute.Season({ search: { id: LAKE.id } }))
      yield* play.expect(name).toHaveValue(LAKE.name)
    }).pipe(over(layer))
  }
)
