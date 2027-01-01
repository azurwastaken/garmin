// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Latch, Layer, String as Str } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { Experiment, ExperimentList } from '../../experiments/experiment.ts'
import { COFFEE, trialOf } from '../../experiments/testing.ts'
import { DOSE, methodOf, PIANO, PLAY, playing, SING } from '../../goals/testing.ts'
import { App } from '../app.ts'
import { pianoOn, trialsAppOf } from '../experiments/testing.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

// The /essais page in the app, its views and its writes, over trials kept by the core's own functions: the
// last coffee before 14:00, fourteen days from Monday the 16th of November 2026

const opened = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
  const router = yield* Router.Router
  return {
    play,
    router,
    address: () => router.location().url,
    // The test host follows no link by itself
    follow: (from: Locator.Locator, href: string) =>
      Effect.andThen(play.expect(from).toHaveAttribute('href', href), router.navigate(href)),
  }
})

const instant = (time: string) => instantOf(Date.parse(time))
// Another trial, saved some day before it begins
const later = (from: string, title: string, saved: string): Experiment =>
  trialOf({ id: instant(`${saved}T07:00:00.000Z`), from, title })
const hrefOf = (trial: Instant) => AppRoute.Experiments.href({ search: { trial } })

const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string | RegExp) => HtmlLocator.role('link', { name })
const field = (name: string) => HtmlLocator.label(name)
const title = (name: string) => HtmlLocator.role('heading', { name, level: 1 })
const text = (part: string) => Locator.text(part, { exact: false })
const lead = Locator.className('lead')
const kicker = Locator.className('kicker')
const main = Locator.tag('main')
const said = Locator.inside(main, HtmlLocator.role('status'))
const alert = HtmlLocator.role('alert')
const erased = Locator.className('trial-status')
const note = field('Note (facultative)')
// The card of a decision: recorded, or refused since another came first
const decision = Locator.className('trial-side')
const RECORDED = 'Décision enregistréeVoir les essais décidés'
const TOO_LATE = 'Une décision a déjà été prise pour cet essai.Voir les essais décidés'
// In a fold the browser opens by itself (the test host does not)
const ask = HtmlLocator.role('button', { name: 'Demander trois idées', hidden: true })
const asking = HtmlLocator.role('button', { name: 'Claude cherche…', hidden: true })

const cells = Locator.className('trial-cells')
const periods = Locator.className('trial-period')
const rows = Locator.className('trial-rows')
// The fold that holds some words
const foldOf = (words: string) =>
  Locator.make(`the fold of « ${words} »`, (root) =>
    Arr.filter(Locator.all(root, Locator.className('dose-fold')), (node) =>
      Str.includes(words)(Locator.textOf(node))
    )
  )
const noteFold = foldOf('Note (facultative)')

const OVERLAP =
  'Essaie un seul changement à la fois. « Le dernier café avant 14 h » dure jusqu’au 29 novembre.'

// An older one, still to decide too
const WALKED = trialOf({ id: PLAY, from: '2026-10-05', title: 'Marcher' })
// The piano, played after the coffee until then: 60 % of its times before the trial, 80 % during
const PLAYED = trialOf({
  intervention: 'Je joue après le déjeuner.',
  measure: { metric: 'goal_adherence', goal: PIANO },
})
const PIANO_KEPT = { today: '2026-11-30', trials: [PLAYED], goals: [pianoOn('2026-11-30')] }

// A call whose answer does not come
const CUT = new RpcClientError.RpcClientError({
  reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
})
const FULL = new Refused({ status: 500, message: 'Le disque est plein.' })

// Once a press can no longer be the second of a double one
const aMoment = TestClock.adjust('500 millis')

const written = Effect.fnUntraced(function* (play: Effect.Success<typeof opened>['play']) {
  yield* play.type(field('Nom de l’essai'), 'Lire le soir')
  yield* play.type(field('Ce que je vais changer'), 'Je lis dix minutes.')
  yield* play.type(field('Ce que je veux vérifier'), 'Est-ce que je dormirai mieux ?')
  yield* play.click(button('Enregistrer l’essai'))
})

// The first of Claude's ideas, as it is
const taken = Effect.fnUntraced(function* ({ play, router }: Effect.Success<typeof opened>) {
  yield* play.click(ask)
  yield* play.expect(title('Les idées de Claude')).toExist()
  yield* router.navigate('/essais?view=new&idea=1')
  yield* play.click(button('Enregistrer l’essai'))
  yield* play.expect(title('Essais')).toBeFocused()
})

describe('ExperimentsPage', () => {
  test.effect('saves a trial in place of its form, and Back does not open it again', () => {
    const { layer } = trialsAppOf({ today: '2026-11-15' })
    return Effect.gen(function* () {
      const { play, router, address, follow } = yield* opened
      assert.strictEqual(play.root.head().title, 'Essais · Health')
      yield* play.expect(title('Essais')).toHaveAttributes({ tabindex: '-1', autofocus: '' })
      yield* play.expect(kicker).toHaveText('Ton premier essai')
      yield* play.expect(link('Essais décidés')).toBeAbsent()
      yield* follow(link('Créer un essai'), '/essais?view=new')
      yield* play.expect(lead).toHaveText('Quelle habitude veux-tu tester ?')
      yield* play.expect(title('Créer un essai')).toExist()
      assert.strictEqual(play.root.head().title, 'Créer un essai · Health')
      yield* written(play)
      yield* play.expect(title('Essais')).toBeFocused()
      yield* play.expect(said).toHaveText('Ton essai est enregistré.')
      assert.strictEqual(address(), hrefOf(instant('2026-11-15T11:00:00.000Z')))
      yield* router.back
      assert.strictEqual(address(), '/essais')
      yield* play.expect(lead).toHaveText('Ton essai est enregistré.')
    }).pipe(over(layer('/essais')))
  })

  test.effect('shows the ideas asked at any address that shows the start', () =>
    Effect.forEach(
      ['/essais', '/essais?view=ideas', '/essais?view=decided', hrefOf(COFFEE)],
      (url) => {
        const answered = Latch.makeUnsafe()
        const { called, layer } = trialsAppOf({
          today: '2026-11-15',
          waits: { ProposeExperiments: [answered.await] },
        })
        return Effect.gen(function* () {
          const { play, address, router } = yield* opened
          yield* play.click(ask)
          yield* play.expect(asking).toHaveAttribute('aria-disabled', 'true')
          assert.strictEqual(address(), '/essais')
          // Once is enough
          yield* play.click(asking)
          yield* answered.open
          yield* play.expect(title('Les idées de Claude')).toBeFocused()
          assert.strictEqual(address(), '/essais?view=ideas')
          assert.strictEqual(play.root.head().title, 'Les idées de Claude · Health')
          yield* play.expect(link('Préparer cet essai')).toHaveCount(3)
          yield* router.back
          assert.strictEqual(address(), '/essais')
          yield* play.expect(kicker).toHaveText('Ton premier essai')
          yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
          assert.strictEqual(called.length, 1)
        }).pipe(over(layer(url)))
      }
    )
  )

  test.effect('prepares one of the ideas, which Back finds again and Forward as typed', () => {
    const { called, layer } = trialsAppOf({ today: '2026-11-15', goals: [pianoOn('2026-11-15')] })
    return Effect.gen(function* () {
      const { play, router, address, follow } = yield* opened
      yield* play.click(ask)
      yield* play.expect(title('Les idées de Claude')).toExist()
      yield* play.expect(link('Préparer cet essai')).toHaveCount(3)
      yield* router.navigate('/essais?view=new&idea=2')
      yield* play
        .expect(lead)
        .toHaveText('Vérifie la proposition de Claude avant de l’enregistrer.')
      yield* play.expect(field('Nom de l’essai')).toHaveValue('Cuisiner plus tôt')
      yield* play.type(field('Nom de l’essai'), 'Cuisiner à 18 h')
      yield* router.back
      yield* play.expect(title('Les idées de Claude')).toExist()
      yield* router.forward
      yield* play.expect(field('Nom de l’essai')).toHaveValue('Cuisiner à 18 h')
      // Another idea has a form of its own
      yield* router.navigate('/essais?view=new&idea=3')
      yield* play.expect(field('Nom de l’essai')).toHaveValue('Le piano après le déjeuner')
      yield* follow(link('Annuler'), '/essais?view=ideas')
      yield* follow(link('Retour aux essais'), '/essais')
      yield* play.expect(kicker).toHaveText('Ton premier essai')
      assert.strictEqual(address(), '/essais')
      assert.deepStrictEqual(
        Arr.map(called, ([call]) => call),
        ['ProposeExperiments']
      )
    }).pipe(over(layer('/essais')))
  })

  test.effect('lets the ideas go once one is saved: Back shows the trial', () => {
    const { layer } = trialsAppOf({ today: '2026-11-15' })
    return Effect.gen(function* () {
      const app = yield* opened
      const { play, router, address } = app
      yield* taken(app)
      yield* router.back
      assert.strictEqual(address(), '/essais?view=ideas')
      yield* play.expect(title('Essais')).toExist()
      yield* play.expect(lead).toHaveText('Ton essai est enregistré.')
      yield* play.expect(link('Préparer cet essai')).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('lets the ideas go for good once one is saved: deleted, Back shows the start', () => {
    const { layer } = trialsAppOf({ today: '2026-11-15' })
    return Effect.gen(function* () {
      const app = yield* opened
      const { play, router, address } = app
      yield* taken(app)
      yield* play.click(button('Supprimer cet essai'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(erased).toHaveText('Essai supprimé.')
      yield* router.back
      assert.strictEqual(address(), '/essais?view=ideas')
      yield* play.expect(kicker).toHaveText('Ton premier essai')
    }).pipe(over(layer('/essais')))
  })

  test.effect('says a trial saved wherever one went while it was', () => {
    const answered = Latch.makeUnsafe()
    const { called, layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { SaveExperiment: [answered.await] },
    })
    return Effect.gen(function* () {
      const { play, router, address, follow } = yield* opened
      yield* play.click(ask)
      yield* play.expect(title('Les idées de Claude')).toExist()
      yield* router.navigate('/essais?view=new&idea=1')
      yield* play.click(button('Enregistrer l’essai'))
      yield* follow(link('Annuler'), '/essais?view=ideas')
      yield* play.expect(text('Rien n’est encore enregistré.')).toExist()
      yield* answered.open
      yield* play.expect(said).toHaveText('Ton essai est enregistré.')
      yield* play.expect(lead).toHaveText('Ton essai est enregistré.')
      yield* play.expect(link('Préparer cet essai')).toBeAbsent()
      assert.strictEqual(address(), '/essais?view=ideas')
      assert.deepStrictEqual(
        Arr.map(called, ([call]) => call),
        ['ProposeExperiments', 'SaveExperiment']
      )
    }).pipe(over(layer('/essais')))
  })

  test.effect('shows a trial saved though one left the page before its answer', () => {
    const { phone, layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { SaveExperiment: [Effect.never] },
    })
    return Effect.gen(function* () {
      const { play, router, address } = yield* opened
      yield* play.click(ask)
      yield* play.expect(title('Les idées de Claude')).toExist()
      yield* router.navigate('/essais?view=new&idea=1')
      yield* play.click(button('Enregistrer l’essai'))
      // The server kept it all the same
      phone([trialOf()])
      yield* router.navigate('/objectifs')
      yield* play.expect(title('Objectifs')).toExist()
      yield* router.back
      yield* play.expect(field('Nom de l’essai')).toHaveValue('Lire le soir')
      yield* router.back
      assert.strictEqual(address(), '/essais?view=ideas')
      yield* play.expect(lead).toHaveText('Ton essai est enregistré.')
    }).pipe(over(layer('/essais')))
  })

  test.effect('leaves another form alone while the first one is saved, or refused', () =>
    Effect.forEach([[], [trialOf()]], (trials) => {
      const answered = Latch.makeUnsafe()
      const { layer } = trialsAppOf({
        today: '2026-11-15',
        trials,
        waits: { SaveExperiment: [answered.await] },
      })
      return Effect.gen(function* () {
        const { play, router, address } = yield* opened
        yield* play.type(field('Premier jour'), '2026-11-20')
        yield* written(play)
        yield* router.navigate('/essais?view=new&idea=2')
        yield* play.type(field('Nom de l’essai'), 'Cuisiner à 18 h')
        yield* play.focus(field('Ce que je vais changer'))
        yield* answered.open
        yield* play.expect(said).toHaveText(trials.length === 0 ? 'Ton essai est enregistré.' : '')
        yield* play.expect(alert).toBeAbsent()
        yield* play.expect(button('Enregistrer l’essai')).toHaveAttribute('aria-disabled', false)
        yield* play.expect(field('Nom de l’essai')).toHaveValue('Cuisiner à 18 h')
        yield* play.expect(field('Ce que je vais changer')).toBeFocused()
        assert.strictEqual(address(), '/essais?view=new&idea=2')
      }).pipe(over(layer('/essais?view=new')))
    })
  )

  test.effect('keeps its form through another page tapped by mistake, then Back', () => {
    const answered = Latch.makeUnsafe()
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { SaveExperiment: [answered.await] },
      goalsWait: Effect.never,
    })
    const lit = Locator.and(link('Objectifs'), Locator.attr('aria-current', 'page'))
    return Effect.gen(function* () {
      const { play, router, address } = yield* opened
      yield* router.navigate('/essais?view=new')
      yield* written(play)
      yield* router.navigate('/objectifs')
      yield* play.expect(lit).toExist()
      yield* play.expect(field('Nom de l’essai')).toHaveValue('Lire le soir')
      yield* router.back
      yield* play.expect(lit).toBeAbsent()
      yield* answered.open
      yield* play.expect(title('Essais')).toBeFocused()
      assert.match(address(), /^\/essais\?trial=/u)
    }).pipe(over(layer('/essais')))
  })

  test.effect('leaves alone a form opened again at the same address meanwhile', () =>
    Effect.forEach([[], [trialOf()]], (trials) => {
      const answered = Latch.makeUnsafe()
      const { layer } = trialsAppOf({
        today: '2026-11-15',
        trials,
        waits: { SaveExperiment: [answered.await] },
      })
      return Effect.gen(function* () {
        const { play, router, address } = yield* opened
        yield* router.navigate('/essais?view=new')
        yield* play.type(field('Premier jour'), '2026-11-20')
        yield* written(play)
        yield* router.back
        yield* play.expect(title('Essais')).toExist()
        yield* router.navigate('/essais?view=new')
        yield* play.type(field('Nom de l’essai'), 'Cuisiner tôt')
        yield* play.focus(field('Ce que je vais changer'))
        yield* answered.open
        yield* play.expect(said).toHaveText(trials.length === 0 ? 'Ton essai est enregistré.' : '')
        yield* play.expect(alert).toBeAbsent()
        yield* play.expect(button('Enregistrer l’essai')).toHaveAttribute('aria-disabled', false)
        yield* play.expect(field('Nom de l’essai')).toHaveValue('Cuisiner tôt')
        yield* play.expect(field('Ce que je vais changer')).toBeFocused()
        assert.strictEqual(address(), '/essais?view=new')
      }).pipe(over(layer('/essais')))
    })
  )

  test.effect('saves once however often it is tapped, the field in use left its focus', () => {
    const answered = Latch.makeUnsafe()
    const { called, layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { SaveExperiment: [answered.await] },
    })
    return Effect.gen(function* () {
      const { play } = yield* opened
      const save = button('Enregistrer l’essai')
      yield* written(play)
      yield* play.expect(save).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(save).toBeFocused()
      yield* play.expect(Locator.inside(main, Locator.attr('disabled', ''))).toBeAbsent()
      yield* play.click(save)
      yield* answered.open
      yield* play.expect(said).toHaveText('Ton essai est enregistré.')
      assert.strictEqual(called.length, 1)
    }).pipe(over(layer('/essais?view=new')))
  })

  test.effect('puts what the server refuses on the first day, a cut call on no field', () => {
    const { called, layer } = trialsAppOf({
      today: '2026-11-15',
      trials: [trialOf()],
      waits: { SaveExperiment: [Effect.void, Effect.fail(CUT), Effect.void] },
    })
    return Effect.gen(function* () {
      const { play } = yield* opened
      const save = button('Enregistrer l’essai')
      const first = field('Premier jour')
      yield* play.type(first, '2026-11-20')
      const refused = Effect.gen(function* () {
        yield* play.expect(alert).toHaveText(OVERLAP)
        yield* play.expect(first).toBeFocused()
        yield* play.expect(first).toHaveAttribute('aria-invalid', 'true')
        yield* play.expect(save).toHaveAttribute('aria-disabled', false)
      })
      yield* written(play)
      yield* refused
      yield* play.focus(save)
      yield* play.click(save)
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(Locator.attr('aria-invalid', 'true')).toBeAbsent()
      yield* play.expect(save).toBeFocused()
      yield* play.expect(field('Nom de l’essai')).toHaveValue('Lire le soir')
      // The same words again are said again
      yield* play.click(save)
      yield* refused
      yield* play.type(first, '2026-11-30')
      yield* play.expect(alert).toBeAbsent()
      yield* play.click(save)
      yield* play.expect(said).toHaveText('Ton essai est enregistré.')
      assert.strictEqual(called.length, 4)
    }).pipe(over(layer('/essais?view=new')))
  })

  test.effect('says what the server refuses, whatever is typed meanwhile', () => {
    const answered = Latch.makeUnsafe()
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      trials: [trialOf()],
      waits: { SaveExperiment: [answered.await] },
    })
    return Effect.gen(function* () {
      const { play } = yield* opened
      const save = button('Enregistrer l’essai')
      yield* play.type(field('Premier jour'), '2026-11-20')
      yield* written(play)
      yield* play.type(field('Nom de l’essai'), '')
      yield* play.change(HtmlLocator.role('combobox', { name: 'Durée de l’essai' }), '28')
      yield* play.click(save)
      yield* play.expect(alert).toBeAbsent()
      yield* answered.open
      yield* play.expect(alert).toHaveText(OVERLAP)
      yield* play.click(save)
      yield* play.expect(alert).toHaveText('Nomme ton essai.')
      yield* play.expect(field('Nom de l’essai')).toHaveAttribute('aria-invalid', 'true')
      yield* play.type(field('Nom de l’essai'), 'Lire tôt')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer('/essais?view=new')))
  })

  test.effect('drops the ideas that come once one is elsewhere, to be asked again', () => {
    const answered = Latch.makeUnsafe()
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { ProposeExperiments: [answered.await] },
    })
    return Effect.gen(function* () {
      const { play, address, follow } = yield* opened
      yield* play.click(ask)
      yield* follow(link('Créer un essai'), '/essais?view=new')
      yield* play.type(field('Nom de l’essai'), 'Lire le soir')
      yield* play.focus(field('Ce que je vais changer'))
      yield* answered.open
      yield* play.expect(field('Nom de l’essai')).toHaveValue('Lire le soir')
      yield* play.expect(field('Ce que je vais changer')).toBeFocused()
      assert.strictEqual(address(), '/essais?view=new')
      yield* follow(link('Annuler'), '/essais')
      yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer('/essais')))
  })

  test.effect('drops the new ideas that come while one reads those of before', () => {
    const answered = Latch.makeUnsafe()
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { ProposeExperiments: [Effect.void, answered.await] },
    })
    return Effect.gen(function* () {
      const { play, router, address } = yield* opened
      yield* play.click(ask)
      yield* play.expect(title('Les idées de Claude')).toBeFocused()
      yield* router.back
      yield* play.click(ask)
      yield* play.expect(asking).toExist()
      yield* router.forward
      yield* play.focus(link('Retour aux essais'))
      yield* answered.open
      yield* play.expect(link('Retour aux essais')).toBeFocused()
      yield* router.back
      assert.strictEqual(address(), '/essais')
      yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer('/essais')))
  })

  test.effect('drops the ideas that come once a trial of one’s own is saved, Back or not', () => {
    const answered = Latch.makeUnsafe()
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { ProposeExperiments: [answered.await] },
    })
    return Effect.gen(function* () {
      const { play, router, address, follow } = yield* opened
      yield* play.click(ask)
      yield* follow(link('Créer un essai'), '/essais?view=new')
      yield* written(play)
      yield* play.expect(title('Essais')).toBeFocused()
      yield* router.back
      assert.strictEqual(address(), '/essais')
      yield* answered.open
      yield* play.expect(lead).toHaveText('Ton essai est enregistré.')
      yield* play.expect(link('Préparer cet essai')).toBeAbsent()
      assert.strictEqual(address(), '/essais')
    }).pipe(over(layer('/essais')))
  })

  test.effect('drops the ideas that come once a trial is saved on another device', () => {
    const answered = Latch.makeUnsafe()
    const { phone, layer } = trialsAppOf({
      today: '2026-11-30',
      waits: { ProposeExperiments: [answered.await] },
    })
    return Effect.gen(function* () {
      const { play, address } = yield* opened
      yield* play.click(ask)
      phone([trialOf()])
      yield* TestClock.adjust('5 minutes')
      yield* play.focus(button('Garder'))
      yield* answered.open
      yield* play.expect(button('Garder')).toBeFocused()
      assert.strictEqual(address(), '/essais')
      // Deleted there: they are to be asked again
      phone([])
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer('/essais')))
  })

  test.effect('shows why the ideas did not come, back from another view too', () => {
    const refused = Latch.makeUnsafe()
    const silent = new Refused({ status: 500, message: 'Claude ne répond pas.' })
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { ProposeExperiments: [Effect.andThen(refused.await, Effect.fail(silent))] },
    })
    return Effect.gen(function* () {
      const { play, follow } = yield* opened
      const claude = foldOf('Demander trois idées')
      yield* play.expect(claude).toHaveAttribute('open', false)
      yield* play.click(ask)
      yield* follow(link('Créer un essai'), '/essais?view=new')
      yield* follow(link('Annuler'), '/essais')
      yield* play.expect(foldOf('Claude cherche…')).toHaveAttribute('open', '')
      yield* refused.open
      yield* play.expect(alert).toHaveText('Claude ne répond pas.')
      yield* play.expect(claude).toHaveAttribute('open', '')
    }).pipe(over(layer('/essais')))
  })

  test.effect('ends a trial while Claude still searches, each held by its own answer', () => {
    const ideas = Latch.makeUnsafe()
    const ended = Latch.makeUnsafe()
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: {
        ProposeExperiments: [ideas.await],
        DecideExperiment: [ended.await],
      },
    })
    return Effect.gen(function* () {
      const { play, address, follow } = yield* opened
      yield* play.click(ask)
      yield* follow(link('Créer un essai'), '/essais?view=new')
      yield* written(play)
      const own = address()
      yield* play.click(button('Supprimer cet essai'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(button('Supprimer')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Annuler'))
      yield* play.click(button('Supprimer'))
      yield* ideas.open
      yield* play.expect(button('Supprimer')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(button('Supprimer')).toBeFocused()
      assert.strictEqual(address(), own)
      yield* ended.open
      yield* play.expect(title('Essais')).toBeFocused()
      yield* play.expect(said).toHaveText('Essai supprimé.')
      yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer('/essais')))
  })

  test.effect('says how to get ideas without Claude', () => {
    const { layer } = trialsAppOf({ today: '2026-11-15', view: { assistant: false } })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.expect(ask).toBeAbsent()
      yield* play
        .expect(text('Pour obtenir des idées ici, connecte ton abonnement Claude à Health.'))
        .toExist()
      yield* play.expect(text('seront envoyés à Anthropic')).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('shows a trial under way by its days and its counts, never by a figure', () => {
    const { layer } = trialsAppOf({ today: '2026-11-21', trials: [trialOf()] })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play
        .expect(lead)
        .toHaveText('Encore cinq nuits mesurées pour comparer les deux périodes.')
      yield* play.expect(kicker).toHaveText('Du 16 au 29 nov.')
      yield* play.expect(text('Jour 6 sur 14')).toExist()
      yield* play.expect(Locator.inside(cells, Locator.tag('i'))).toHaveCount(14)
      yield* play.expect(Locator.inside(cells, Locator.className('passed'))).toHaveCount(5)
      yield* play.expect(Locator.inside(cells, Locator.className('current'))).toHaveCount(1)
      yield* play.expect(cells).toHaveAttribute('aria-hidden', 'true')
      yield* play.expect(text('5 nuits mesurées pendant l’essai')).toExist()
      yield* play.expect(Locator.className('trial-figure')).toBeAbsent()
      yield* play.expect(button('Garder')).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('leads to what the figures say, and decides nothing', () =>
    Effect.forEach(
      [
        { score: 78, gap: '+6 points', kept: 'primary', dropped: 'secondary' },
        { score: 66, gap: '−6 points', kept: 'secondary', dropped: 'primary' },
        { score: 73, gap: '+1 point', kept: 'secondary', dropped: 'secondary' },
        { score: 72, gap: '0 point', kept: 'secondary', dropped: 'secondary' },
      ],
      ({ score, gap, kept, dropped }) => {
        const { called, layer } = trialsAppOf({ today: '2026-11-30', trials: [trialOf()], score })
        return Effect.gen(function* () {
          const { play } = yield* opened
          yield* play.expect(Locator.className('trial-gap')).toHaveText(`Écart${gap}`)
          yield* play.expect(periods).toHaveCount(2)
          const bar = Locator.className('bar')
          yield* play.expect(Locator.inside(periods, bar)).toHaveCount(2)
          yield* play
            .expect(Locator.inside(periods, Locator.attr('aria-hidden', 'true')))
            .toHaveCount(2)
          yield* play.expect(button('Garder')).toHaveAttribute('class', kept)
          yield* play.expect(button('Abandonner')).toHaveAttribute('class', dropped)
          assert.deepStrictEqual(called, [])
        }).pipe(over(layer('/essais')))
      }
    )
  )

  test.effect('leaves the choice without figures, once too many days were left out', () => {
    const ill = Arr.map(['20', '21', '22', '23', '24'], (day) => `2026-11-${day}`)
    const { layer } = trialsAppOf({ today: '2026-11-30', trials: [trialOf()], ill })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.expect(lead).toHaveText('Il manque des mesures pour comparer les deux périodes.')
      yield* play.expect(text('9 nuits mesurées sur 14')).toExist()
      yield* play.expect(text('5 jours de maladie écartés pendant l’essai.')).toExist()
      yield* play.expect(periods).toBeAbsent()
      yield* play.expect(button('Garder')).toHaveAttribute('class', 'secondary')
      yield* play.expect(button('Abandonner')).toHaveAttribute('class', 'secondary')
    }).pipe(over(layer('/essais')))
  })

  test.effect('opens how to read the figures once days were left out', () =>
    Effect.forEach(
      [
        { ill: [], open: false as const },
        { ill: ['2026-11-20'], open: '' },
      ],
      ({ ill, open }) =>
        Effect.gen(function* () {
          const { play } = yield* opened
          yield* play
            .expect(foldOf('Le seuil retenu est de 3 points.'))
            .toHaveAttribute('open', open)
        }).pipe(
          over(trialsAppOf({ today: '2026-11-30', trials: [trialOf()], ill }).layer('/essais'))
        )
    )
  )

  test.effect(
    'says under the figures the days ill, then what the goal asked, before one decides',
    () => {
      // Four times a week since the trial's first day, five before it
      const method = methodOf([playing({ from: '2026-11-16', per_week: 4 })], {
        former: [{ ...playing(), until: '2026-11-15' }],
      })
      const goals = [{ ...pianoOn('2026-11-30'), method }]
      const ill = ['2026-11-20']
      return Effect.gen(function* () {
        yield* Effect.gen(function* () {
          const { play } = yield* opened
          yield* play
            .expect(main)
            .toHaveText(
              /points1 jour de maladie écarté pendant l’essai\.Ton objectif demandait moins pendant l’essai qu’avant\.Comment lire.*Ta décision/u
            )
          yield* play.expect(text('Ton objectif demandait')).toHaveAttribute('class', 'trial-sub')
        }).pipe(over(trialsAppOf({ ...PIANO_KEPT, goals, ill }).layer('/essais')))
        // Nothing to read first
        yield* Effect.gen(function* () {
          const { play } = yield* opened
          yield* play.expect(main).toHaveText(/Ta décision.*points1 jour de maladie.*Comment lire/u)
          yield* play.expect(text('Ton objectif demandait')).toBeAbsent()
        }).pipe(over(trialsAppOf({ ...PIANO_KEPT, ill }).layer('/essais')))
      })
    }
  )

  test.effect('draws a bar for what is out of 100 alone', () => {
    const { layer } = trialsAppOf({
      ...PIANO_KEPT,
      trials: [{ ...PLAYED, measure: { metric: 'goal_volume', goal: PIANO } }],
    })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.expect(Locator.className('trial-gap')).toHaveText('Écart+45 min par semaine')
      yield* play.expect(periods).toHaveCount(2)
      yield* play.expect(Locator.inside(periods, Locator.className('bar'))).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('keeps a note with its trial, and sends it with its decision', () => {
    const { called, layer } = trialsAppOf({
      today: '2026-11-30',
      trials: [
        later('2026-12-14', 'Cuisiner plus tôt', '2026-11-28'),
        trialOf(),
        later('2026-11-30', 'Lire le soir', '2026-11-29'),
        WALKED,
      ],
    })
    return Effect.gen(function* () {
      const { play, follow } = yield* opened
      yield* play.expect(text('Tes autres essais')).toExist()
      yield* play
        .expect(rows)
        .toHaveText(
          'Le dernier café avant 14 h À déciderLire le soir En cours · jusqu’au 13 décembreCuisiner plus tôt Commence le 14 décembre'
        )
      yield* play.expect(noteFold).toHaveAttribute('open', false)
      yield* play.type(note, ' Facile à tenir. ')
      yield* follow(link(/^Le dernier café/u), hrefOf(COFFEE))
      yield* play.expect(kicker).toHaveText('Essai terminé · 14 jours')
      yield* play.expect(note).toHaveValue('')
      yield* play.type(note, 'Difficile le lundi.')
      yield* follow(link(/^Marcher/u), hrefOf(PLAY))
      yield* play.expect(note).toHaveValue(' Facile à tenir. ')
      yield* play.expect(noteFold).toHaveAttribute('open', '')
      yield* play.click(button('Abandonner'))
      yield* play.expect(text('Facile à tenir.')).toExist()
      // Decided, it lists neither the others nor a new one
      yield* play.expect(rows).toBeAbsent()
      yield* play.expect(link('Créer un essai')).toBeAbsent()
      assert.deepStrictEqual(called, [
        ['DecideExperiment', { id: PLAY, to: 'dropped', note: 'Facile à tenir.' }],
      ])
    }).pipe(over(layer('/essais')))
  })

  test.effect('stays where one went before its answer came, taken or refused', () => {
    const soon = later('2026-11-30', 'Lire le soir', '2026-11-30')
    return Effect.forEach(
      [
        {
          there: trialOf(),
          status: 'Décision enregistrée.',
          says: 'Tu as choisi de garder ce changement.',
          card: RECORDED,
        },
        // Dropped on the phone before it
        {
          there: trialOf({ decision: { to: 'dropped', on: '2026-11-30', note: null } }),
          status: '',
          says: 'Tu as abandonné ce changement aujourd’hui.',
          card: TOO_LATE,
        },
      ],
      ({ there, status, says, card }) => {
        const answered = Latch.makeUnsafe()
        const { phone, layer } = trialsAppOf({
          today: '2026-11-30',
          trials: [trialOf(), soon],
          waits: { DecideExperiment: [answered.await] },
        })
        return Effect.gen(function* () {
          const { play, router, address, follow } = yield* opened
          yield* play.click(button('Garder'))
          yield* follow(link(/^Lire le soir/u), hrefOf(soon.id))
          // Of the page's writes, one at a time
          const line = button('Supprimer « Lire le soir »')
          yield* play.expect(line).toHaveAttribute('aria-disabled', 'true')
          yield* play.click(line)
          yield* play.expect(line).toBeFocused()
          phone([there, soon])
          yield* answered.open
          yield* play.expect(said).toHaveText(status)
          yield* play.expect(button('Supprimer cet essai')).toBeFocused()
          assert.strictEqual(address(), hrefOf(soon.id))
          yield* router.back
          yield* play.expect(lead).toHaveText(says)
          yield* play.expect(decision).toHaveText(card)
        }).pipe(over(layer('/essais')))
      }
    )
  })

  test.effect('comes back from another page with its ideas, no call held', () => {
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { ProposeExperiments: [Effect.void, Effect.never] },
    })
    return Effect.gen(function* () {
      const { play, router } = yield* opened
      yield* play.click(ask)
      yield* play.expect(title('Les idées de Claude')).toExist()
      yield* router.navigate('/objectifs')
      yield* play.expect(title('Objectifs')).toExist()
      yield* router.back
      yield* play.expect(link('Préparer cet essai')).toHaveCount(3)
      yield* router.back
      yield* play.click(ask)
      yield* play.expect(asking).toExist()
      yield* router.navigate('/objectifs')
      yield* play.expect(title('Objectifs')).toExist()
      yield* router.back
      yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer('/essais')))
  })

  test.effect('comes back from another page with the note typed, no write held', () => {
    const { layer } = trialsAppOf({
      today: '2026-11-30',
      trials: [trialOf()],
      waits: { DecideExperiment: [Effect.never] },
    })
    return Effect.gen(function* () {
      const { play, router } = yield* opened
      yield* play.type(note, 'Facile à tenir.')
      yield* play.click(button('Garder'))
      yield* play.expect(button('Garder')).toHaveAttribute('aria-disabled', 'true')
      yield* router.navigate('/objectifs')
      yield* play.expect(title('Objectifs')).toExist()
      yield* router.back
      yield* play.expect(button('Garder')).toHaveAttribute('aria-disabled', false)
      yield* play.expect(note).toHaveValue('Facile à tenir.')
    }).pipe(over(layer('/essais')))
  })

  test.effect(
    'shows the ideas until a trial is saved on another device, decided since or not',
    () => {
      const { phone, layer } = trialsAppOf({ today: '2026-11-30' })
      const decided = (to: 'dropped' | 'kept') =>
        trialOf({ decision: { to, on: '2026-11-30', note: null } })
      const steps: ReadonlyArray<readonly [ExperimentList, Locator.Locator]> = [
        [[], text('Rien n’est encore enregistré.')],
        [[trialOf()], button('Garder')],
        [[decided('kept')], text('Ton prochain essai')],
        // Deleted, nothing is left of it
        [[], text('Rien n’est encore enregistré.')],
        [[decided('dropped')], text('Ton prochain essai')],
      ]
      return Effect.gen(function* () {
        const { play, router, address } = yield* opened
        const away = Effect.gen(function* () {
          yield* router.navigate('/objectifs')
          yield* play.expect(title('Objectifs')).toExist()
          yield* TestClock.adjust('2 minutes')
          yield* router.back
        })
        yield* play.click(ask)
        // Read again in front of one, or on the way back
        yield* Effect.forEach([TestClock.adjust('5 minutes'), away], (read) =>
          Effect.forEach(steps, ([trials, shown]) =>
            Effect.gen(function* () {
              phone(trials)
              yield* read
              yield* play.expect(shown).toExist()
              assert.strictEqual(address(), '/essais?view=ideas')
            })
          )
        )
      }).pipe(over(layer('/essais')))
    }
  )

  test.effect('reloaded on another page, Back finds the ideas until a trial is saved', () => {
    // Asked once another was kept
    const walked = { ...WALKED, decision: { to: 'kept' as const, on: '2026-10-19', note: null } }
    const { layer } = trialsAppOf({ today: '2026-11-15', trials: [walked] })
    const tab = Router.memoryHistory('/essais')
    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const { play, router } = yield* opened
        yield* play.click(ask)
        yield* play.expect(title('Les idées de Claude')).toExist()
        yield* router.navigate('/objectifs')
      }).pipe(over(layer('/essais', tab)))
      yield* Effect.gen(function* () {
        const { play, router } = yield* opened
        yield* router.back
        yield* play.expect(link('Préparer cet essai')).toHaveCount(3)
        yield* router.navigate('/essais?view=new&idea=1')
        yield* play.click(button('Enregistrer l’essai'))
        yield* play.expect(title('Essais')).toBeFocused()
        yield* router.navigate('/objectifs')
      }).pipe(over(layer('/essais', tab)))
      // Kept on the phone since
      const kept = trialOf({
        id: instant('2026-11-15T11:00:00.000Z'),
        decision: { to: 'kept', on: '2026-11-30', note: null },
      })
      yield* Effect.gen(function* () {
        const { play, address } = yield* opened
        // Two entries at once: the ideas as they were before it
        tab.go(-2)
        yield* play.expect(kicker).toHaveText('Ton prochain essai')
        assert.strictEqual(address(), '/essais?view=ideas')
      }).pipe(
        over(trialsAppOf({ today: '2026-12-01', trials: [walked, kept] }).layer('/essais', tab))
      )
    })
  })

  test.effect('gives the start once a trial shown in place of the ideas is deleted', () => {
    const { layer } = trialsAppOf({ today: '2026-11-15' })
    const tab = Router.memoryHistory('/essais')
    return Effect.gen(function* () {
      const app = yield* opened
      const { play, router, address } = app
      yield* taken(app)
      yield* router.navigate('/objectifs')
      yield* play.expect(title('Objectifs')).toExist()
      // Two entries at once: the ideas as they were before it
      tab.go(-2)
      yield* play.expect(lead).toHaveText('Ton essai est enregistré.')
      yield* play.click(button('Supprimer cet essai'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(title('Essais')).toBeFocused()
      yield* play.expect(erased).toHaveText('Essai supprimé.')
      yield* play.expect(link('Préparer cet essai')).toBeAbsent()
      assert.strictEqual(address(), '/essais')
    }).pipe(over(layer('/essais', tab)))
  })

  test.effect('gives a trial shown in place of the ideas its own page once decided', () =>
    Effect.forEach(
      [
        { today: '2026-11-30', taps: ['Garder'], says: 'Tu as choisi de garder ce changement.' },
        {
          today: '2026-11-21',
          taps: ['Abandonner cet essai', 'Abandonner'],
          says: 'Tu as choisi d’abandonner ce changement.',
        },
      ],
      ({ today, taps, says }) => {
        const tab = Router.memoryHistory('/essais')
        const answered = Latch.makeUnsafe()
        return Effect.gen(function* () {
          yield* Effect.gen(function* () {
            const { play, router } = yield* opened
            yield* play.click(ask)
            yield* play.expect(title('Les idées de Claude')).toExist()
            yield* router.navigate('/objectifs')
          }).pipe(over(trialsAppOf({ today: '2026-11-15' }).layer('/essais', tab)))
          // Saved on the phone since, the tab reloaded on the other page
          yield* Effect.gen(function* () {
            const { play, router, address } = yield* opened
            yield* router.back
            assert.strictEqual(address(), '/essais?view=ideas')
            yield* Effect.forEach(taps, (name) => play.click(button(name)))
            // Its own address before the answer
            assert.strictEqual(address(), hrefOf(COFFEE))
            yield* answered.open
            yield* play.expect(title('Essais')).toBeFocused()
            yield* play.expect(said).toHaveText('Décision enregistrée.')
            yield* play.expect(lead).toHaveText(says)
            assert.strictEqual(address(), hrefOf(COFFEE))
          }).pipe(
            over(
              trialsAppOf({
                today,
                trials: [trialOf()],
                waits: { DecideExperiment: [answered.await] },
              }).layer('/essais', tab)
            )
          )
        })
      }
    )
  )

  test.effect('back from another page, asks no more of a goal than of a trial kept before', () => {
    const { layer } = trialsAppOf(PIANO_KEPT)
    return Effect.gen(function* () {
      const { play, router, follow } = yield* opened
      yield* play.click(button('Garder'))
      yield* follow(link('Voir les essais décidés'), '/essais?view=decided')
      yield* play.expect(title('Essais décidés')).toExist()
      yield* router.back
      yield* aMoment
      yield* play.click(button('Modifier l’objectif'))
      yield* play.expect(said).toHaveText('Ton objectif a été mis à jour.')
      yield* router.navigate('/objectifs')
      yield* play.expect(title('Objectifs')).toExist()
      yield* router.back
      yield* play.expect(lead).toHaveText('Tu as gardé ce changement aujourd’hui.')
      yield* play.expect(text('Pour la suite')).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('moves the goal’s action to the moment kept, once one says so', () => {
    const moved = Latch.makeUnsafe()
    const { called, layer } = trialsAppOf({
      ...PIANO_KEPT,
      waits: { AdaptAction: [moved.await] },
    })
    return Effect.gen(function* () {
      const { play, address, follow, router } = yield* opened
      yield* play.expect(lead).toHaveText('Ta régularité est passée de 60 % à 80 %.')
      yield* play.click(button('Garder'))
      yield* play.expect(title('Essais')).toBeFocused()
      yield* play.expect(said).toHaveText('Décision enregistrée.')
      yield* play.expect(lead).toHaveText('Tu as choisi de garder ce changement.')
      // The one decided keeps its address: it is no longer the one the page opens on
      assert.strictEqual(address(), hrefOf(COFFEE))
      yield* play
        .expect(text('Remplacer'))
        .toHaveText('Remplacer « après le café » par « après le déjeuner » pour « Jouer » ?')
      yield* aMoment
      yield* play.click(button('Modifier l’objectif'))
      yield* play.expect(said).toHaveText('')
      yield* play.expect(button('Plus tard')).toHaveAttribute('aria-disabled', 'true')
      // Neither is answered while the change is out
      yield* play.click(button('Plus tard'))
      yield* play.expectIgnored()
      yield* play.click(button('Modifier l’objectif'))
      yield* moved.open
      yield* play.expect(said).toHaveText('Ton objectif a été mis à jour.')
      yield* play.expect(title('Essais')).toBeFocused()
      yield* play.expect(text('Pour la suite')).toBeAbsent()
      assert.deepStrictEqual(called, [
        ['DecideExperiment', { id: COFFEE, to: 'kept', note: null }],
        [
          'AdaptAction',
          {
            id: PIANO,
            action: PLAY,
            to: { text: 'Jouer', cue: 'après le déjeuner', per_week: 5, check: null, dose: DOSE },
          },
        ],
      ])
      yield* follow(link('Voir les essais décidés'), '/essais?view=decided')
      yield* play.expect(rows).toHaveText('Le dernier café avant 14 h Gardé · 30 novembre')
      yield* router.back
      yield* play.expect(lead).toHaveText('Tu as choisi de garder ce changement.')
    }).pipe(over(layer('/essais')))
  })

  test.effect('takes the second of a double press for nothing of what came in its place', () => {
    const soon = later('2026-12-01', 'Lire le soir', '2026-11-30')
    const { called, layer } = trialsAppOf({ ...PIANO_KEPT, trials: [PLAYED, soon] })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(button('Supprimer « Lire le soir »'))
      yield* play.click(button('Supprimer'))
      // The next trial, then its goal: each with its own yes
      yield* play.click(button('Garder'))
      assert.strictEqual(called.length, 1)
      yield* aMoment
      yield* play.click(button('Garder'))
      yield* play.click(button('Plus tard'))
      yield* play.expectIgnored()
      yield* play.click(button('Modifier l’objectif'))
      assert.strictEqual(called.length, 2)
      yield* aMoment
      yield* play.click(button('Modifier l’objectif'))
      yield* play.expect(said).toHaveText('Ton objectif a été mis à jour.')
    }).pipe(over(layer(hrefOf(soon.id))))
  })

  test.effect('leaves the goal as it is', () => {
    const { called, layer } = trialsAppOf(PIANO_KEPT)
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(button('Garder'))
      yield* aMoment
      yield* play.click(button('Plus tard'))
      yield* play.expect(said).toHaveText('Ton objectif reste inchangé.')
      yield* play.expect(title('Essais')).toBeFocused()
      yield* play.expect(text('Pour la suite')).toBeAbsent()
      assert.deepStrictEqual(
        Arr.map(called, ([call]) => call),
        ['DecideExperiment']
      )
    }).pipe(over(layer('/essais')))
  })

  test.effect('leads to the goal when no moment is named, and only as it is decided', () => {
    const { layer } = trialsAppOf({
      ...PIANO_KEPT,
      trials: [{ ...PLAYED, intervention: 'Je joue sans le téléphone.' }],
    })
    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const { play } = yield* opened
        yield* play.click(button('Garder'))
        yield* play
          .expect(link('Modifier l’objectif'))
          .toHaveAttribute('href', `/objectifs?goal=${encodeURIComponent(PIANO)}#objectif-${PIANO}`)
        yield* play.expect(button('Modifier l’objectif')).toBeAbsent()
        yield* play.expect(button('Plus tard')).toExist()
      })
      // The page opened again, at the same address
      const { play } = yield* opened
      yield* play.expect(lead).toHaveText('Tu as gardé ce changement aujourd’hui.')
      yield* play.expect(text('Pour la suite')).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('asks nothing of the goal of a trial dropped, nor of a goal closed since', () =>
    Effect.forEach(
      [
        { decided: 'Abandonner', view: {} },
        { decided: 'Garder', view: { goals: [] } },
      ],
      ({ decided, view }) =>
        Effect.gen(function* () {
          const { play } = yield* opened
          yield* play.click(button(decided))
          yield* play.expect(said).toHaveText('Décision enregistrée.')
          yield* play.expect(text('Pour la suite')).toBeAbsent()
        }).pipe(over(trialsAppOf({ ...PIANO_KEPT, view }).layer('/essais')))
    )
  )

  test.effect('says what the server did, midnight passed since the page was read', () => {
    // On its second day a trial dropped is no longer erased
    const { layer } = trialsAppOf({
      today: '2026-11-17',
      trials: [trialOf()],
      view: { today: '2026-11-16' },
    })
    return Effect.gen(function* () {
      const { play, address } = yield* opened
      yield* play.click(button('Supprimer cet essai'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(said).toHaveText('Décision enregistrée.')
      yield* play.expect(kicker).toHaveText('Abandonné · 1 jour')
      assert.strictEqual(address(), hrefOf(COFFEE))
    }).pipe(over(layer('/essais')))
  })

  test.effect('erases a trial up to its first day, once one says so twice', () => {
    const soon = later('2026-11-30', 'Lire le soir', '2026-11-20')
    const { layer } = trialsAppOf({ today: '2026-11-21', trials: [trialOf(), soon] })
    return Effect.gen(function* () {
      const { play, address } = yield* opened
      const line = button('Supprimer « Lire le soir »')
      yield* play.expect(text('Ton autre essai')).toExist()
      yield* play.click(line)
      yield* play
        .expect(HtmlLocator.role('group', { name: 'Supprimer « Lire le soir » ?' }))
        .toExist()
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* play.press('Escape')
      yield* play.expect(line).toBeFocused()
      yield* play.click(line)
      yield* play.click(button('Annuler'))
      yield* play.expect(line).toBeFocused()
      yield* play.click(line)
      yield* play.click(button('Supprimer'))
      yield* play.expect(said).toHaveText('Essai supprimé.')
      yield* play.expect(title('Essais')).toBeFocused()
      // The one under way takes its place, none is among the decided
      assert.strictEqual(address(), '/essais')
      yield* play.expect(text('Jour 6 sur 14')).toExist()
      yield* play.expect(link('Essais décidés')).toBeAbsent()
      yield* play.expect(said).toHaveAttribute('class', 'sr-only')
    }).pipe(over(layer(hrefOf(soon.id))))
  })

  test.effect('drops a trial on the way, kept among the decided', () => {
    const { layer } = trialsAppOf({ today: '2026-11-21', trials: [trialOf()] })
    return Effect.gen(function* () {
      const { play, address, follow } = yield* opened
      yield* play.click(button('Abandonner cet essai'))
      yield* play.expect(button('Continuer l’essai')).toBeFocused()
      yield* play.expect(text('Tu le retrouveras dans tes essais décidés.')).toExist()
      yield* play.click(button('Abandonner'))
      yield* play.expect(title('Essais')).toBeFocused()
      yield* play.expect(said).toHaveText('Décision enregistrée.')
      yield* play.expect(lead).toHaveText('Tu as choisi d’abandonner ce changement.')
      yield* play.expect(kicker).toHaveText('Abandonné · 5 jours')
      yield* play.expect(text('5 nuits mesurées sur 5')).toExist()
      assert.strictEqual(address(), hrefOf(COFFEE))
      // What was said of a decision stays with it
      yield* follow(link('Retour aux essais'), '/essais')
      yield* play.expect(kicker).toHaveText('Ton prochain essai')
      yield* play.expect(said).toHaveAttribute('class', 'sr-only')
    }).pipe(over(layer('/essais')))
  })

  test.effect('says on the start that a trial was erased, until something else is done', () => {
    const { layer } = trialsAppOf({ today: '2026-11-16', trials: [trialOf()] })
    return Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.click(button('Supprimer cet essai'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(kicker).toHaveText('Ton premier essai')
      yield* play.expect(said).toHaveText('Essai supprimé.')
      yield* play.expect(said).toHaveAttribute('class', 'trial-status')
      yield* play.expect(link('Essais décidés')).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('says a write refused beside its trial alone, and sends the next one', () => {
    const read: Experiment = {
      ...later('2026-09-07', 'Lire le soir', '2026-09-01'),
      decision: { to: 'dropped', on: '2026-09-10', note: null },
    }
    const { called, layer } = trialsAppOf({
      today: '2026-11-30',
      trials: [WALKED, trialOf(), read],
      waits: { DecideExperiment: [Effect.fail(FULL)] },
    })
    return Effect.gen(function* () {
      const { play, router } = yield* opened
      yield* play.click(button('Garder'))
      yield* play.expect(alert).toHaveText('Le disque est plein.')
      yield* play.expect(button('Garder')).toBeFocused()
      yield* play.expect(button('Garder')).toHaveAttribute('aria-disabled', false)
      yield* router.navigate(hrefOf(COFFEE))
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Le dernier café avant 14 h', level: 2 }))
        .toExist()
      yield* play.expect(button('Garder')).toExist()
      yield* play.expect(alert).toBeAbsent()
      yield* router.navigate(hrefOf(read.id))
      yield* play.expect(decision).toHaveText(RECORDED)
      yield* router.back
      yield* play.expect(button('Garder')).toExist()
      yield* router.back
      yield* play.expect(alert).toHaveText('Le disque est plein.')
      yield* play.click(button('Garder'))
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(lead).toHaveText('Tu as choisi de garder ce changement.')
      assert.strictEqual(called.length, 2)
    }).pipe(over(layer('/essais')))
  })

  test.effect('shows a trial as another device left it, and why a press here came too late', () =>
    Effect.forEach(
      [
        {
          today: '2026-11-30',
          there: [
            trialOf({ decision: { to: 'dropped', on: '2026-11-30', note: 'Dur le lundi.' } }),
          ],
          waits: {},
          taps: ['Garder'],
          says: 'Tu as abandonné ce changement aujourd’hui.',
          paper: 'Abandonné · 14 jours',
          why: 'Une décision a déjà été prise pour cet essai.',
          card: 'Une décision a déjà été prise pour cet essai.Dur le lundi.Voir les essais décidés',
        },
        // Decided here, its answer lost: nothing was refused
        {
          today: '2026-11-30',
          there: [trialOf({ decision: { to: 'kept', on: '2026-11-30', note: null } })],
          waits: { DecideExperiment: [Effect.fail(CUT)] },
          taps: ['Garder'],
          says: 'Tu as gardé ce changement aujourd’hui.',
          paper: 'Gardé · 14 jours',
          why: null,
          card: RECORDED,
        },
        // Deleted: nothing is left to say it beside
        {
          today: '2026-11-15',
          there: [],
          waits: {},
          taps: ['Supprimer cet essai', 'Supprimer'],
          says: 'Essaie un seul changement à la fois.',
          paper: 'Ton premier essai',
          why: null,
          card: null,
        },
      ],
      ({ today, there, waits, taps, says, paper, why, card }) => {
        const { phone, layer } = trialsAppOf({ today, trials: [trialOf()], waits })
        return Effect.gen(function* () {
          const { play } = yield* opened
          phone(there)
          yield* Effect.forEach(taps, (name) => play.click(button(name)))
          yield* play.expect(lead).toHaveText(says)
          yield* play.expect(kicker).toHaveText(paper)
          yield* why === null ? play.expect(alert).toBeAbsent() : play.expect(alert).toHaveText(why)
          yield* card === null
            ? play.expect(decision).toBeAbsent()
            : play.expect(decision).toHaveText(card)
          yield* play.expect(said).toHaveText('')
          // What was pressed is gone: the title takes the focus
          yield* play.expect(title('Essais')).toBeFocused()
        }).pipe(over(layer('/essais')))
      }
    )
  )

  test.effect('says that another decision came first until one leaves the trial', () => {
    const { phone, layer } = trialsAppOf({
      today: '2026-11-30',
      trials: [trialOf()],
      waits: { DecideExperiment: [Effect.fail(FULL)] },
    })
    return Effect.gen(function* () {
      const { play, router, follow } = yield* opened
      yield* play.click(button('Garder'))
      yield* play.expect(alert).toHaveText('Le disque est plein.')
      // Whatever the press was refused for
      phone([trialOf({ decision: { to: 'dropped', on: '2026-11-30', note: null } })])
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(decision).toHaveText(TOO_LATE)
      yield* follow(link('Voir les essais décidés'), '/essais?view=decided')
      yield* play.expect(title('Essais décidés')).toExist()
      yield* router.back
      yield* play.expect(decision).toHaveText(RECORDED)
    }).pipe(over(layer('/essais')))
  })

  test.effect('says why a goal was not changed, once deleted or changed on another device', () =>
    Effect.forEach(
      [
        { goals: [], waits: {}, why: 'Cet objectif n’existe plus.', follows: false },
        // Cut, and nothing left to try again: the server answers since
        { goals: [], waits: { AdaptAction: [Effect.fail(CUT)] }, why: null, follows: false },
        // Another method, its one action after lunch already: « Modifier l’objectif » leads to the goal
        {
          goals: [
            {
              ...pianoOn('2026-11-30'),
              method: methodOf([playing({ id: SING, cue: 'après le déjeuner' })]),
            },
          ],
          waits: {},
          why: 'Cette action n’est plus dans la méthode suivie.',
          follows: true,
        },
      ],
      ({ goals, waits, why, follows }) => {
        const { phoneGoals, layer } = trialsAppOf({ ...PIANO_KEPT, waits })
        return Effect.gen(function* () {
          const { play } = yield* opened
          yield* play.click(button('Garder'))
          yield* aMoment
          phoneGoals(goals)
          yield* play.click(button('Modifier l’objectif'))
          yield* follows
            ? play.expect(link('Modifier l’objectif')).toExist()
            : play.expect(text('Pour la suite')).toBeAbsent()
          yield* why === null ? play.expect(alert).toBeAbsent() : play.expect(alert).toHaveText(why)
          yield* play.expect(text('Décision enregistrée')).toExist()
          yield* play.expect(title('Essais')).toBeFocused()
        }).pipe(over(layer('/essais')))
      }
    )
  )

  test.effect(
    'says under the decision that its goal is gone, until one opens the trial again',
    () => {
      const { phoneGoals, layer } = trialsAppOf(PIANO_KEPT)
      return Effect.gen(function* () {
        const { play, follow } = yield* opened
        yield* play.click(button('Garder'))
        yield* aMoment
        phoneGoals([])
        yield* play.click(button('Modifier l’objectif'))
        yield* play.expect(kicker).toHaveText('Gardé · 14 jours')
        yield* play
          .expect(decision)
          .toHaveText('Décision enregistréeCet objectif n’existe plus.Voir les essais décidés')
        yield* follow(link('Voir les essais décidés'), '/essais?view=decided')
        yield* follow(link(/^Le dernier café/u), hrefOf(COFFEE))
        yield* play.expect(kicker).toHaveText('Gardé · 14 jours')
        yield* play.expect(decision).toHaveText(RECORDED)
      }).pipe(over(layer('/essais')))
    }
  )

  test.effect('says a goal change refused beside its buttons, which keep the focus', () => {
    const { layer } = trialsAppOf({
      ...PIANO_KEPT,
      waits: { AdaptAction: [Effect.fail(FULL)] },
    })
    return Effect.gen(function* () {
      const { play, follow } = yield* opened
      yield* play.click(button('Garder'))
      yield* aMoment
      yield* play.click(button('Modifier l’objectif'))
      yield* play.expect(alert).toHaveText('Le disque est plein.')
      yield* play.expect(button('Modifier l’objectif')).toBeFocused()
      // Opened again, they are there to press, and no more is said of it
      yield* follow(link('Voir les essais décidés'), '/essais?view=decided')
      yield* follow(link(/^Le dernier café/u), hrefOf(COFFEE))
      yield* play.expect(button('Modifier l’objectif')).toExist()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer('/essais')))
  })

  test.effect('says each of two trials saved in a row', () => {
    const second = Latch.makeUnsafe()
    const { layer } = trialsAppOf({
      today: '2026-11-15',
      waits: { SaveExperiment: [Effect.void, second.await] },
    })
    return Effect.gen(function* () {
      const { play, follow } = yield* opened
      yield* written(play)
      yield* play.expect(said).toHaveText('Ton essai est enregistré.')
      yield* follow(link('Créer un essai'), '/essais?view=new')
      yield* written(play)
      yield* play.expect(said).toHaveText('')
      yield* second.open
      yield* play.expect(said).toHaveText('Ton essai est enregistré.')
      yield* play.expect(title('Essais')).toBeFocused()
    }).pipe(over(layer('/essais?view=new')))
  })

  test.effect('says each of two decisions in a row', () => {
    const second = Latch.makeUnsafe()
    const { called, layer } = trialsAppOf({
      today: '2026-11-30',
      trials: [trialOf(), WALKED],
      waits: { DecideExperiment: [Effect.void, second.await] },
    })
    return Effect.gen(function* () {
      const { play, follow } = yield* opened
      yield* play.click(button('Abandonner'))
      yield* play.expect(said).toHaveText('Décision enregistrée.')
      yield* follow(link('Retour aux essais'), '/essais')
      yield* aMoment
      yield* play.click(button('Garder'))
      yield* play.expect(said).toHaveText('')
      yield* play.click(button('Abandonner'))
      yield* second.open
      yield* play.expect(said).toHaveText('Décision enregistrée.')
      yield* play.expect(lead).toHaveText('Tu as choisi de garder ce changement.')
      assert.strictEqual(called.length, 2)
    }).pipe(over(layer('/essais')))
  })

  test.effect('says that the trials do not load', () =>
    Effect.gen(function* () {
      const { play } = yield* opened
      yield* play.expect(title('Essais')).toExist()
      yield* play.expect(text('Les essais ne se chargent pas.')).toExist()
    }).pipe(
      over(
        Layer.mergeAll(
          Router.memory({ routes: AppRoute, url: '/essais' }),
          apiOf({
            Settings: () => Effect.succeed({ theme: 'classic', features: ['experiments'] }),
            Experiments: () => Effect.fail(new Refused({ status: 500, message: 'Illisible.' })),
          })
        ).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  )
})
