// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { GoalsView } from '../../api/views.ts'
import type { Instant } from '../../caffeine/intake.ts'
import type { Goal } from '../../goals/goal.ts'
import { DOSE } from '../../goals/testing.ts'
import { sessionKey } from '../goals/guided.ts'
import {
  GOAL,
  goalsTrackerOf,
  overOn,
  PIANO,
  PLAY,
  PLAYING,
  READ,
  READING,
  readOnce,
  SUGAR_FREE,
  TODAY,
  WALK,
  WALKING,
} from '../goals/testing.ts'
import { AppRoute } from '../routes.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { GoalsPage } from './goals-page.ts'

// The /objectifs page on a test host, its writes answered by the core's own functions. What a goal's
// card does is in goals/goal-card.test.ts

const page = (
  goals: ReadonlyArray<Goal>,
  view: Partial<GoalsView> = {},
  calls: Parameters<typeof apiOf>[0] = {}
) => {
  const tracker = goalsTrackerOf(goals, view)
  return {
    tracker,
    layer: apiOf({ ...tracker.calls, ...calls }).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const pageOf = (search: { readonly goal?: Instant; readonly milestones?: Instant } = {}) =>
  HtmlPlay.make(GoalsPage, { route: AppRoute.Goals({ search }) })

const card = (title: string) => HtmlLocator.role('heading', { name: title, level: 2 })
const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const text = (part: string) => Locator.text(part, { exact: false })
const alert = HtmlLocator.role('alert')
const lead = Locator.className('lead')
const newGoal = Locator.className('goal-new')
// Today's box of an action without a dose
const box = (action: string) =>
  HtmlLocator.role('checkbox', { name: `Fait aujourd’hui : ${action}` })
// A button folded in a <details> the browser opens by itself (the test host does not)
const folded = (name: string) => HtmlLocator.role('button', { name, hidden: true })
const list = HtmlLocator.role('navigation', { name: 'Tes objectifs' })
// Where a goal's card stands: lit while it is the one beside the list
const slot = (title: string) =>
  Locator.make(`the slot of ${title}`, (root) =>
    Arr.filter(
      Locator.all(root, Locator.className('goal-slot')),
      (node) => card(title).all(node).length > 0
    )
  )

describe('GoalsPage', () => {
  test.effect('tells how the open goals go, then each of them, and the closed ones folded', () => {
    const { layer } = page([READING, WALKING, SUGAR_FREE])
    return Effect.gen(function* () {
      const play = yield* pageOf()
      assert.strictEqual(play.root.head().title, 'Objectifs')
      yield* play
        .expect(lead)
        .toHaveText(
          'Lire tous les soirs coince sur « Téléphone hors de la chambre ». Marcher après le déjeuner n’a pas encore commencé.'
        )
      yield* play.expect(Locator.className('goal-story')).toHaveCount(2)
      yield* play.expect(card('Lire tous les soirs')).toExist()
      yield* play.expect(box('Lire dix pages')).toExist()
      // The one without a method asks for one first
      yield* play.expect(card('Marcher après le déjeuner')).toExist()
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Choisir une méthode', level: 3 }))
        .toExist()
      // The closed one at the end, its day and its method as it ended
      yield* play.expect(text('Terminés (1)')).toExist()
      yield* play.expect(text('Atteint le 30 novembre')).toExist()
      yield* play.expect(text('La tisane : 100 % sur ses 28 derniers jours.')).toExist()
      yield* play.expect(folded('Rouvrir')).toExist()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  for (const { name, goals } of [
    { name: 'its goals', goals: [WALKING] },
    { name: 'no goal', goals: [] },
  ]) {
    test.effect(`opens the breathing from its head, with ${name}`, () => {
      const { layer } = page(goals)
      return Effect.gen(function* () {
        const play = yield* pageOf()
        yield* play
          .expect(
            Locator.inside(
              Locator.className('page-head'),
              HtmlLocator.role('link', { name: 'Respirer' })
            )
          )
          .toHaveAttribute('href', '/objectifs/seance')
      }).pipe(over(layer))
    })
  }

  test.effect('says the session left in this browser until its action begins again', () => {
    const { layer, tracker } = page([PLAYING])
    const kept = deviceOf({ store: { [sessionKey(PLAY)]: overOn('2026-12-23') } }).layer
    const left = HtmlLocator.role('link', { name: 'Noter la séance' })
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(`${TODAY}T07:00:00.000Z`))
      const play = yield* pageOf()
      yield* play.expect(left).toExist()
      // Its cue changed from another window: the days before are no longer this action's
      const to = { text: 'Jouer', cue: 'après le déjeuner', per_week: 5, check: null, dose: DOSE }
      yield* tracker.calls.AdaptAction({ id: PIANO, action: PLAY, to })
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(text('Après le déjeuner')).toExist()
      yield* play.expect(left).toBeAbsent()
    }).pipe(over(Layer.merge(layer, kept)))
  })

  test.effect('counts what is left of the week as the days are noted', () => {
    const { layer } = page([
      { ...PLAYING, ticks: [...PLAYING.ticks, { action: PLAY, day: '2026-12-23', amount: 45 }] },
    ])
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.expect(lead).toHaveText('Encore deux séances pour tenir ta semaine.')
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(lead).toHaveText('Encore une séance pour tenir ta semaine.')
    }).pipe(over(layer))
  })

  test.effect('takes back what was noted here once it is read so, not read before', () => {
    let isCut = false
    const { calls } = goalsTrackerOf([PLAYING])
    const { layer } = page(
      [],
      {},
      {
        ...calls,
        Goals: () =>
          isCut ? Effect.fail(new Refused({ status: 500, message: 'Coupé.' })) : calls.Goals(),
      }
    )
    return Effect.gen(function* () {
      const play = yield* pageOf()
      isCut = true
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(button('Annuler')).toExist()
      // Taken back from elsewhere: the next reading is the same as the last one
      yield* calls.TickAction({ id: PIANO, action: PLAY, day: TODAY, done: false })
      isCut = false
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(button('Fait (45 min)')).toExist()
      yield* play.expect(button('Annuler')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('lists the open goals beside the one shown, and a new one', () => {
    const { layer } = page([READING, WALKING])
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play
        .expect(Locator.inside(list, button(/Lire tous les soirs/u)))
        .toHaveText('Lire tous les soirsÀ ajuster')
      yield* play
        .expect(Locator.inside(list, button(/Marcher/u)))
        .toHaveText('Marcher après le déjeunerSans méthode')
      yield* play.expect(slot('Lire tous les soirs')).toHaveAttribute('class', 'goal-slot on')
      yield* play.click(Locator.inside(list, button(/Marcher/u)))
      yield* play.expect(slot('Marcher après le déjeuner')).toHaveAttribute('class', 'goal-slot on')
      yield* play.expect(slot('Lire tous les soirs')).toHaveAttribute('class', 'goal-slot')
      // A new goal shown beside the list starts at its first question
      yield* play.click(Locator.inside(list, button('Un nouvel objectif')))
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Qu’est-ce que tu veux changer ?', level: 2 }))
        .toExist()
    }).pipe(over(layer))
  })

  test.effect('says the season under way on the card of a goal it puts in front, alone', () => {
    const { layer } = page([WALKING, READING], {
      season: { name: 'Cap sur l’hiver', week: 8, weeks: 12, goals: [GOAL] },
    })
    const link = HtmlLocator.role('link', { name: 'Cap sur l’hiver, semaine 8 sur 12' })
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.expect(link).toHaveCount(1)
      yield* play
        .expect(Locator.inside(slot('Lire tous les soirs'), link))
        .toHaveAttribute('href', '/progression')
      yield* play.expect(text('Cap sur l’hiver · Sem. 8 sur 12')).toExist()
    }).pipe(over(layer))
  })

  test.effect('shows the goal its address names', () => {
    const { layer } = page([WALKING, READING])
    return Effect.gen(function* () {
      const play = yield* pageOf({ goal: GOAL })
      yield* play.expect(slot('Lire tous les soirs')).toHaveAttribute('class', 'goal-slot on')
      // Where the address scrolls to: a phone shows every goal, one under the other
      yield* play.expect(slot('Lire tous les soirs')).toHaveAttribute('id', `objectif-${GOAL}`)
      yield* play.expect(slot('Marcher après le déjeuner')).toHaveAttribute('class', 'goal-slot')
      yield* play.expect(button('Ajouter mon premier jalon')).toBeAbsent()
      // And where the focus goes, back from « Mon écran » too
      yield* play.expect(slot('Lire tous les soirs')).toHaveAttribute('autofocus', '')
      yield* play.expect(Locator.attr('autofocus')).toHaveCount(1)
    }).pipe(over(layer))
  })

  test.effect('shows the goal whose milestones its address names, open', () => {
    const { layer } = page([WALKING, READING], { progression: true })
    return Effect.gen(function* () {
      const play = yield* pageOf({ milestones: GOAL })
      yield* play.expect(slot('Lire tous les soirs')).toHaveAttribute('class', 'goal-slot on')
      yield* play.expect(slot('Marcher après le déjeuner')).toHaveAttribute('class', 'goal-slot')
      // Its line takes the focus as the address leads there, and the other goal's stays closed
      const line = Locator.and(Locator.tag('summary'), Locator.attr('id', `jalons-${GOAL}`))
      yield* play.expect(line).toHaveText('Jalons et prochaine étape')
      yield* play.expect(line).toHaveAttribute('autofocus', '')
      yield* play.expect(Locator.attr('autofocus')).toHaveCount(1)
      yield* play.expect(folded('Ajouter mon premier jalon')).toHaveCount(2)
      yield* play
        .expect(Locator.inside(slot('Lire tous les soirs'), button('Ajouter mon premier jalon')))
        .toExist()
      yield* play.expect(button('Ajouter mon premier jalon')).toHaveCount(1)
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Voir ma progression' }))
        .toHaveAttribute('href', '/progression')
      // What is chosen in the list comes before the address
      yield* play.click(Locator.inside(list, button(/Marcher/u)))
      yield* play.expect(slot('Marcher après le déjeuner')).toHaveAttribute('class', 'goal-slot on')
    }).pipe(over(layer))
  })

  test.effect.each([
    { search: { goal: SUGAR_FREE.id }, what: 'closed' },
    { search: { milestones: SUGAR_FREE.id }, what: 'closed' },
    { search: { milestones: '2026-01-01T08:00:00.000Z' as Instant }, what: 'gone' },
  ])('shows the first goal for an address whose goal is $what', ({ search }) => {
    const { layer } = page([WALKING, READING, SUGAR_FREE])
    return Effect.gen(function* () {
      const play = yield* pageOf(search)
      yield* play.expect(slot('Marcher après le déjeuner')).toHaveAttribute('class', 'goal-slot on')
      yield* play.expect(button('Ajouter mon premier jalon')).toBeAbsent()
      // The levels are off: nothing leads there
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Voir ma progression', hidden: true }))
        .toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('reads the goals again every five minutes while the page is shown', () => {
    let reads = 0
    const tracker = goalsTrackerOf([READING])
    const { layer } = page(
      [READING],
      {},
      {
        Goals: () => {
          reads += 1
          return tracker.calls.Goals()
        },
      }
    )
    return Effect.gen(function* () {
      yield* pageOf()
      yield* TestClock.adjust('4 minutes')
      assert.strictEqual(reads, 1)
      yield* TestClock.adjust('1 minute')
      assert.strictEqual(reads, 2)
    }).pipe(over(layer))
  })

  test.effect('creates a goal in a conversation, refusing one without its words', () => {
    const { layer, tracker } = page([])
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.expect(text('Aucun objectif en cours.')).toExist()
      yield* play.expect(text('étape 1 sur 5')).toExist()
      const wanted = HtmlLocator.label('Je veux…')
      yield* play.submit(wanted)
      yield* play.expect(alert).toHaveText('Écris ce que tu veux.')
      yield* play.type(wanted, 'Perdre trois kilos')
      yield* play.submit(wanted)
      // Each answer read back above the next question
      yield* play.expect(text('étape 2 sur 5')).toExist()
      yield* play.expect(Locator.className('goal-answers')).toHaveText('Je veux Perdre trois kilos')
      yield* play.click(button('Passer'))
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Qu’est-ce qui t’en empêche ?', level: 2 }))
        .toExist()
      yield* play.click(button('Retour'))
      yield* play.expect(HtmlLocator.label('Pourquoi c’est important')).toHaveValue('')
      yield* play.submit(HtmlLocator.label('Pourquoi c’est important'))
      yield* play.type(HtmlLocator.label('Ce qui t’en empêche'), 'les apéros')
      yield* play.submit(HtmlLocator.label('Ce qui t’en empêche'))
      yield* play
        .expect(Locator.className('goal-answers'))
        .toHaveText('Je veux Perdre trois kilosCe qui bloque les apéros')
      yield* play.submit(HtmlLocator.label('D’ici le'))
      yield* play.type(HtmlLocator.label('Quoi'), 'Poids')
      yield* play.type(HtmlLocator.label('Unité'), 'kg')
      yield* play.type(HtmlLocator.label('Départ'), '74,5')
      yield* play.type(HtmlLocator.label('Cible'), '71,5')
      yield* play.click(button('Créer l’objectif'))
      assert.deepStrictEqual(tracker.called, [
        [
          'CreateGoal',
          {
            title: 'Perdre trois kilos',
            why: null,
            obstacle: 'les apéros',
            by: null,
            measure: { label: 'Poids', unit: 'kg', start: 74.5, target: 71.5 },
          },
        ],
      ])
      // Shown at once, to choose its method
      yield* play.expect(card('Perdre trois kilos')).toExist()
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Choisir une méthode', level: 3 }))
        .toExist()
      yield* play.expect(Locator.inside(newGoal, button('Un nouvel objectif'))).toExist()
    }).pipe(over(layer))
  })

  test.effect('never locks the steps before a measure half typed, checked at the create', () => {
    const { layer, tracker } = page([])
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.type(HtmlLocator.label('Je veux…'), 'Perdre trois kilos')
      yield* play.submit(HtmlLocator.label('Je veux…'))
      yield* play.click(button('Passer'))
      yield* play.click(button('Passer'))
      yield* play.click(button('Pas de date'))
      yield* play.type(HtmlLocator.label('Quoi'), 'Poids')
      yield* play.click(button('Retour'))
      yield* play.expect(text('étape 4 sur 5')).toExist()
      yield* play.submit(HtmlLocator.label('D’ici le'))
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(text('étape 5 sur 5')).toExist()
      yield* play.expect(HtmlLocator.label('Quoi')).toHaveValue('Poids')
      yield* play.click(button('Créer l’objectif'))
      yield* play.expect(alert).toHaveText('Le départ est un nombre.')
      assert.deepStrictEqual(tracker.called, [])
    }).pipe(over(layer))
  })

  test.effect('creates a goal without a date nor a measure', () => {
    const { layer, tracker } = page([WALKING])
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.click(Locator.inside(newGoal, button('Un nouvel objectif')))
      yield* play.type(Locator.inside(newGoal, HtmlLocator.label('Je veux…')), 'Cuisiner')
      yield* play.submit(Locator.inside(newGoal, HtmlLocator.label('Je veux…')))
      yield* play.type(
        Locator.inside(newGoal, HtmlLocator.label('Pourquoi c’est important')),
        'manger mieux'
      )
      yield* play.submit(Locator.inside(newGoal, HtmlLocator.label('Pourquoi c’est important')))
      yield* play.click(button('Passer'))
      yield* play.click(button('Pas de date'))
      yield* play.click(button('Sans chiffre'))
      assert.deepStrictEqual(tracker.called, [
        [
          'CreateGoal',
          { title: 'Cuisiner', why: 'manger mieux', obstacle: null, by: null, measure: null },
        ],
      ])
    }).pipe(over(layer))
  })

  test.effect('closes a goal, then opens it again', () => {
    const { layer, tracker } = page([WALKING])
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.click(folded('Abandonner'))
      yield* play.expect(card('Marcher après le déjeuner')).toBeAbsent()
      yield* play.expect(text('Abandonné le 24 décembre')).toExist()
      yield* play.click(folded('Rouvrir'))
      assert.deepStrictEqual(tracker.called, [
        ['SetGoalState', { id: WALK, to: 'dropped' }],
        ['SetGoalState', { id: WALK, to: 'open' }],
      ])
      yield* play.expect(card('Marcher après le déjeuner')).toExist()
      yield* play.expect(text('Terminés')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('keeps what was read and what is typed when the read again fails', () => {
    const { layer, tracker } = page(
      [READING],
      {},
      { Goals: readOnce(goalsTrackerOf([READING]).calls.Goals) }
    )
    return Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.click(Locator.inside(newGoal, button('Un nouvel objectif')))
      const wanted = Locator.inside(newGoal, HtmlLocator.label('Je veux…'))
      yield* play.type(wanted, 'Marcher chaque midi')
      yield* play.click(box('Lire dix pages'))
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: GOAL, action: READ, day: TODAY, done: true }],
      ])
      yield* play.expect(alert).toHaveText('Pas à jour, la dernière lecture a échoué.')
      yield* play.expect(wanted).toHaveValue('Marcher chaque midi')
      yield* play.expect(card('Lire tous les soirs')).toExist()
    }).pipe(over(layer))
  })

  test.effect('says so when the goals cannot be read', () =>
    Effect.gen(function* () {
      const play = yield* pageOf()
      yield* play.expect(alert).toHaveText('Les objectifs ne se chargent pas.')
    }).pipe(
      over(
        apiOf({
          Goals: () =>
            Effect.fail(new Refused({ status: 500, message: 'The server could not answer.' })),
        }).pipe(Layer.provideMerge(TestHost.layer()))
      )
    )
  )

  test.effect('hydrates what the server rendered', () => {
    const { layer } = page([READING, SUGAR_FREE])
    return Effect.gen(function* () {
      const result = yield* ssr(GoalsPage, { route: AppRoute.Goals({ search: {} }) })
      assert.include(result.html, 'Lire tous les soirs')
      assert.include(result.html, 'Atteint le 30 novembre')
      assert.include(result.adopted, `/GoalsPage/GoalSlot[${GOAL}]/GoalCard[]`)
    }).pipe(over(layer))
  })
})
