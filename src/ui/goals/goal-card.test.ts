// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Schema, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { GoalsView } from '../../api/views.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { daysIn } from '../../goals/adherence.ts'
import type { Goal } from '../../goals/goal.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { GoalCard } from './goal-card.ts'
import {
  GOAL,
  goalsTrackerOf,
  PHONE,
  PIANO,
  PLANS,
  PLAY,
  PLAYING,
  READ,
  READING,
  TODAY,
  viewOf,
  WALK,
  WALKING,
} from './testing.ts'

// An open goal's card, over a goal kept by the core's own functions, on Thursday 24 December 2026

// A page of one card, its goal read again after each write
const Page = Html.component({
  name: 'CardPage',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const view = Option.getOrUndefined(AsyncResult.value(h.queries.goals))
    const goal = view?.goals[0]
    return h.div.children(
      view !== undefined &&
        goal !== undefined &&
        GoalCard(h, {
          props: { goal, today: view.today, metrics: view.metrics, assistant: view.assistant },
        })
    )
  },
})

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

const cardOf = (
  goal: Goal,
  options: { readonly view?: Partial<GoalsView>; readonly calls?: Calls } = {}
) => {
  const tracker = goalsTrackerOf([goal], options.view)
  return {
    tracker,
    layer: Layer.mergeAll(
      apiOf({ ...tracker.calls, ...options.calls }).pipe(Layer.provideMerge(TestHost.layer())),
      deviceOf({ store: {} }).layer
    ),
  }
}

const NOON = Date.parse(`${TODAY}T11:00:00.000Z`)

const whole = (day: string, amount = 45) => ({ action: PLAY, day, amount })

// Yesterday played too: the method holds
const HOLDING: Goal = { ...PLAYING, ticks: [...PLAYING.ticks, whole('2026-12-23')] }

// Five times a week without a miss over the last fourteen days, each time this long
const always = (amount: number): Goal => ({
  ...PLAYING,
  ticks: [
    ...Arr.filter(PLAYING.ticks, ({ day }) => day < '2026-12-10'),
    ...Arr.map(
      [
        '2026-12-10',
        '2026-12-11',
        '2026-12-14',
        '2026-12-15',
        '2026-12-16',
        '2026-12-17',
        '2026-12-18',
        '2026-12-21',
        '2026-12-22',
        '2026-12-23',
      ],
      (day) => whole(day, amount)
    ),
  ],
})

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const heading = (name: string, level: number) => HtmlLocator.role('heading', { name, level })
const text = (part: string) => Locator.text(part, { exact: false })
const alert = HtmlLocator.role('alert')
const notice = Locator.className('dose-hint')
const advice = Locator.className('dose-suggestion')
const report = Locator.className('dose-report')
// One line of the card, by its words, and a control in it: the browser opens it, not the test host
const fold = (summary: string) =>
  Locator.make(`the fold « ${summary} »`, (root) =>
    Arr.filter(
      Locator.all(root, Locator.className('dose-fold')),
      (node) => Locator.text(summary, { exact: true }).all(node).length > 0
    )
  )
const folded = (role: 'alert' | 'button' | 'textbox', name?: string) =>
  HtmlLocator.role(role, name === undefined ? { hidden: true } : { name, hidden: true })
// A form in place of the card's parts, by its title, and one of its fields
const form = Locator.and(Locator.className('dose-whole'), Locator.not(Locator.attr('hidden')))
const field = (name: string) => Locator.inside(form, HtmlLocator.label(name))
const settings = folded('button', 'Ouvrir les réglages')
// What to do with the method, found only while its line is open
const ways = HtmlLocator.role('group', { name: 'Que faire de cette méthode ?' })
const choice = (name: 'Garder' | 'Adapter' | 'Changer') => Locator.inside(ways, button(name))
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
// An answer the server holds back a second
const later = <A, E>(answer: Effect.Effect<A, E>) => Effect.delay(answer, '1 second')
const refused = (message: string) => () => Effect.fail(new Refused({ status: 400, message }))

describe('the days of an action with a dose', () => {
  test.effect('says what holds and how much was done, today first', () => {
    const { layer } = cardOf(HOLDING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play
        .expect(Locator.className('kicker'))
        .toHaveText('D’ici le 30 juin 2027, dans 6 mois')
      yield* play.expect(heading('Apprendre le piano', 2)).toExist()
      yield* play
        .expect(Locator.className('sub'))
        .toHaveText('Parce que je veux jouer pour les autres.')
      yield* play.expect(heading('Jouer, 45 min', 3)).toExist()
      yield* play
        .expect(text('5 fois par semaine'))
        .toHaveText('5 fois par semaine · Après le café')
      const week = HtmlLocator.role('region', { name: 'Les sept derniers jours, Jouer' })
      const figure = (label: string) =>
        Locator.make(`the figure « ${label} »`, (root) =>
          Arr.filter(
            Locator.all(root, Locator.inside(week, Locator.className('dose-metric'))),
            (node) => Str.startsWith(label)(Locator.textOf(node))
          )
        )
      yield* play.expect(figure('Régularité')).toHaveText('Régularité · 7 j 3 sur 5')
      yield* play.expect(figure('Volume')).toHaveText('Volume 1 h 40 sur 3 h 45')
      // Today noted, both go along
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(figure('Régularité')).toHaveText('Régularité · 7 j 4 sur 5')
      yield* play.expect(figure('Volume')).toHaveText('Volume 2 h 25 sur 3 h 45')
    }).pipe(over(layer))
  })

  test.effect('fills the volume’s bar at most, whatever more was done', () => {
    const { layer } = cardOf(always(120))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play
        .expect(Locator.inside(Locator.className('dose-measures'), Locator.className('bar')))
        .toExist()
      yield* play
        .expect(
          Locator.inside(
            Locator.inside(Locator.className('dose-measures'), Locator.className('bar')),
            Locator.attr('style')
          )
        )
        .toHaveAttribute('style', '--share:100%')
    }).pipe(over(layer))
  })

  test.effect('starts over the entry of an action whose unit changes, its timer with it', () => {
    const { layer, tracker } = cardOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Autre durée ou minuteur'))
      yield* play.click(button('Démarrer le minuteur'))
      yield* play.click(button('Modifier l’action'))
      yield* play.type(field('Unité'), 'pages')
      yield* play.type(field('Cible'), '20')
      yield* play.click(button('Enregistrer'))
      yield* TestClock.adjust('12 minutes')
      // Twelve minutes are not twelve pages
      yield* play.expect(button('Terminer')).toBeAbsent()
      yield* play.expect(button('Fait (20 pages)')).toExist()
      assert.deepStrictEqual(
        Arr.map(tracker.called, ([tag]) => tag),
        ['AdaptAction']
      )
    }).pipe(over(layer))
  })

  test.effect('still asks for the time once today is noted from its days', () => {
    const { layer, tracker } = cardOf(HOLDING)
    const today = Locator.inside(
      HtmlLocator.role('group', { name: 'Saisie du 24 décembre' }),
      button('Fait (45 min)')
    )
    const other = HtmlLocator.role('textbox', { name: 'Autre durée (min)' })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Autre durée ou minuteur'))
      yield* play.click(button('Démarrer le minuteur'))
      yield* play.click(button('jeudi 24 décembre, à faire'))
      yield* play.click(today)
      yield* TestClock.adjust('30 seconds')
      yield* play.click(button('Terminer'))
      yield* play
        .expect(Locator.className('dose-complete'))
        .toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(other).toBeFocused()
      yield* play.type(other, '50')
      yield* play.click(button('Valider'))
      yield* play
        .expect(Locator.className('dose-complete'))
        .toHaveText('Fait · 50 minCible atteinte')
      yield* play.expect(other).toBeAbsent()
      assert.lengthOf(tracker.called, 2)
    }).pipe(over(layer))
  })

  test.effect('shows what the timer measured when today was noted and it is refused', () => {
    const tracker = goalsTrackerOf([HOLDING])
    const { layer } = cardOf(HOLDING, {
      calls: {
        ...tracker.calls,
        // The row of days is written, the timer is refused
        TickAction: (payload) =>
          payload.amount === 20 ? refused('Refusé.')() : tracker.calls.TickAction(payload),
      },
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Autre durée ou minuteur'))
      yield* play.click(button('Démarrer le minuteur'))
      yield* play.click(button('jeudi 24 décembre, à faire'))
      yield* play.click(
        Locator.inside(
          HtmlLocator.role('group', { name: 'Saisie du 24 décembre' }),
          button('Fait (45 min)')
        )
      )
      yield* TestClock.adjust('20 minutes')
      yield* play.click(button('Terminer'))
      yield* play.expect(alert).toHaveText('Refusé.')
      const other = HtmlLocator.role('textbox', { name: 'Autre durée (min)' })
      yield* play.expect(other).toHaveValue('20')
      yield* play.expect(other).toBeFocused()
      yield* play
        .expect(Locator.className('dose-complete'))
        .toHaveText('Fait · 45 minCible atteinte')
    }).pipe(over(layer))
  })

  test.effect('proposes to ask more when the whole dose always fits, taken with a tap', () => {
    const { layer, tracker } = cardOf(always(45))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play
        .expect(Locator.inside(advice, Locator.className('dose-text')))
        .toHaveText('Sur les 14 derniers jours, tu as atteint 45 min 10 fois sur 10.')
      yield* play.click(button('Monter à 50 min'))
      assert.deepStrictEqual(tracker.called, [
        [
          'AdaptAction',
          {
            id: PIANO,
            action: PLAY,
            to: {
              text: 'Jouer',
              cue: 'après le café',
              per_week: 5,
              check: null,
              dose: { unit: 'min', target: 50, short: 10, step: 5 },
            },
          },
        ],
      ])
      yield* play.expect(notice).toHaveText('Nouvelle cible à partir d’aujourd’hui, 50 min.')
      yield* play.expect(notice).toBeFocused()
      yield* play.expect(advice).toBeAbsent()
      yield* play.expect(button('Fait (50 min)')).toExist()
      // What was done under the old target stays done
      yield* play.expect(button('mercredi 23 décembre, tenu')).toExist()
    }).pipe(over(layer))
  })

  test.effect('proposes to ask less, but not once today is noted', () => {
    // Half an hour each time: enough of the amount asked for the target alone to be too far
    const { layer } = cardOf(always(30))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play
        .expect(Locator.inside(advice, Locator.className('dose-text')))
        .toHaveText('Sur les 14 derniers jours, tu n’as pas atteint 45 min.')
      yield* play.expect(button('Descendre à 40 min')).toExist()
      yield* play.click(button('Court (10 min)'))
      yield* play.expect(advice).toBeAbsent()
      yield* play.click(button('Annuler'))
      yield* play.expect(button('Descendre à 40 min')).toExist()
    }).pipe(over(layer))
  })

  test.effect('proposes a step under its own action only', () => {
    const played = always(45)
    const SING = instantOf(Date.parse('2026-11-16T07:00:00.002Z'))
    const { layer } = cardOf({
      ...played,
      ticks: Arr.flatMap(played.ticks, (tick) => [tick, { ...tick, action: SING }]),
      method: played.method && {
        ...played.method,
        actions: Arr.flatMap(played.method.actions, (action) => [
          action,
          { ...action, id: SING, text: 'Chanter' },
        ]),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.expect(heading('Chanter, 45 min', 3)).toExist()
      yield* play.expect(advice).toHaveCount(1)
    }).pipe(over(layer))
  })

  test.effect('leaves the focus in a form opened before a step is answered', () => {
    const played = always(45)
    const tracker = goalsTrackerOf([played])
    const { layer } = cardOf(played, {
      calls: {
        ...tracker.calls,
        AdaptAction: (payload) => later(tracker.calls.AdaptAction(payload)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Monter à 50 min'))
      yield* play.click(settings)
      const title = heading('Modifier l’objectif', 3)
      yield* play.expect(title).toBeFocused()
      yield* TestClock.adjust('1 second')
      yield* play.expect(notice).toHaveText('Nouvelle cible à partir d’aujourd’hui, 50 min.')
      yield* play.expect(title).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('says there that a step was refused, and sends it once', () => {
    let sent = 0
    const { layer } = cardOf(always(45), {
      calls: {
        AdaptAction: () => {
          sent += 1
          return later(refused('Cette action a changé.')())
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const up = button('Monter à 50 min')
      yield* play.click(up)
      yield* play.expect(up).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(up)
      yield* TestClock.adjust('1 second')
      assert.strictEqual(sent, 1)
      yield* play.expect(Locator.inside(advice, alert)).toHaveText('Cette action a changé.')
      yield* play.expect(up).toHaveAttribute('aria-disabled', false)
      yield* play.expect(notice).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('folds the finished weeks, the last one put right there', () => {
    const { layer, tracker } = cardOf(HOLDING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const weeks = fold('4 semaines de suite')
      yield* play
        .expect(Locator.inside(weeks, Locator.className('dose-metric')))
        .toHaveText('Du lun. 14 au dim. 20 déc. 4 sur 5')
      yield* play
        .expect(Locator.inside(weeks, text('Un joker')))
        .toHaveText('Un joker a protégé ta série la semaine dernière. Le total reste à 4 sur 5.')
      yield* play
        .expect(Locator.inside(weeks, Locator.className('dose-legend')))
        .toHaveText('TenuSauvéPas tenuPas prévuPas de données')
      yield* play.click(Locator.inside(weeks, folded('button', 'vendredi 18 décembre, pas prévu')))
      yield* play.click(Locator.inside(weeks, folded('button', 'Fait (45 min)')))
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-18', done: true, amount: 45 }],
      ])
      const held = fold('5 semaines de suite')
      yield* play
        .expect(Locator.inside(held, text('Tu as tenu')))
        .toHaveText('Tu as tenu les cinq séances prévues.')
    }).pipe(over(layer))
  })

  test.effect('gives no total to a finished week too little known, the row left as it was', () => {
    const resting = new Set(daysIn({ from: '2026-12-14', to: '2026-12-20' }))
    const ill: Goal = {
      ...HOLDING,
      ticks: Arr.filter(HOLDING.ticks, ({ day }) => !resting.has(day)),
    }
    const { layer } = cardOf(ill, { view: { goals: [viewOf(ill, { resting })] } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const weeks = fold('4 semaines de suite')
      yield* play
        .expect(Locator.inside(weeks, Locator.className('dose-metric')))
        .toHaveText('Du lun. 14 au dim. 20 déc. Non comptéeSemaine non comptée')
      yield* play
        .expect(Locator.inside(weeks, text('Ta série reste')))
        .toHaveText('Moins de la moitié des jours sont renseignés. Ta série reste à 4 semaines.')
    }).pipe(over(layer))
  })

  test.effect('says what the row of weeks waits for, before a first one is over', () => {
    const begun: Goal = {
      ...PLAYING,
      method: PLAYING.method && {
        ...PLAYING.method,
        from: '2026-12-22',
        actions: Arr.map(PLAYING.method.actions, (action) => ({ ...action, from: '2026-12-22' })),
      },
      ticks: [],
    }
    const { layer } = cardOf(begun)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play
        .expect(text('première semaine'))
        .toHaveText('Ta série commencera après une première semaine complète.')
      // No row of a week gone by, nor a line to open on it
      yield* play.expect(Locator.className('dose-week')).toHaveCount(1)
      yield* play.expect(Locator.className('dose-legend')).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('an action without a dose', () => {
  test.effect('ticks today with its box, and an older day in its line', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const box = HtmlLocator.role('checkbox', { name: 'Fait aujourd’hui : Lire dix pages' })
      yield* play.expect(box).toHaveAttribute('aria-checked', 'false')
      const line = fold('Régularité · 5 sur 7')
      yield* play
        .expect(Locator.inside(line, Locator.className('dose-text')))
        .toHaveText('Touche un jour pour le cocher ou retirer la coche.')
      yield* play.click(Locator.inside(line, folded('button', 'dimanche 20 décembre, pas tenu')))
      // That Sunday ended the week before, held now
      yield* play.expect(fold('Régularité · 6 sur 7 · 1 sem. tenue')).toExist()
      yield* play.click(box)
      yield* play.expect(box).toHaveAttribute('aria-checked', 'true')
      yield* play.expect(fold('Régularité · 7 sur 7 · 1 sem. tenue')).toExist()
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: GOAL, action: READ, day: '2026-12-20', done: true }],
        ['TickAction', { id: GOAL, action: READ, day: TODAY, done: true }],
      ])
    }).pipe(over(layer))
  })

  test.effect('says what the watch read, with no box to tick', () => {
    const { layer } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.expect(heading('Couché avant 23:30', 3)).toExist()
      yield* play.expect(HtmlLocator.role('checkbox')).toHaveCount(2)
      yield* play.expect(Locator.className('dose-auto')).toHaveText('Lu sur ta montre')
      yield* play.expect(Locator.className('good')).toHaveText('Couché à 23:12')
      const line = fold('Régularité · 4 sur 6')
      yield* play
        .expect(Locator.inside(line, Locator.className('dose-text')))
        .toHaveText('Mesure de la montre. Les jours se mettent à jour à la synchronisation.')
      yield* play.expect(Locator.inside(line, folded('button'))).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says of the food diary’s measures that they come from the meals noted', () => {
    const { layer } = cardOf({
      ...WALKING,
      method: {
        name: 'Trois vrais repas',
        why: null,
        from: '2026-12-01',
        actions: [
          {
            id: READ,
            from: '2026-12-01',
            text: 'Manger trois fois',
            cue: 'aux heures des repas',
            per_week: 7,
            check: { metric: 'meals_logged', at_least: 3 },
          },
        ],
        former: [],
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.expect(Locator.className('dose-auto')).toHaveText('Lu dans tes repas notés')
      yield* play
        .expect(Locator.inside(Locator.className('dose-other'), Locator.className('dose-text')))
        .toHaveText('Les jours suivent les repas que tu notes.')
    }).pipe(over(layer))
  })
})

describe('the measure', () => {
  test.effect('says how far it is and notes today’s value, refusing what is no number', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const books = folded('textbox', 'Livres finis à ce jour')
      const noted = (summary: string) =>
        Locator.inside(fold(summary), HtmlLocator.role('img', { name: /%/u, hidden: true }))
      yield* play
        .expect(noted('Livres finis · 1 sur 4'))
        .toHaveAttribute('aria-label', '25 % du chemin')
      // From nothing: no start to say
      yield* play.expect(text('Départ')).toBeAbsent()
      yield* play.expect(books).toHaveValue('1')
      yield* play.type(books, 'deux')
      yield* play.submit(books)
      yield* play.expect(folded('alert')).toHaveText('Écris un nombre : 71,5.')
      assert.deepStrictEqual(tracker.called, [])
      yield* play.type(books, '2,25')
      yield* play.submit(books)
      assert.deepStrictEqual(tracker.called, [['NoteValue', { id: GOAL, day: TODAY, value: 2.25 }]])
      // To two decimals: 0,84 is not « 0,8 », as if a target of 0,8 were reached
      yield* play
        .expect(noted('Livres finis · 2,25 sur 4'))
        .toHaveAttribute('aria-label', '56 % du chemin')
      yield* play.expect(text('Mesure mise à jour.')).toExist()
      yield* play.expect(folded('alert')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('sends the value once, its field held until the answer', () => {
    const tracker = goalsTrackerOf([READING])
    const { layer } = cardOf(READING, {
      calls: {
        ...tracker.calls,
        NoteValue: (payload) => later(tracker.calls.NoteValue(payload)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const books = folded('textbox', 'Livres finis à ce jour')
      yield* play.type(books, '2')
      yield* play.submit(books)
      yield* play.expect(books).toHaveAttribute('readonly', '')
      yield* play.submit(books)
      yield* TestClock.adjust('1 second')
      yield* play.expect(books).toHaveAttribute('readonly', false)
      assert.deepStrictEqual(tracker.called, [['NoteValue', { id: GOAL, day: TODAY, value: 2 }]])
    }).pipe(over(layer))
  })

  test.effect('says that the server did not answer, the value still there', () => {
    const cut = new RpcClientError.RpcClientError({
      reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
    })
    const { layer } = cardOf(READING, { calls: { NoteValue: () => Effect.fail(cut) } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const books = folded('textbox', 'Livres finis à ce jour')
      yield* play.type(books, '2')
      yield* play.submit(books)
      // A cut network's own words are English: the page says it in its own
      yield* play.expect(folded('alert')).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(books).toHaveValue('2')
      yield* play.expect(books).toHaveAttribute('readonly', false)
    }).pipe(over(layer))
  })

  test.effect('says where it started from when that is not nothing', () => {
    const { layer } = cardOf({
      ...WALKING,
      measure: { label: 'Poids', unit: 'kg', start: 74.5, target: 71.5, values: [] },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const line = fold('Poids · 74,5 sur 71,5 kg')
      yield* play.expect(Locator.inside(line, text('Départ'))).toHaveText('Départ 74,5 kg')
      yield* play.expect(folded('textbox', 'Poids à ce jour, en kg')).toHaveValue('')
    }).pipe(over(layer))
  })
})

describe('the method and what to do with it', () => {
  test.effect('opens it when something is to decide, and leaves it folded while it holds', () => {
    return Effect.gen(function* () {
      const sticks = yield* HtmlPlay.make(Page, {}).pipe(over(cardOf(READING).layer))
      yield* sticks.expect(choice('Adapter')).toHaveAttribute('aria-pressed', 'true')
      yield* sticks
        .expect(Locator.inside(report, Locator.className('goal-held')))
        .toHaveText(/%Tenue sur 28 jours« Le soir sans écran », depuis le 1er décembre$/u)
      yield* sticks
        .expect(Locator.className('goal-obstacle'))
        .toHaveText('Ce qui bloque le téléphone au lit')
      yield* sticks
        .expect(Locator.className('wait'))
        .toHaveText(
          'C’est « Téléphone hors de la chambre » qui coince. Rends-la plus facile, ou change son moment.'
        )

      const holds = yield* HtmlPlay.make(Page, {}).pipe(over(cardOf(HOLDING).layer))
      yield* holds.expect(fold('Ma méthode · 95 % sur 28 jours')).toExist()
      yield* holds.expect(ways).toBeAbsent()
      yield* holds.expect(Locator.className('good')).toHaveText('Ça tient. Continue.')
    })
  })

  test.effect('keeps it as the user left it through what is written', () => {
    const { layer } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      // The browser says it opened too, when it is drawn open: that is no choice
      yield* play.fire(report, 'toggle', { open: true })
      yield* play.expect(ways).toExist()
      yield* play.fire(report, 'toggle', { open: false })
      yield* play.expect(ways).toBeAbsent()
      yield* play.click(HtmlLocator.role('checkbox', { name: /Lire dix pages/u }))
      yield* play.expect(ways).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('folds it again once nothing is to decide, if the user never touched it', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.fire(report, 'toggle', { open: true })
      const [first] = PLANS
      assert.isDefined(first)
      yield* tracker.calls.StartMethod({ id: GOAL, plan: first })
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(heading('Poser le livre sur l’oreiller', 3)).toExist()
      yield* play.expect(ways).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('asks Claude for three plans to compare, held meanwhile, and starts one', () => {
    const tracker = goalsTrackerOf([READING])
    const { layer } = cardOf(READING, {
      calls: {
        ...tracker.calls,
        ProposePlans: (asked) => later(tracker.calls.ProposePlans(asked)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const ask = button('Proposer trois méthodes')
      const take = button('Commencer celle-ci : Le livre sur l’oreiller')
      yield* play.expect(ask).toBeAbsent()
      yield* play.click(choice('Changer'))
      yield* play.expect(text('Tu peux choisir une nouvelle méthode.')).toExist()
      yield* play.click(ask)
      yield* play.expect(button('Claude cherche…')).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.expect(heading('Le livre sur l’oreiller', 4)).toExist()
      yield* play.expect(text('en faisant le lit. 7 fois par semaine')).toExist()
      yield* play.expect(text('après la tisane. 7 fois par semaine, couché avant 23:00')).toExist()
      // A dose is saved with its action: it is read before
      yield* play
        .expect(Locator.inside(Locator.className('goal-plans'), text('Lire, 20 min')))
        .toExist()
      yield* play
        .expect(text('pendant le café. 5 fois par semaine, version courte 5 min, pas de 5 min'))
        .toExist()
      // Asked again: the three shown wait for the answer
      yield* play.click(ask)
      yield* play.expect(take).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.click(take)
      assert.deepStrictEqual(tracker.called, [
        ['ProposePlans', { id: GOAL }],
        ['ProposePlans', { id: GOAL }],
        ['StartMethod', { id: GOAL, plan: PLANS[0] }],
      ])
      yield* play.expect(notice).toHaveText('Nouvelle méthode à partir d’aujourd’hui.')
      yield* play.expect(notice).toBeFocused()
      yield* play.expect(Locator.className('goal-plans')).toBeAbsent()
      yield* play.expect(heading('Poser le livre sur l’oreiller', 3)).toExist()
      // Begun today: too early to judge, kept as it is; the one before among those tried
      yield* play.expect(ways).toBeAbsent()
      yield* play.expect(Locator.className('wait')).toHaveText(/^Trop tôt pour juger\./u)
      yield* play.click(Locator.inside(report, folded('button', 'Changer')))
      yield* play.expect(text('Du 1er au 23 décembre, tenue à')).toExist()
    }).pipe(over(layer))
  })

  test.effect('keeps the plans while the goal’s words change, not once a method is written', () => {
    const { layer } = cardOf(WALKING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const plans = Locator.className('goal-plans')
      yield* play.click(button('Proposer trois méthodes'))
      yield* play.expect(plans).toExist()
      yield* play.click(settings)
      yield* play.type(field('Objectif'), 'Marcher chaque midi')
      yield* play.submit(field('Objectif'))
      yield* play.expect(notice).toHaveText('Objectif modifié.')
      yield* play.expect(plans).toExist()
      yield* play.click(button('Écrire ma méthode'))
      const first = (locator: Locator.Locator) =>
        Locator.inside(HtmlLocator.role('group', { name: 'Action 1' }), locator)
      yield* play.type(field('Son nom'), 'Le tour du parc')
      yield* play.type(first(HtmlLocator.label('Action')), 'Marcher dix minutes')
      yield* play.type(first(HtmlLocator.label('Quand')), 'après le café')
      yield* play.type(first(HtmlLocator.label('Fois par semaine')), '5')
      yield* play.click(button('Suivre cette méthode'))
      yield* play.expect(notice).toHaveText('Nouvelle méthode à partir d’aujourd’hui.')
      yield* play.expect(plans).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('leaves the focus in a form opened before the method is started', () => {
    const { calls } = goalsTrackerOf([WALKING])
    const { layer } = cardOf(WALKING, {
      calls: { ...calls, StartMethod: (payload) => later(calls.StartMethod(payload)) },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Proposer trois méthodes'))
      yield* play.click(button('Commencer celle-ci : Le livre sur l’oreiller'))
      yield* play.click(settings)
      const title = heading('Modifier l’objectif', 3)
      yield* play.expect(title).toBeFocused()
      yield* TestClock.adjust('1 second')
      yield* play.expect(notice).toHaveText('Nouvelle méthode à partir d’aujourd’hui.')
      yield* play.expect(title).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('says how to do without the sign-in', () => {
    const { layer } = cardOf(WALKING, { view: { assistant: false } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.expect(heading('Choisir une méthode', 3)).toExist()
      yield* play.expect(report).toBeAbsent()
      yield* play.expect(button('Proposer trois méthodes')).toBeDisabled()
      yield* play
        .expect(Locator.className('ask-sent'))
        .toHaveText(
          'Pour proposer ici, Health a besoin de ton abonnement Claude. En attendant, demande des méthodes à Claude dans son app, il les écrit ici une fois que tu es d’accord.'
        )
    }).pipe(over(layer))
  })

  test.effect('says each failure beside its own control, one at a time', () => {
    let asked = 0
    const { layer } = cardOf(READING, {
      calls: {
        // The first time Claude does not answer
        ProposePlans: () =>
          asked++ === 0 ? refused('Claude n’a pas répondu.')() : Effect.succeed(PLANS),
        StartMethod: refused('Cette méthode ne se prend pas.'),
        SetGoalState: refused('Cet objectif ne se termine pas.'),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(choice('Changer'))
      yield* play.click(button('Proposer trois méthodes'))
      yield* play
        .expect(after(Locator.className('ask-sent'), alert))
        .toHaveText('Claude n’a pas répondu.')
      yield* play.click(button('Proposer trois méthodes'))
      yield* play.click(button('Commencer celle-ci : Le livre sur l’oreiller'))
      yield* play
        .expect(after(Locator.className('goal-plans'), alert))
        .toHaveText('Cette méthode ne se prend pas.')
      yield* play.click(folded('button', 'Atteint'))
      yield* play
        .expect(Locator.inside(fold('Terminer'), folded('alert')))
        .toHaveText('Cet objectif ne se termine pas.')
      yield* play.expect(folded('alert')).toHaveCount(1)
    }).pipe(over(layer))
  })
})

describe('a form in place of the card', () => {
  test.effect('opens on its title, and gives the focus back to what opened it', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const change = button('Modifier : Téléphone hors de la chambre')
      yield* play.click(change)
      yield* play.expect(heading('Modifier l’action', 3)).toBeFocused()
      yield* play.expect(field('Action')).toHaveValue('Téléphone hors de la chambre')
      yield* play.expect(HtmlLocator.role('checkbox')).toBeAbsent()
      yield* play.type(field('Action'), 'Autre chose')
      yield* play.click(button('Annuler'))
      yield* play.expect(form).toHaveCount(1)
      yield* play.expect(change).toBeFocused()
      yield* play.click(settings)
      yield* play.expect(heading('Modifier l’objectif', 3)).toBeFocused()
      yield* play.click(button('Annuler'))
      yield* play.click(choice('Changer'))
      yield* play.click(button('Écrire ma méthode'))
      yield* play.expect(heading('Écrire ma méthode', 3)).toBeFocused()
      yield* play.click(button('Annuler'))
      yield* play.expect(button('Écrire ma méthode')).toBeFocused()
      assert.deepStrictEqual(tracker.called, [])
    }).pipe(over(layer))
  })

  test.effect('changes one action, saying what is missing first', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Modifier : Téléphone hors de la chambre'))
      yield* play.type(field('Action'), ' ')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(alert).toHaveText('Écris l’action.')
      yield* play.type(field('Action'), 'Téléphone dans l’entrée')
      yield* play.type(field('Fois par semaine'), '4')
      yield* play.click(button('Enregistrer'))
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
      yield* play.expect(notice).toHaveText('Action modifiée.')
      yield* play.expect(notice).toBeFocused()
      yield* play.expect(heading('Téléphone dans l’entrée', 3)).toExist()
      // Counted from today: too early to judge again
      yield* play.expect(Locator.className('wait')).toHaveText(/^Trop tôt pour juger\./u)
    }).pipe(over(layer))
  })

  test.effect('changes the only action of a method from one button', () => {
    const { layer } = cardOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Modifier l’action'))
      yield* play.expect(field('Cible')).toHaveValue('45')
    }).pipe(over(layer))
  })

  test.effect('adds a dose to an action or takes it away, the focus on the way back', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Modifier : Lire dix pages'))
      yield* play.click(button('Ajouter une durée'))
      yield* play.expect(button('Retirer la durée')).toBeFocused()
      yield* play.expect(field('Unité')).toHaveValue('min')
      yield* play.expect(field('Cible')).toHaveValue('45')
      yield* play.click(button('Retirer la durée'))
      yield* play.expect(button('Ajouter une durée')).toBeFocused()
      yield* play.expect(field('Cible')).toBeAbsent()
      yield* play.click(button('Ajouter une durée'))
      yield* play.type(field('Unité'), 'pages')
      yield* play.type(field('Cible'), '10')
      yield* play.type(field('Version courte'), '2')
      yield* play.type(field('Pas'), '2')
      yield* play.click(button('Enregistrer'))
      assert.deepStrictEqual(
        Arr.map(tracker.called, ([tag, payload]) => [tag, payload]),
        [
          [
            'AdaptAction',
            {
              id: GOAL,
              action: READ,
              to: {
                text: 'Lire dix pages',
                cue: 'après m’être brossé les dents',
                per_week: 7,
                check: null,
                dose: { unit: 'pages', target: 10, short: 2, step: 2 },
              },
            },
          ],
        ]
      )
      yield* play.expect(button('Fait (10 pages)')).toExist()
    }).pipe(over(layer))
  })

  test.effect('starts a check from a usual number, and gives the action its own back', () => {
    // Earlier than the usual 23:30
    const { layer } = cardOf({
      ...READING,
      method: READING.method && {
        ...READING.method,
        actions: Arr.map(READING.method.actions, (action) =>
          action.check === null
            ? action
            : { ...action, check: { metric: 'bedtime' as const, before: '22:15' } }
        ),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Modifier : Couché avant 23:30'))
      const check = Locator.inside(form, HtmlLocator.role('combobox', { name: 'Vérifié par' }))
      yield* play.type(field('Avant'), '22:45')
      yield* play.change(check, 'steps')
      yield* play.expect(field('Au moins (pas)')).toHaveValue('8000')
      yield* play.expect(button('Ajouter une durée')).toBeAbsent()
      yield* play.change(check, '')
      yield* play.expect(button('Ajouter une durée')).toExist()
      yield* play.change(check, 'bedtime')
      yield* play.expect(field('Avant')).toHaveValue('22:15')
    }).pipe(over(layer))
  })

  test.effect('offers the measures of the parts turned on, and the action’s own', () => {
    const { layer } = cardOf(READING, { view: { metrics: ['steps', 'active_min'] } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      const choices = Locator.inside(form, HtmlLocator.role('option'))
      yield* play.click(button('Modifier : Couché avant 23:30'))
      yield* play.expect(choices).toHaveCount(4)
      yield* play.click(button('Annuler'))
      yield* play.click(button('Modifier : Lire dix pages'))
      yield* play.expect(choices).toHaveCount(3)
    }).pipe(over(layer))
  })

  test.effect('changes the goal’s words, and sends a setting only once it is touched', () => {
    const { layer, tracker } = cardOf(WALKING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(settings)
      yield* play.expect(field('Objectif')).toHaveValue('Marcher après le déjeuner')
      yield* play.type(field('Objectif'), 'Marcher chaque midi')
      yield* play.type(field('Ce qui t’en empêche'), 'la pluie')
      yield* play.type(field('Échéance'), '2027-02-01')
      yield* play.submit(field('Objectif'))
      const words = {
        id: WALK,
        title: 'Marcher chaque midi',
        why: null,
        obstacle: 'la pluie',
        by: '2027-02-01',
      }
      assert.deepStrictEqual(tracker.called, [['EditGoal', words]])
      yield* play.expect(notice).toHaveText('Objectif modifié.')
      yield* play.expect(heading('Marcher chaque midi', 2)).toExist()
      yield* play.expect(text('D’ici le 1er février 2027')).toExist()

      yield* play.click(settings)
      const radio = (group: string, name: string) =>
        Locator.inside(
          HtmlLocator.role('group', { name: group, hidden: true }),
          HtmlLocator.role('radio', { name, hidden: true })
        )
      const days = Locator.inside(form, folded('textbox', 'Résultat attendu au bout de (jours)'))
      yield* play.expect(radio('Demande le corps', 'Non')).toBeChecked()
      yield* play.expect(days).toHaveValue('28')
      yield* play.click(radio('Demande le corps', 'Oui'))
      yield* play.click(radio('Demande le corps', 'Non'))
      yield* play.expect(radio('Demande le corps', 'Non')).toBeChecked()
      yield* play.click(radio('Demande le corps', 'Oui'))
      yield* play.click(radio('Priorité', 'En avant'))
      yield* play.expect(radio('Priorité', 'En avant')).toBeChecked()
      yield* play.click(radio('Priorité', 'En entretien'))
      yield* play.type(days, '400')
      yield* play.submit(days)
      yield* play.expect(alert).toHaveText('Résultat attendu : de 7 à 365 jours.')
      yield* play.type(days, '60')
      yield* play.submit(days)
      assert.deepStrictEqual(tracker.called.at(-1), [
        'EditGoal',
        { ...words, needs_body: true, priority: 'maintain', result_after_days: 60 },
      ])
      assert.lengthOf(tracker.called, 2)
    }).pipe(over(layer))
  })

  test.effect('keeps what is typed when the goal is read again', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(settings)
      yield* play.type(field('Ce qui t’en empêche'), 'les séries')
      // Meanwhile Claude renames the goal, from its app
      yield* tracker.calls.EditGoal({
        id: GOAL,
        title: 'Lire chaque soir',
        why: 'je dors mieux sans écran',
        by: '2027-03-01',
      })
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(heading('Lire chaque soir', 2)).toExist()
      yield* play.expect(field('Objectif')).toHaveValue('Lire chaque soir')
      yield* play.expect(field('Ce qui t’en empêche')).toHaveValue('les séries')
    }).pipe(over(layer))
  })

  test.effect('writes a method by hand, checked by the watch', () => {
    const { layer, tracker } = cardOf(WALKING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Écrire ma méthode'))
      const first = (locator: Locator.Locator) =>
        Locator.inside(HtmlLocator.role('group', { name: 'Action 1' }), locator)
      yield* play.type(field('Son nom'), 'Le tour du parc')
      yield* play.type(first(HtmlLocator.label('Action')), 'Marcher dix minutes')
      yield* play.type(first(HtmlLocator.label('Quand')), 'après le café')
      yield* play.type(first(HtmlLocator.label('Fois par semaine')), '5')
      yield* play.change(first(HtmlLocator.role('combobox', { name: 'Vérifié par' })), 'steps')
      yield* play.type(first(HtmlLocator.label('Au moins (pas)')), '6000')
      yield* play.click(button('Suivre cette méthode'))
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
      yield* play.expect(notice).toHaveText('Nouvelle méthode à partir d’aujourd’hui.')
      yield* play.expect(Locator.className('wait')).toHaveText(/^Trop tôt pour juger\./u)
    }).pipe(over(layer))
  })

  test.effect('holds the form while it is sent, and keeps it when it is refused', () => {
    const { layer } = cardOf(READING, {
      calls: { AdaptAction: () => later(refused('Cette action a changé.')()) },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Modifier : Lire dix pages'))
      yield* play.type(field('Action'), 'Lire vingt pages')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(field('Action')).toBeDisabled()
      yield* play.expect(button('Annuler')).toBeDisabled()
      yield* TestClock.adjust('1 second')
      yield* play.expect(alert).toHaveText('Cette action a changé.')
      yield* play.expect(field('Action')).toHaveValue('Lire vingt pages')
      yield* play.expect(field('Action')).toBeDisabled(false)
    }).pipe(over(layer))
  })

  test.effect('shows the card again when the action of its form is gone', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Modifier : Lire dix pages'))
      const [, morning] = PLANS
      assert.isDefined(morning)
      // Meanwhile another method is started from Claude's app
      yield* tracker.calls.StartMethod({ id: GOAL, plan: morning })
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(heading('Modifier l’action', 3)).toBeAbsent()
      yield* play.expect(heading('Lire, 20 min', 3)).toExist()
    }).pipe(over(layer))
  })

  test.effect('leaves the timer going under it', () => {
    const { layer } = cardOf(HOLDING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Autre durée ou minuteur'))
      yield* play.click(button('Démarrer le minuteur'))
      yield* play.click(settings)
      yield* play.expect(HtmlLocator.role('timer')).toBeAbsent()
      yield* TestClock.adjust('90 seconds')
      yield* play.click(button('Annuler'))
      yield* play.expect(HtmlLocator.role('timer')).toHaveText('1:30')
    }).pipe(over(layer))
  })
})
