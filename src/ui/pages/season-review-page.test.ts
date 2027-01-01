// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Deferred, Effect, Layer, String as Str } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { quoted } from '../../format.ts'
import type { SeasonReport } from '../../game/season-report.ts'
import type { Season } from '../../game/season.ts'
import { App } from '../app.ts'
import { QUAYS_REF, RAN, RECORDS, REPORT, SEASONS, WINTER, WOODS } from '../game/testing-seasons.ts'
import { VIEW } from '../game/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

import { SeasonReviewPage } from './season-review-page.ts'

// The review of a season that is over, made up, read on Monday 25 January 2027: its page alone, then through
// the whole app

type Calls = Parameters<typeof apiOf>[0]

const READ_ON = '2027-01-25'
const REVIEW = '/progression/bilan'
const query = (id: string) => `id=${encodeURIComponent(id)}`

// A server that keeps what is written of it
const serverOf = (over_: Partial<SeasonReport> = {}, assistant = true) => {
  let report: SeasonReport = { ...REPORT, ...over_ }
  const saved: Array<unknown> = []
  const calls: Calls = {
    SeasonReview: () => Effect.sync(() => ({ today: READ_ON, report, assistant })),
    SaveSeason: ({ id, season }) =>
      Effect.sync(() => {
        saved.push({ id, season })
        const review = { written_on: READ_ON, summary: season.review ?? '' }
        report = { ...report, season: { ...report.season, review } }
        return report.season
      }),
  }
  return { calls, saved }
}

const at = (url: string, calls: Calls) => {
  const history = Router.memoryHistory(url)
  return {
    history,
    layer: Layer.mergeAll(
      Router.memory({ routes: AppRoute, history }),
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
const alone = (calls: Calls) => over(at(REVIEW, calls).layer)
const read = (report: Partial<SeasonReport> = {}, calls: Calls = {}, assistant = true) =>
  alone({ ...serverOf(report, assistant).calls, ...calls })

type Search = (typeof AppRoute.cases.SeasonReview.Type)['search']
const shown = (search: Search = {}) =>
  HtmlPlay.make(SeasonReviewPage, {
    route: AppRoute.SeasonReview({ search: { id: WINTER.id, ...search } }),
  })
const opened = HtmlPlay.make(App, Router.props(AppRoute))

const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const lead = Locator.className('lead')
const alert = HtmlLocator.role('alert')
const status = Locator.inside(Locator.className('season-copy'), HtmlLocator.role('status'))
const card = Locator.className('season-review')
const field = HtmlLocator.label('Bilan de la saison')
const withClaude = Locator.inside(card, Locator.tag('details'))
const results = Locator.className('season-results')

interface Shown {
  readonly root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<Locator.Node> }
}
const textsOf = ({ root }: Shown, locator: Locator.Locator) =>
  Arr.map(root.all(locator), (node) => Locator.textOf(node))

const refused = () => Effect.fail(new Refused({ status: 500, message: 'boom' }))
const REVIEWED: Season = {
  ...WINTER,
  review: { written_on: '2027-01-26', summary: 'Lire le matin me va bien.' },
}

describe('a season that is over', () => {
  test.effect('is said in a sentence, over its sheet, its goals, its tests and its records', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      assert.strictEqual(play.root.head().title, 'Bilan de saison')
      yield* play.expect(title('Bilan de saison')).toExist()
      yield* play
        .expect(lead)
        .toHaveText('Tu as terminé ta saison avec trois boss vaincus et trois records personnels.')
      yield* play
        .expect(Locator.className('season-paper'))
        .toHaveText(
          'Saison terminéeCap sur l’hiverDu 2 nov. 2026 au 24 janv. 2027Modifier la saison12 semainesGarder mes matinées pour lire et courir le dimanche.2 objectifs en avantLire vingt livresCourir 10 km'
        )
      yield* play
        .expect(link(`Modifier la saison ${quoted(WINTER.name)}`))
        .toHaveAttribute('href', `/progression/saison?${query(WINTER.id)}&from=review`)
      // The same address as a save's, what was done apart: those over open on it
      yield* play
        .expect(link('Retour à Progression'))
        .toHaveAttribute(
          'href',
          `/progression?season=${encodeURIComponent(WINTER.id)}#saison-${WINTER.id}`
        )
      yield* play.expect(Locator.className('season-notice')).toBeAbsent()
    }).pipe(read())
  )

  test.effect('counts what was held of each goal, then what a change did to it', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      const held = Locator.inside(
        Locator.className('season-summary'),
        Locator.and(results, Locator.not(Locator.className('season-records')))
      )
      assert.deepStrictEqual(Arr.take(textsOf(play, held), 1), [
        'Régularité par objectifLire vingt livres 48 sur 60séances tenuesCourir 10 km 30 sur 36séances tenuesAvant et après le changementPour «\u00A0Lire\u00A0», tu as tenu 6 séances sur 10 après le café, puis 8 sur 10 après le déjeuner.Écart de régularité +20 points',
      ])
      // The change is in sight at once, and folds away
      const change = Locator.inside(
        results,
        Locator.and(HtmlLocator.role('paragraph'), Locator.className('dose-text'))
      )
      yield* play.expect(change).toHaveCount(1)
      yield* play.fire(Locator.inside(held, Locator.tag('details')), 'toggle', { open: false })
      yield* play.expect(change).toBeAbsent()
    }).pipe(read())
  )

  test.effect('says how each test ended, the latest first', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(HtmlLocator.role('heading', { name: '3 boss vaincus sur 4' })).toExist()
      assert.deepStrictEqual(textsOf(play, Locator.className('boss-read')), [
        'Finir le deuxième livre 10 janvier Vaincu',
        '10 km des quais 3 janvier · 49 min 38 Vaincu',
        'Cross des bois 6 décembre Manqué',
        'Lire le premier chapitre 20 novembre Vaincu',
      ])
    }).pipe(read())
  )

  test.effect('says one that is gone without a day', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(HtmlLocator.role('heading', { name: 'Boss de la saison' })).toExist()
      assert.deepStrictEqual(textsOf(play, Locator.className('boss-read')), [
        'Cross des bois 6 décembre Manqué',
        'Course indisponible Introuvable',
      ])
    }).pipe(read({ bosses: [{ ref: QUAYS_REF, state: 'missing' }, WOODS] }))
  )

  test.effect('shows three records, the others in a list that says how to fold it again', () => {
    const press = { kind: 'lift' as const, title: 'Rowing assis', kg: 60 }
    return Effect.gen(function* () {
      const play = yield* shown()
      const records = Locator.className('season-records')
      yield* play
        .expect(records)
        .toHaveText(
          'Records de la saison5 au totalMeilleure semaine 3 h 20Séance la plus longue 1 h 20Presse à cuisses 82,5 kgVoir les 2 autres recordsRowing assis 60 kgRowing assis 60 kg'
        )
      const more = Locator.inside(records, Locator.tag('details'))
      yield* play.fire(more, 'toggle', { open: true })
      yield* play
        .expect(Locator.inside(records, Locator.tag('summary')))
        .toHaveText('Replier la liste')
    }).pipe(read({ records: [...RECORDS, press, press] }))
  })

  test.effect('counts no total for three records or less', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      const records = Locator.className('season-records')
      yield* play
        .expect(records)
        .toHaveText(
          'Records de la saisonMeilleure semaine 3 h 20Séance la plus longue 1 h 20Presse à cuisses 82,5 kg'
        )
    }).pipe(read())
  )

  test.effect('leaves out a card with nothing in it', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(results).toBeAbsent()
      yield* play
        .expect(lead)
        .toHaveText('Ta saison s’est terminée le 24 janvier. Que veux-tu en retenir ?')
      yield* play.expect(card).toExist()
    }).pipe(read({ held: [], bosses: [], records: [], focus: [] }))
  )

  test.effect('says nothing of a change when there was none', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(Locator.inside(results, Locator.tag('details'))).toBeAbsent()
    }).pipe(read({ held: [RAN], records: [] }))
  )

  test.effect('says once that it was just changed', () =>
    Effect.gen(function* () {
      const play = yield* shown({ said: 'changed' })
      yield* play.expect(Locator.className('season-notice')).toHaveText('La saison a été modifiée.')
    }).pipe(read())
  )
})

describe('nothing to read', () => {
  const lost = (play: Effect.Success<ReturnType<typeof shown>>) =>
    Effect.gen(function* () {
      yield* play.expect(title('Bilan introuvable')).toExist()
      yield* play.expect(lead).toHaveText('Pas de saison terminée à cette adresse.')
      yield* play.expect(link('Progression')).toHaveAttribute('href', '/progression')
      yield* play.expect(card).toBeAbsent()
    })

  test.effect('is said of a season gone, or not over', () =>
    Effect.gen(function* () {
      yield* lost(yield* shown())
    }).pipe(
      alone({
        SeasonReview: () => Effect.succeed({ today: READ_ON, report: null, assistant: true }),
      })
    )
  )

  test.effect('is said of an address without a season, that asks for nothing', () =>
    Effect.gen(function* () {
      yield* lost(yield* shown({ id: undefined }))
    }).pipe(alone({}))
  )

  test.effect('keeps its title over what does not load', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(title('Bilan de saison')).toExist()
      yield* play.expect(alert).toHaveText('Le bilan ne se charge pas.')
    }).pipe(alone({ SeasonReview: refused }))
  )
})

describe('written by hand', () => {
  test.effect('opens its field with the focus, and puts back what is on file', () => {
    const { calls, saved } = serverOf()
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play
        .expect(card)
        .toHaveText(
          /^Ton bilanQu’est-ce qui a changé pour toi pendant cette saison \?Écrire mon bilan/u
        )
      yield* play.click(button('Écrire mon bilan'))
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveAttributes({ maxlength: '2000', required: '' })
      yield* play.expect(Locator.className('season-count')).toHaveText('0 sur 2 000 caractères')
      yield* play.type(field, '  Lire le matin me va bien. ')
      yield* play.expect(Locator.className('season-count')).toHaveText('28 sur 2 000 caractères')
      yield* play.submit(field)
      assert.deepStrictEqual(saved, [
        { id: WINTER.id, season: { review: 'Lire le matin me va bien.' } },
      ])
      yield* play
        .expect(card)
        .toHaveText(
          'Enregistré le 25 janvierTon bilanLire le matin me va bien.Préparer la prochaine saison'
        )
      yield* play.expect(status).toHaveText('Bilan enregistré.')
      yield* play.expect(button('Modifier le bilan')).toBeFocused()
      yield* play
        .expect(link('Préparer la prochaine saison'))
        .toHaveAttribute('href', '/progression/saison')
    }).pipe(alone(calls))
  })

  test.effect('changes the one on file, « Annuler » leaving it as it was', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(card).toHaveText(/^Enregistré le 26 janvier/u)
      yield* play.click(button('Modifier le bilan'))
      yield* play.expect(field).toHaveValue('Lire le matin me va bien.')
      yield* play.type(field, 'Autre chose')
      yield* play.click(button('Annuler'))
      yield* play.expect(card).toHaveText(/Lire le matin me va bien\./u)
      yield* play.expect(button('Modifier le bilan')).toBeFocused()
      yield* play.expect(status).toHaveText('')
    }).pipe(read({ season: REVIEWED }))
  )

  test.effect('gives the focus back to its button on « Annuler »', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.click(button('Écrire mon bilan'))
      yield* play.click(button('Annuler'))
      yield* play.expect(button('Écrire mon bilan')).toBeFocused()
    }).pipe(read())
  )

  test.effect('asks for a text before it is sent', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.click(button('Écrire mon bilan'))
      yield* play.type(field, '   ')
      yield* play.submit(field)
      yield* play.expect(alert).toHaveText('Écris ton bilan avant de l’enregistrer.')
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveAttribute('aria-invalid', 'true')
      yield* play.type(field, 'Voilà')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(field).toHaveAttribute('aria-invalid', false)
    }).pipe(read())
  )

  test.effect('holds what was typed while it is saved, and after a refusal', () => {
    const answered = Deferred.makeUnsafe<true>()
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play.click(button('Écrire mon bilan'))
      yield* play.type(field, 'Voilà')
      yield* play.submit(field)
      yield* play.expect(field).toHaveAttribute('readonly', '')
      yield* play.expect(button('Enregistrer le bilan')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Annuler'))
      yield* play.expect(field).toHaveValue('Voilà')
      yield* Deferred.succeed(answered, true)
      yield* play.expect(alert).toHaveText('boom')
      yield* play.expect(field).toHaveValue('Voilà')
      yield* play.expect(field).toHaveAttribute('readonly', false)
      yield* play.expect(field).toHaveAttribute('aria-invalid', false)
    }).pipe(read({}, { SaveSeason: () => Deferred.await(answered).pipe(Effect.andThen(refused)) }))
  })
})

describe('with Claude', () => {
  const ask = 'Rédiger le bilan avec Claude'

  test.effect('says what leaves, before anything is asked', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(button(ask)).toBeAbsent()
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.expect(button(ask)).toExist()
      yield* play
        .expect(withClaude)
        .toHaveText(
          'Avec ClaudeClaude peut préparer un brouillon que tu pourras relire et modifier.Le bilan chiffré de ta saison, tes objectifs, tes boss, tes records et les changements de méthode partent chez Anthropic. Anthropic garde l’échange 30 jours, ou 5 ans si ton compte Claude autorise l’entraînement (le réglage).Rédiger le bilan avec Claude'
        )
    }).pipe(read())
  )

  test.effect('is not offered without the server’s sign-in, nor once a review is on file', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.expect(button('Écrire mon bilan')).toExist()
      yield* play.expect(withClaude).toBeAbsent()
    }).pipe(read({}, {}, false))
  )

  test.effect('brings a draft to read and change, on file only once it is saved', () => {
    const answered = Deferred.makeUnsafe<string>()
    const { calls, saved } = serverOf()
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.click(button(ask))
      yield* play.expect(button('Claude rédige…')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(button('Claude rédige…')).toBeFocused()
      yield* Deferred.succeed(answered, 'Tu as lu souvent.')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Brouillon de Claude' })).toExist()
      yield* play.expect(field).toHaveValue('Tu as lu souvent.')
      yield* play.expect(field).toBeFocused()
      yield* play.expect(status).toHaveText('Claude a rédigé un brouillon.')
      assert.deepStrictEqual(saved, [])
      yield* play.type(field, 'J’ai lu souvent.')
      yield* play.submit(field)
      assert.deepStrictEqual(saved, [{ id: WINTER.id, season: { review: 'J’ai lu souvent.' } }])
      yield* play.expect(button('Modifier le bilan')).toBeFocused()
    }).pipe(alone({ ...calls, DraftSeasonReview: () => Deferred.await(answered) }))
  })

  test.effect('leaves the focus where one went meanwhile, the draft said', () => {
    const answered = Deferred.makeUnsafe<string>()
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.click(button(ask))
      const back = link('Retour à Progression')
      yield* play.focus(back)
      yield* Deferred.succeed(answered, 'Tu as lu souvent.')
      yield* play.expect(field).toHaveValue('Tu as lu souvent.')
      yield* play.expect(back).toBeFocused()
      yield* play.expect(status).toHaveText('Claude a rédigé un brouillon.')
      // « Annuler » drops the draft, and comes back to what asked for it
      yield* play.click(button('Annuler'))
      yield* play.expect(button(ask)).toBeFocused()
    }).pipe(read({}, { DraftSeasonReview: () => Deferred.await(answered) }))
  })

  test.effect('drops a draft that comes once one writes by hand', () => {
    const answered = Deferred.makeUnsafe<string>()
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.click(button(ask))
      yield* play.click(button('Écrire mon bilan'))
      yield* play.type(field, 'Le mien')
      yield* Deferred.succeed(answered, 'Tu as lu souvent.')
      yield* play.expect(field).toHaveValue('Le mien')
      yield* play.expect(HtmlLocator.role('heading', { name: 'Ton bilan' })).toExist()
    }).pipe(read({}, { DraftSeasonReview: () => Deferred.await(answered) }))
  })

  test.effect('takes nothing from what one writes by hand when it fails meanwhile', () => {
    const answer = Deferred.makeUnsafe<string, Refused>()
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.click(button(ask))
      yield* play.click(button('Écrire mon bilan'))
      yield* play.type(field, 'À la main.')
      yield* Deferred.fail(answer, new Refused({ status: 500, message: 'boom' }))
      yield* play.expect(field).toHaveValue('À la main.')
      yield* play.expect(alert).toBeAbsent()
      yield* play.click(button('Enregistrer le bilan'))
      yield* play.expect(status).toHaveText('Bilan enregistré.')
    }).pipe(read({}, { DraftSeasonReview: () => Deferred.await(answer) }))
  })
  test.effect('says one that failed under its button, ready to be asked again', () =>
    Effect.gen(function* () {
      const play = yield* shown()
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.click(button(ask))
      yield* play.expect(Locator.inside(withClaude, alert)).toHaveText('boom')
      yield* play.expect(alert).toHaveCount(1)
      yield* play.expect(button(ask)).toHaveAttribute('aria-disabled', false)
      // Writing takes it away
      yield* play.click(button('Écrire mon bilan'))
      yield* play.expect(alert).toBeAbsent()
    }).pipe(read({}, { DraftSeasonReview: refused }))
  )

  test.effect('asks once, however often it is pressed', () => {
    let asked = 0
    return Effect.gen(function* () {
      const play = yield* shown()
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.click(button(ask))
      yield* play.click(button('Claude rédige…'))
      assert.strictEqual(asked, 1)
    }).pipe(
      read(
        {},
        {
          DraftSeasonReview: () =>
            Effect.suspend(() => {
              asked += 1
              return Effect.never
            }),
        }
      )
    )
  })
})

describe('through the app', () => {
  const OTHER = instantOf(Date.parse('2026-06-28T09:00:00.000Z'))

  test.effect('keeps what was typed for the way forward, a call cut on the way ready again', () => {
    const { calls } = serverOf()
    const { history, layer } = at('/progression', { ...calls, SaveSeason: () => Effect.never })
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(`${REVIEW}?${query(WINTER.id)}`)
      yield* play.click(button('Écrire mon bilan'))
      yield* play.type(field, 'Voilà')
      yield* play.submit(field)
      yield* play.expect(field).toHaveAttribute('readonly', '')
      yield* router.back
      yield* play.expect(title('Progression')).toExist()
      history.go(1)
      yield* play.expect(field).toHaveValue('Voilà')
      yield* play.expect(field).toHaveAttribute('readonly', false)
    }).pipe(over(layer))
  })

  test.effect('asks Claude again, ready, once Back then forward cut the draft on its way', () => {
    let asked = 0
    const { history, layer } = at('/progression', {
      ...serverOf().calls,
      DraftSeasonReview: () =>
        Effect.suspend(() => {
          asked += 1
          return Effect.never
        }),
    })
    const ask = button('Rédiger le bilan avec Claude')
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate(`${REVIEW}?${query(WINTER.id)}`)
      yield* play.fire(withClaude, 'toggle', { open: true })
      yield* play.click(ask)
      yield* play.expect(button('Claude rédige…')).toExist()
      yield* router.back
      yield* play.expect(title('Progression')).toExist()
      history.go(1)
      yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
      yield* play.click(ask)
      assert.strictEqual(asked, 2)
    }).pipe(over(layer))
  })

  test.effect('says « modifiée » no more once one comes back to it', () => {
    const { layer } = at(`${REVIEW}?${query(WINTER.id)}&said=changed`, serverOf().calls)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* play.expect(Locator.className('season-notice')).toExist()
      yield* router.navigate('/progression')
      yield* play.expect(title('Progression')).toExist()
      yield* router.back
      yield* play.expect(title('Bilan de saison')).toExist()
      yield* play.expect(Locator.className('season-notice')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says it of the season changed alone, gone back past the page between', () => {
    const { history, layer } = at(`${REVIEW}?${query(OTHER)}`, serverOf().calls)
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      yield* router.navigate('/progression')
      yield* play.expect(title('Progression')).toExist()
      yield* router.navigate(`${REVIEW}?${query(WINTER.id)}&said=changed`)
      yield* play.expect(Locator.className('season-notice')).toExist()
      history.go(-2)
      yield* play.expect(title('Bilan de saison')).toExist()
      yield* play.expect(Locator.className('season-notice')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('keeps a season’s text to itself, Back from another’s included', () => {
    const { layer } = at(`${REVIEW}?${query(WINTER.id)}`, {
      SeasonReview: ({ id }) =>
        Effect.succeed({
          today: READ_ON,
          report: { ...REPORT, season: { ...WINTER, id, name: Str.slice(id, 0, 7) } },
          assistant: true,
        }),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      const router = yield* Router.Router
      const name = (words: string) => HtmlLocator.role('heading', { name: words, level: 2 })
      yield* play.click(button('Écrire mon bilan'))
      yield* play.type(field, 'Celui de l’hiver')
      yield* router.navigate(`${REVIEW}?${query(OTHER)}`)
      yield* play.expect(name('2026-06')).toExist()
      yield* play.expect(field).toBeAbsent()
      yield* router.navigate('/progression')
      yield* play.expect(title('Progression')).toExist()
      yield* router.back
      yield* play.expect(name('2026-06')).toExist()
      yield* play.expect(field).toBeAbsent()
      yield* router.back
      yield* play.expect(name('2026-11')).toExist()
      yield* play.expect(field).toHaveValue('Celui de l’hiver')
    }).pipe(over(layer))
  })
})
