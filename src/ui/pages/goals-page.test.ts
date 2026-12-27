// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, String as Str } from 'effect'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay, ssr } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { GoalsView } from '../../api/views.ts'
import type { Goal } from '../../goals/goal.ts'
import {
  GOAL,
  goalsTrackerOf,
  PHONE,
  PLANS,
  READ,
  READING,
  readOnce,
  SUGAR_FREE,
  TODAY,
  WALK,
  WALKING,
} from '../goals/testing.ts'
import { apiOf } from '../testing.ts'

import { GoalsPage } from './goals-page.ts'

// The /objectifs page on a test host, its writes answered by the core's own functions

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

const card = (title: string) => HtmlLocator.role('heading', { name: title, level: 2 })
const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const text = (part: string) => Locator.text(part, { exact: false })
const alert = HtmlLocator.role('alert')
// What is drawn and in sight: not under a `hidden` element
const shown = (locator: Locator.Locator) =>
  Locator.and(locator, Locator.not(Locator.inside(Locator.attr('hidden'), locator)))
// An action's last days, one of them, and today's tick
const week = (action: string) => HtmlLocator.role('group', { name: `Derniers jours : ${action}` })
const day = (action: string, named: string) => Locator.inside(week(action), button(named))
// The row of an action's last 7 days, the 18th to today, by its name
const lastWeek = Locator.make('the row of the last 7 days', (root) =>
  Arr.filter(Locator.all(root, Locator.className('goal-week-name')), (row) =>
    Str.startsWith('Du 18 au 24 décembre')(Locator.textOf(row))
  )
)
const tick = (action: string) => button(`Fait aujourd’hui : ${action}`)
// The way on chosen for a method
const choice = (name: 'Garder' | 'Adapter' | 'Changer') =>
  Locator.inside(HtmlLocator.role('group', { name: 'Que faire de cette méthode ?' }), button(name))
const story = Locator.className('goal-story')
const newGoal = Locator.className('goal-new')
// An action's « Adapter », and a field of it: found only while it is open
const adapter = (action: string) => HtmlLocator.role('group', { name: `Adapter : ${action}` })
const adapting = (action: string, name: string) =>
  Locator.inside(adapter(action), HtmlLocator.role('textbox', { name }))
// A field folded in a <details> the browser opens by itself (the test host does not)
const folded = (role: 'textbox' | 'spinbutton' | 'combobox' | 'button', name: string) =>
  HtmlLocator.role(role, { name, hidden: true })
// The element right after one `before` finds, under the same parent
const after = (before: Locator.Locator, locator: Locator.Locator) =>
  Locator.make(`${locator.description} right after ${before.description}`, (root) => {
    const anchors = new Set<Locator.Node>(before.all(root))
    const following = new Set(
      Arr.flatMap(Locator.elements(root), (parent) => {
        const children = Arr.filter(parent.children ?? [], (child) => child.tag !== undefined)
        return Arr.filter(children, (_, index) =>
          Option.exists(Arr.get(children, index - 1), (previous) => anchors.has(previous))
        )
      })
    )
    return Arr.filter(locator.all(root), (node) => following.has(node))
  })
// A <details>, by its summary's words
const folder = (summary: string) =>
  Locator.make(`<details> « ${summary} »`, (root) =>
    Arr.filter(
      Locator.elements(root),
      (node) =>
        node.tag === 'details' && Locator.text(summary, { exact: true }).all(node).length > 0
    )
  )
// An answer the server holds back a second
const later = <A, E>(answer: Effect.Effect<A, E>) => Effect.delay(answer, '1 second')

describe('GoalsPage', () => {
  test.effect('tells each goal as a story: what, by when, how it holds and what to do now', () => {
    const { layer } = page([READING, WALKING, SUGAR_FREE])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      assert.strictEqual(play.root.head().title, 'Objectifs')
      yield* play
        .expect(Locator.className('lead'))
        .toHaveText(
          'Lire tous les soirs coince sur « Téléphone hors de la chambre ». Marcher après le déjeuner n’a pas encore commencé.'
        )
      yield* play.expect(card('Lire tous les soirs')).toExist()
      yield* play
        .expect(text('D’ici le 1er mars 2027'))
        .toHaveText('D’ici le 1er mars 2027, dans 2 mois')
      yield* play.expect(text('Parce que')).toHaveText('Parce que je dors mieux sans écran.')
      yield* play
        .expect(Locator.className('goal-obstacle'))
        .toHaveText('Ce qui bloque le téléphone au lit')
      // 6 of 7, 3 of 7 and 4 of 6: 13 of 20. The goal without a method or a measure has no figure.
      yield* play.expect(Locator.className('goal-figures')).toHaveCount(1)
      yield* play
        .expect(Locator.className('goal-held'))
        .toHaveText(/^\d+%Tenue sur 28 jours7 derniers jours, 65 %$/u)
      yield* play
        .expect(Locator.className('goal-measure'))
        .toHaveText(/^Livres finis1sur 4, départ 0/u)
      yield* play
        .expect(Locator.and(Locator.className('wait'), text('qui coince')))
        .toHaveText('C’est « Téléphone hors de la chambre » qui coince.')
      yield* play
        .expect(text('Rends-la plus facile'))
        .toHaveText('Rends-la plus facile, ou change son moment.')
      // Each row of days named, with what it kept of what it asked, today still open: 18-24
      yield* play
        .expect(Locator.inside(week('Lire dix pages'), Locator.className('goal-week-name')))
        .toHaveCount(2)
      yield* play
        .expect(Locator.inside(week('Lire dix pages'), lastWeek))
        .toHaveText('Du 18 au 24 décembre5 sur 7')
      yield* play
        .expect(Locator.inside(week('Téléphone hors de la chambre'), lastWeek))
        .toHaveText('Du 18 au 24 décembre3 sur 7')
      // What the watch says of tonight, on time; its days are no buttons, nor has it a tick
      yield* play
        .expect(Locator.inside(Locator.className('good'), text('23:12')))
        .toHaveText('couché à 23:12')
      yield* play.expect(Locator.inside(week('Couché avant 23:30'), button(/./u))).toBeAbsent()
      yield* play.expect(tick('Couché avant 23:30')).toBeAbsent()
      yield* play
        .expect(day('Lire dix pages', 'dimanche 20 décembre'))
        .toHaveAttribute('aria-pressed', 'false')
      yield* play
        .expect(day('Lire dix pages', 'samedi 19 décembre'))
        .toHaveAttribute('aria-pressed', 'true')
      // Today is ticked from the action's own round tick; its mark says it, with a word
      yield* play.expect(tick('Lire dix pages')).toHaveAttribute('aria-pressed', 'false')
      yield* play
        .expect(tick('Téléphone hors de la chambre'))
        .toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(day('Lire dix pages', 'jeudi 24 décembre')).toBeAbsent()
      yield* play
        .expect(Locator.inside(week('Lire dix pages'), text('jeudi 24 décembre : à faire')))
        .toExist()
      // The verdict picks « Adapter »: the weak action's form is open, the others folded
      yield* play.expect(choice('Adapter')).toHaveAttribute('aria-pressed', 'true')
      yield* play
        .expect(adapting('Téléphone hors de la chambre', 'Quoi'))
        .toHaveValue('Téléphone hors de la chambre')
      yield* play.expect(adapting('Lire dix pages', 'Quoi')).toBeAbsent()
      // The goal without a method asks for one first
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Choisir une méthode', level: 3 }))
        .toExist()
      yield* play.expect(button('Proposer trois méthodes')).toHaveCount(1)
      yield* play.expect(shown(text('Ton objectif, ses chiffres'))).toHaveCount(1)
      // The closed one folded at the end, its day and its method as it ended
      yield* play.expect(text('Terminés (1)')).toExist()
      yield* play.expect(text('Atteint le 30 novembre')).toExist()
      yield* play.expect(text('La tisane : 100 % sur ses 28 derniers jours.')).toExist()
      yield* play.expect(folded('button', 'Rouvrir')).toExist()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('lists the open goals beside the one shown, and a new one', () => {
    const { layer } = page([READING, WALKING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const list = HtmlLocator.role('navigation', { name: 'Tes objectifs' })
      const slot = (title: string) =>
        Locator.make(`the slot of ${title}`, (root) =>
          Arr.filter(
            Locator.all(root, Locator.className('goal-slot')),
            (node) => card(title).all(node).length > 0
          )
        )
      yield* play
        .expect(Locator.inside(list, button(/Lire tous les soirs/u)))
        .toHaveText('Lire tous les soirsUne action coince')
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
      yield* HtmlPlay.make(GoalsPage, {})
      yield* TestClock.adjust('4 minutes')
      assert.strictEqual(reads, 1)
      yield* TestClock.adjust('1 minute')
      assert.strictEqual(reads, 2)
    }).pipe(over(layer))
  })

  test.effect('ticks today with one tap, and puts a forgotten day right', () => {
    const { layer, tracker } = page([READING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      yield* play.click(tick('Lire dix pages'))
      yield* play.expect(tick('Lire dix pages')).toHaveAttribute('aria-pressed', 'true')
      const sunday = day('Lire dix pages', 'dimanche 20 décembre')
      yield* play.click(sunday)
      yield* play.expect(sunday).toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(text('7 sur 7')).toExist()
      yield* play.click(sunday)
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: GOAL, action: READ, day: TODAY, done: true }],
        ['TickAction', { id: GOAL, action: READ, day: '2026-12-20', done: true }],
        ['TickAction', { id: GOAL, action: READ, day: '2026-12-20', done: false }],
      ])
      yield* play.expect(sunday).toHaveAttribute('aria-pressed', 'false')
    }).pipe(over(layer))
  })

  test.effect('asks Claude for three plans to compare and starts one with a tap', () => {
    const { layer, tracker } = page([READING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      yield* play.expect(button('Proposer trois méthodes')).toBeAbsent()
      yield* play.click(choice('Changer'))
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Changer de méthode', level: 3 }))
        .toExist()
      yield* play.click(button('Proposer trois méthodes'))
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Le livre sur l’oreiller', level: 4 }))
        .toExist()
      yield* play.expect(text('en faisant le lit. 7 fois par semaine')).toExist()
      yield* play.expect(text('après la tisane. 7 fois par semaine, couché avant 23:00')).toExist()
      yield* play.click(button('Commencer celle-ci : Le livre sur l’oreiller'))
      assert.deepStrictEqual(tracker.called, [
        ['ProposePlans', { id: GOAL }],
        ['StartMethod', { id: GOAL, plan: PLANS[0] }],
      ])
      yield* play.expect(Locator.className('goal-plans')).toBeAbsent()
      yield* play.expect(week('Poser le livre sur l’oreiller')).toExist()
      // Begun today: too early to judge, kept as it is; the method before among the ones tried
      yield* play.expect(text('Trop tôt pour juger.')).toExist()
      yield* play.expect(choice('Garder')).toHaveAttribute('aria-pressed', 'true')
      yield* play.click(choice('Changer'))
      yield* play.expect(text('Du 1er au 23 décembre, tenue à')).toExist()
    }).pipe(over(layer))
  })

  test.effect('notes the measure, refusing what is not a number', () => {
    const { layer, tracker } = page([READING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const books = HtmlLocator.label('Livres finis à ce jour')
      yield* play.type(books, 'deux')
      yield* play.submit(books)
      yield* play.expect(alert).toHaveText('Écris un nombre : 71,5.')
      assert.deepStrictEqual(tracker.called, [])
      yield* play.type(books, '2,25')
      yield* play.submit(books)
      assert.deepStrictEqual(tracker.called, [['NoteValue', { id: GOAL, day: TODAY, value: 2.25 }]])
      yield* play.expect(alert).toBeAbsent()
      // To two decimals: 0,84 is not « 0,8 », as if a target of 0,8 were reached
      yield* play
        .expect(Locator.className('goal-measure'))
        .toHaveText(/^Livres finis2,25sur 4, départ 0/u)
    }).pipe(over(layer))
  })

  test.effect('shows the goal as it is read again, its fields held while a write is sent', () => {
    const tracker = goalsTrackerOf([READING])
    const layer = apiOf({
      ...tracker.calls,
      TickAction: (ticked) => later(tracker.calls.TickAction(ticked)),
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const books = HtmlLocator.label('Livres finis à ce jour')
      const title = Locator.inside(story, HtmlLocator.label('Je veux…'))
      yield* play.expect(books).toHaveValue('')
      yield* play.click(day('Lire dix pages', 'dimanche 20 décembre'))
      yield* play.expect(books).toBeDisabled()
      yield* play.expect(title).toBeDisabled(false)
      // Meanwhile Claude notes today's value and renames the goal, over MCP
      yield* tracker.calls.NoteValue({ id: GOAL, day: TODAY, value: 3 })
      yield* tracker.calls.EditGoal({
        id: GOAL,
        title: 'Lire chaque soir',
        why: 'je dors mieux sans écran',
        by: '2027-03-01',
      })
      yield* TestClock.adjust('1 second')
      yield* play.expect(books).toBeDisabled(false)
      yield* play.expect(books).toHaveValue('3')
      yield* play.expect(title).toHaveValue('Lire chaque soir')
      yield* play.expect(card('Lire chaque soir')).toExist()
    }).pipe(over(layer))
  })

  test.effect('holds the plans while Claude is asked, and keeps what was typed meanwhile', () => {
    const tracker = goalsTrackerOf([READING])
    const layer = apiOf({
      ...tracker.calls,
      ProposePlans: (asked) => later(tracker.calls.ProposePlans(asked)),
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const books = HtmlLocator.label('Livres finis à ce jour')
      const take = button('Commencer celle-ci : Le livre sur l’oreiller')
      yield* play.click(choice('Changer'))
      yield* play.click(button('Proposer trois méthodes'))
      yield* play.expect(button('Claude cherche…')).toBeDisabled()
      yield* play.type(books, '2')
      yield* TestClock.adjust('1 second')
      yield* play.expect(take).toBeDisabled(false)
      yield* play.expect(books).toHaveValue('2')
      // Asked again: the three plans shown wait for the answer
      yield* play.click(button('Proposer trois méthodes'))
      yield* play.expect(take).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.expect(take).toBeDisabled(false)
      yield* play.expect(books).toHaveValue('2')
      assert.deepStrictEqual(tracker.called, [
        ['ProposePlans', { id: GOAL }],
        ['ProposePlans', { id: GOAL }],
      ])
    }).pipe(over(layer))
  })

  test.effect('says each failure beside its own control', () => {
    const refused = (message: string) => () => Effect.fail(new Refused({ status: 400, message }))
    const tracker = goalsTrackerOf([READING])
    let asked = 0
    const layer = apiOf({
      ...tracker.calls,
      TickAction: refused('Ce jour ne se coche pas.'),
      NoteValue: refused('Cette valeur ne se note pas.'),
      // The first time Claude does not answer
      ProposePlans: (id) =>
        asked++ === 0 ? refused('Claude n’a pas répondu.')() : tracker.calls.ProposePlans(id),
      StartMethod: refused('Cette méthode ne se prend pas.'),
      SetGoalState: refused('Cet objectif ne se termine pas.'),
    }).pipe(Layer.provideMerge(TestHost.layer()))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const books = HtmlLocator.label('Livres finis à ce jour')
      // A day's tick, under the actions
      yield* play.click(tick('Lire dix pages'))
      yield* play
        .expect(after(Locator.className('goal-actions'), alert))
        .toHaveText('Ce jour ne se coche pas.')
      // The value's, under its form; one failure at a time
      yield* play.type(books, '2')
      yield* play.submit(books)
      yield* play
        .expect(after(Locator.className('goal-value'), alert))
        .toHaveText('Cette valeur ne se note pas.')
      yield* play.expect(alert).toHaveCount(1)
      // The ask's under its sentence, the plans' under the plans, both in div.ask
      yield* play.click(choice('Changer'))
      yield* play.click(button('Proposer trois méthodes'))
      yield* play
        .expect(after(Locator.className('ask-sent'), alert))
        .toHaveText('Claude n’a pas répondu.')
      yield* play.click(button('Proposer trois méthodes'))
      yield* play.click(button('Commencer celle-ci : Le livre sur l’oreiller'))
      yield* play
        .expect(
          Locator.inside(Locator.className('ask'), after(Locator.className('goal-plans'), alert))
        )
        .toHaveText('Cette méthode ne se prend pas.')
      // The end's, in « Terminer »
      yield* play.click(folded('button', 'Atteint'))
      yield* play
        .expect(Locator.inside(folder('Terminer'), HtmlLocator.role('alert', { hidden: true })))
        .toHaveText('Cet objectif ne se termine pas.')
    }).pipe(over(layer))
  })

  test.effect('adapts the weak action in place, saying what is missing first', () => {
    const { layer, tracker } = page([READING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const what = adapting('Téléphone hors de la chambre', 'Quoi')
      const times = Locator.inside(
        adapter('Téléphone hors de la chambre'),
        HtmlLocator.role('spinbutton', { name: 'Fois par semaine' })
      )
      yield* play.type(what, ' ')
      yield* play.submit(times)
      yield* play.expect(alert).toHaveText('Écris l’action.')
      yield* play.type(what, 'Téléphone dans l’entrée')
      yield* play.type(times, '4')
      yield* play.submit(times)
      assert.deepStrictEqual(tracker.called, [
        [
          'AdaptAction',
          {
            id: GOAL,
            action: PHONE,
            to: {
              text: 'Téléphone dans l’entrée',
              cue: 'quand je mets le réveil',
              per_week: 4,
              check: null,
              dose: null,
            },
          },
        ],
      ])
      // The same days, counted from today: too early to judge again
      yield* play.expect(week('Téléphone dans l’entrée')).toExist()
      yield* play.expect(text('Trop tôt pour juger.')).toExist()
      yield* play.expect(adapting('Téléphone dans l’entrée', 'Quoi')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('adapts an action of a method that holds, once asked', () => {
    const { layer } = page([READING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      yield* play.click(choice('Garder'))
      yield* play.expect(adapter('Lire dix pages')).toBeAbsent()
      yield* play.click(choice('Adapter'))
      yield* play.expect(adapter('Lire dix pages')).toExist()
      yield* play.expect(text('Ses jours comptent de nouveau')).toExist()
    }).pipe(over(layer))
  })

  test.effect('keeps what was typed in a way on through a look at another', () => {
    const { layer } = page([READING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      yield* play.type(adapting('Téléphone hors de la chambre', 'Quoi'), 'Téléphone dans l’entrée')
      yield* play.click(choice('Changer'))
      yield* play.expect(adapter('Téléphone hors de la chambre')).toBeAbsent()
      yield* play.type(folded('textbox', 'Son nom'), 'Le soir au calme')
      yield* play.click(choice('Adapter'))
      yield* play.expect(shown(folded('textbox', 'Son nom'))).toBeAbsent()
      yield* play
        .expect(adapting('Téléphone hors de la chambre', 'Quoi'))
        .toHaveValue('Téléphone dans l’entrée')
      yield* play.click(choice('Changer'))
      yield* play.expect(folded('textbox', 'Son nom')).toHaveValue('Le soir au calme')
    }).pipe(over(layer))
  })

  test.effect('writes a method by hand, checked by the watch', () => {
    const { layer, tracker } = page([WALKING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const first = (role: 'textbox' | 'spinbutton' | 'combobox', name: string) =>
        Locator.inside(
          HtmlLocator.role('group', { name: 'Action 1', hidden: true }),
          folded(role, name)
        )
      yield* play.type(folded('textbox', 'Son nom'), 'Le tour du parc')
      yield* play.type(first('textbox', 'Quoi'), 'Marcher dix minutes')
      yield* play.type(first('textbox', 'Quand'), 'après le café')
      yield* play.type(first('spinbutton', 'Fois par semaine'), '5')
      yield* play.change(first('combobox', 'Vérifié par'), 'steps')
      yield* play.type(first('textbox', 'Au moins (pas)'), '6000')
      yield* play.submit(first('textbox', 'Quoi'))
      assert.deepStrictEqual(tracker.called, [
        [
          'StartMethod',
          {
            id: WALK,
            plan: {
              name: 'Le tour du parc',
              why: null,
              actions: [
                {
                  text: 'Marcher dix minutes',
                  cue: 'après le café',
                  per_week: 5,
                  check: { metric: 'steps', at_least: 6000 },
                  dose: null,
                },
              ],
            },
          },
        ],
      ])
      yield* play.expect(text('Trop tôt pour juger.')).toExist()
    }).pipe(over(layer))
  })

  test.effect('creates a goal in a conversation, refusing one without its words', () => {
    const { layer, tracker } = page([])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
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
      const play = yield* HtmlPlay.make(GoalsPage, {})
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
      const play = yield* HtmlPlay.make(GoalsPage, {})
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
      const play = yield* HtmlPlay.make(GoalsPage, {})
      yield* play.click(folded('button', 'Abandonner'))
      yield* play.expect(card('Marcher après le déjeuner')).toBeAbsent()
      yield* play.expect(text('Abandonné le 24 décembre')).toExist()
      yield* play.click(folded('button', 'Rouvrir'))
      assert.deepStrictEqual(tracker.called, [
        ['SetGoalState', { id: WALK, to: 'dropped' }],
        ['SetGoalState', { id: WALK, to: 'open' }],
      ])
      yield* play.expect(card('Marcher après le déjeuner')).toExist()
      yield* play.expect(text('Terminés')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('changes a goal’s words and its date', () => {
    const { layer, tracker } = page([WALKING])
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      const field = (label: string) => Locator.inside(story, HtmlLocator.label(label))
      yield* play.expect(field('Je veux…')).toHaveValue('Marcher après le déjeuner')
      yield* play.type(field('Je veux…'), 'Marcher chaque midi')
      yield* play.type(field('D’ici le'), '2027-02-01')
      yield* play.type(field('Ce qui t’en empêche'), 'la pluie')
      yield* play.submit(field('Je veux…'))
      assert.deepStrictEqual(tracker.called, [
        [
          'EditGoal',
          {
            id: WALK,
            title: 'Marcher chaque midi',
            why: null,
            obstacle: 'la pluie',
            by: '2027-02-01',
          },
        ],
      ])
      yield* play.expect(Locator.className('goal-obstacle')).toHaveText('Ce qui bloque la pluie')
      yield* play.expect(card('Marcher chaque midi')).toExist()
      yield* play.expect(text('D’ici le 1er février 2027')).toExist()
    }).pipe(over(layer))
  })

  test.effect(
    'says how to do without the sign-in, why a call was refused, or that none came',
    () => {
      const cut = new RpcClientError.RpcClientError({
        reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
      })
      const { layer } = page(
        [READING],
        { assistant: false },
        {
          TickAction: () =>
            Effect.fail(new Refused({ status: 400, message: 'Ce jour ne se coche pas.' })),
          NoteValue: () => Effect.fail(cut),
        }
      )
      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(GoalsPage, {})
        yield* play.click(choice('Changer'))
        yield* play.expect(button('Proposer trois méthodes')).toBeDisabled()
        yield* play
          .expect(text('Pour proposer ici, Health a besoin de ton abonnement Claude.'))
          .toHaveText(
            'Pour proposer ici, Health a besoin de ton abonnement Claude. En attendant, demande des méthodes à Claude dans son app, il les écrit ici une fois que tu es d’accord.'
          )
        yield* play.click(tick('Lire dix pages'))
        yield* play.expect(alert).toHaveText('Ce jour ne se coche pas.')
        yield* play.expect(tick('Lire dix pages')).toBeDisabled(false)
        // A cut network's own words are English: the page says it in its own
        yield* play.type(HtmlLocator.label('Livres finis à ce jour'), '2')
        yield* play.submit(HtmlLocator.label('Livres finis à ce jour'))
        yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      }).pipe(over(layer))
    }
  )

  test.effect('keeps what was read and what is typed when the read again fails', () => {
    const { layer, tracker } = page(
      [READING],
      {},
      { Goals: readOnce(goalsTrackerOf([READING]).calls.Goals) }
    )
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GoalsPage, {})
      yield* play.click(Locator.inside(newGoal, button('Un nouvel objectif')))
      const wanted = Locator.inside(newGoal, HtmlLocator.label('Je veux…'))
      yield* play.type(wanted, 'Marcher chaque midi')
      yield* play.click(tick('Lire dix pages'))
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
      const play = yield* HtmlPlay.make(GoalsPage, {})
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
      const result = yield* ssr(GoalsPage, {})
      assert.include(result.html, 'Lire tous les soirs')
      assert.include(result.html, 'Atteint le 30 novembre')
      assert.include(result.adopted, `/GoalsPage/GoalCard[${GOAL}]`)
    }).pipe(over(layer))
  })
})
