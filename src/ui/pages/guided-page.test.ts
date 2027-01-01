// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Schema } from 'effect'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay, ssr, TestMediaQueries } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { addDays } from '../../days.ts'
import type { Feature } from '../../features.ts'
import type { Action, Goal } from '../../goals/goal.ts'
import { numbersOf } from '../../goals/numbers.ts'
import { DOSE, knownOn } from '../../goals/testing.ts'
import { bodyHistory } from '../../journal/history.ts'
import { GuidedPlayer } from '../goals/guided-player.ts'
import { sessionKey } from '../goals/guided.ts'
import { goalsTrackerOf, heldOn, overOn, PIANO, PLAY, PLAYING, TODAY } from '../goals/testing.ts'
import { GetBodyHistory } from '../queries/get-body-history.ts'
import { AppRoute, goalHref } from '../routes.ts'
import { Device } from '../strength/device.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { GoalsPage } from './goals-page.ts'
import { GuidedPage } from './guided-page.ts'

// A guided session at its address: « Jouer », 45 minutes and 10 on a bad day, on Thursday 24 December
// 2026, then a breathing. Two pages over the same layer are two windows of one browser.

const NOON = Date.parse(`${TODAY}T11:00:00.000Z`)
// After the twenty minutes of overOn(TODAY)
const EVENING = Date.parse(`${TODAY}T20:00:00.000Z`)
const route = AppRoute.Guided({ search: { goal: PIANO, action: PLAY } })
const free = AppRoute.Guided({ search: {} })
const KEY = sessionKey(PLAY)

const playingWith = (over: Partial<Action>): Goal => ({
  ...PLAYING,
  method: PLAYING.method && {
    ...PLAYING.method,
    actions: Arr.map(PLAYING.method.actions, (action) => ({ ...action, ...over })),
  },
})
// Three minutes of it, or one: over in eight, with its pause
const BRIEF = playingWith({ dose: { ...DOSE, target: 3, short: 1 } })

type Calls = NonNullable<Parameters<typeof apiOf>[0]>
type Writes = Required<Pick<Calls, 'Goals' | 'LogNote' | 'TickAction'>>

const CUT = new Refused({ status: 500, message: 'Coupé.' })

// Cut so many times, then answered
const cutFirst = (times: number) => {
  let tries = 0
  return <A, E>(answer: Effect.Effect<A, E>): Effect.Effect<A, E | Refused> => {
    tries += 1
    return tries > times ? answer : Effect.fail(CUT)
  }
}

// A second to write the minutes
const SLOW = {
  calls: ({ TickAction }: Writes): Calls => ({
    TickAction: (tick) => Effect.delay(TickAction(tick), '1 second'),
  }),
}

const hostOf = (
  goal: Goal = PLAYING,
  options: {
    readonly calls?: (writes: Writes) => Calls
    readonly features?: ReadonlyArray<Feature>
    readonly today?: string
    // What this browser has of « Jouer » already
    readonly kept?: string
    // A window that keeps nothing
    readonly isPrivate?: boolean
  } = {}
) => {
  const tracker = goalsTrackerOf([goal], { today: options.today ?? TODAY })
  const { device, layer } = deviceOf({
    store: options.kept === undefined ? {} : { [KEY]: options.kept },
  })
  const private_ = Layer.effect(
    Device,
    Effect.map(Device, (kept) => ({ ...kept, write: () => Effect.void }))
  ).pipe(Layer.provide(layer))
  const journal = { notes: Arr.empty<unknown>(), reads: 0 }
  const writes: Writes = {
    Goals: tracker.calls.Goals,
    TickAction: tracker.calls.TickAction,
    LogNote: (note) =>
      Effect.sync(() => {
        journal.notes = [...journal.notes, note]
        return { time: PIANO, day: note.day ?? TODAY, text: note.text }
      }),
  }
  return {
    tracker,
    device,
    journal,
    layer: Layer.mergeAll(
      apiOf({
        ...tracker.calls,
        ...writes,
        Settings: () =>
          Effect.succeed({ theme: 'refuge', features: options.features ?? ['goals', 'journal'] }),
        BodyHistory: () =>
          Effect.sync(() => {
            journal.reads += 1
            return bodyHistory({ from: TODAY, to: TODAY }, [], null)
          }),
        ...options.calls?.(writes),
      }),
      options.isPrivate === true ? private_ : layer,
      Router.memory({ routes: AppRoute, url: '/objectifs/seance' })
    ).pipe(Layer.provideMerge(Layer.merge(TestHost.layer(), TestMediaQueries.layer))),
  }
}

// A tab of the app: a page at a time over one reading of the goals and of the journal, and the rest
// beside it
const Tab = Html.component({
  name: 'Tab',
  props: Schema.Struct({ at: Schema.Literals(['session', 'goals']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { journal: { query: GetBodyHistory, args: () => ({ days: 30 }) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.children(
      h.props.at === 'session'
        ? GuidedPage(h, { key: 'session', props: { route } })
        : GoalsPage(h, { key: 'goals', props: { route: AppRoute.Goals({ search: {} }) } }),
      h.button.attr('type', 'button').children('Ailleurs')
    ),
})

const button = (name: string) => HtmlLocator.role('button', { name })
const link = (name: string) => HtmlLocator.role('link', { name })
const toggle = (name: RegExp) => HtmlLocator.role('switch', { name })
const field = (name: string) => HtmlLocator.role('textbox', { name })
const heading = (name: string) => HtmlLocator.role('heading', { name })
const timer = HtmlLocator.role('timer')
const said = HtmlLocator.role('status')
const alert = HtmlLocator.role('alert')
const minutes = field('Minutes à noter')
const sentence = field('Une phrase (facultatif)')
const note = button('Noter la séance')
const leave = link('Quitter sans noter')
const found = Locator.text('Séance retrouvée')
const elsewhere = button('Ailleurs')
// Its cards, as they read: what it does, what it is made of, what is asked at the end
const clock = Locator.className('guided-clock')
const side = Locator.className('guided-side')
const end = Locator.className('guided-end')
const bar = Locator.inside(clock, Locator.className('bar'))

const ELSEWHERE = 'Cette séance a déjà été notée ou quittée dans une autre fenêtre.'
const tickOf = (amount: number, day = TODAY) =>
  ['TickAction', { id: PIANO, action: PLAY, day, done: true, amount }] as const

describe('a guided session', () => {
  test.effect('runs to its end through its pause, and notes its minutes once', () => {
    const { layer, tracker, device, journal } = hostOf({
      ...PLAYING,
      next_step: 'Travailler la page deux, main gauche.',
    })
    const todo = 'Travailler la page deux, main gauche.'
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Tab, { at: 'session' })
      yield* play.expect(heading('Jouer')).toExist()
      yield* play.expect(Locator.text('Apprendre le piano')).toExist()
      yield* play.expect(clock).toHaveText(`Concentration${todo}45:00Durée prévueCommencerRetour`)
      yield* play
        .expect(side)
        .toHaveText(
          'Avant de commencer10 min45 minPause à mi-parcours5 min en plus du temps de travailSignal sonoreÀ la fin de chaque étape'
        )
      yield* play.expect(link('Retour')).toHaveAttribute('href', goalHref(PIANO))
      yield* play.expect(said).toHaveText('')
      // Nothing was found: nothing says so
      yield* play.expect(found).toBeAbsent()
      // Its pause, put off and on again
      for (const on of [false, true]) {
        yield* play.click(toggle(/^Pause à mi-parcours/u))
        yield* play.expect(toggle(/^Pause à mi-parcours/u)).toBeChecked(on)
      }
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('10 minutes')
      yield* play.expect(clock).toHaveText(`Concentration${todo}35:00Temps restantPauseArrêter`)
      yield* play
        .expect(side)
        .toHaveText('Pendant la séanceSignal sonoreÀ la fin de chaque étapeTravail effectué 10:00')
      assert.isTrue(device.awake)
      yield* play.expect(said).toHaveText(`Concentration. ${todo}`)
      yield* play.focus(button('Arrêter'))
      yield* TestClock.adjust('13 minutes')
      yield* play
        .expect(clock)
        .toHaveText(
          'Pause du milieuCinq minutes pour souffler.04:30Puis reprendre pour 22:30.PausePasser la pauseArrêter'
        )
      // Its time says as much
      yield* play.expect(bar).toHaveAttribute('aria-hidden', 'true')
      yield* play
        .expect(Locator.inside(bar, Locator.tag('i')))
        .toHaveAttribute('style', '--share:10%')
      yield* play.expect(said).toHaveText('Pause du milieu. Cinq minutes pour souffler.')
      assert.isTrue(device.awake)
      // The focus is where it was, a button come before it
      yield* play.expect(button('Arrêter')).toBeFocused()
      yield* play.click(button('Passer la pause'))
      yield* play.expect(button('Pause')).toBeFocused()
      yield* play.expect(timer).toHaveText('22:30')
      yield* TestClock.adjust('1350 seconds')
      yield* play
        .expect(end)
        .toHaveText(
          'JouerSéance terminéeTemps de pratique 45:00La pause du milieu est exclue.Minutes à noterUne phrase (facultatif)Noter la séanceQuitter sans noter'
        )
      yield* play.expect(said).toHaveText('Séance terminée')
      yield* play.expect(leave).toHaveAttribute('href', goalHref(PIANO))
      assert.isFalse(device.awake)
      yield* play.expect(minutes).toHaveValue('45')
      // A phone’s figures, and no more than the journal takes
      yield* play.expect(minutes).toHaveAttribute('inputmode', 'decimal')
      yield* play.expect(minutes).toHaveAttribute('autocomplete', 'off')
      yield* play.expect(sentence).toHaveAttribute('maxlength', '500')
      yield* play.expect(sentence).toHaveAttribute('placeholder', 'Ce que je retiens…')
      yield* play.type(sentence, ' La main gauche suit. ')
      const { reads } = journal
      yield* play.click(note)
      yield* play.expect(end).toHaveText('Séance notée45 min · JouerLa main gauche suit.Retour')
      yield* play.expect(link('Retour')).toHaveAttribute('href', goalHref(PIANO))
      yield* play.expect(said).toHaveText('Séance notée')
      assert.deepStrictEqual(tracker.called, [tickOf(45)])
      assert.deepStrictEqual(journal.notes, [{ day: TODAY, text: 'La main gauche suit.' }])
      assert.isAbove(journal.reads, reads)
      assert.isFalse(device.store.has(KEY))
      // Silent until told otherwise
      assert.deepStrictEqual(device.beeps, [])
    }).pipe(over(layer))
  })

  test.effect('is found held after a reload, and goes on from there', () => {
    const { layer, device } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      yield* Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(GuidedPage, { route })
          yield* play.click(button('Commencer'))
          yield* TestClock.adjust('5 minutes')
        })
      )
      yield* TestClock.adjust('5 minutes')
      const again = yield* HtmlPlay.make(GuidedPage, { route })
      yield* again
        .expect(Locator.className('dose-action'))
        .toHaveText('Séance retrouvéeLe minuteur est en pause. Reprends quand tu veux.')
      yield* again.expect(clock).toHaveText('Concentration35:00Minuteur en pause.ReprendreArrêter')
      // A page loaded gives the focus to nothing
      yield* again.expect(button('Reprendre')).toBeFocused(false)
      yield* TestClock.adjust('5 minutes')
      yield* again.expect(timer).toHaveText('35:00')
      yield* again.expect(said).toHaveText('')
      assert.isFalse(device.awake)
      yield* again.click(button('Reprendre'))
      yield* again.expect(found).toBeAbsent()
      yield* TestClock.adjust('1 minute')
      yield* again.expect(timer).toHaveText('34:00')
    }).pipe(over(layer))
  })

  test.effect('keeps what is chosen while it runs, and still says that it was found', () => {
    const { layer } = hostOf()
    const sound = toggle(/^Signal sonore/u)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('5 minutes')
      yield* play.click(sound)
      // A choice under way leaves the focus on its switch, and is nothing found
      yield* play.expect(sound).toBeFocused()
      yield* play.expect(found).toBeAbsent()
      const again = yield* HtmlPlay.make(GuidedPage, { route })
      yield* again.expect(sound).toBeChecked()
      yield* again.click(sound)
      yield* again.expect(sound).toBeChecked(false)
      yield* again.expect(found).toExist()
      yield* again.expect(timer).toHaveText('40:00')
    }).pipe(over(layer))
  })

  // What the browser kept brings it back, not what the page showed
  test.effect('starts over with « Back »', () =>
    Effect.sync(() => {
      assert.isFalse(GuidedPlayer.definition.restore)
    })
  )

  test.effect('is another session at another address', () => {
    const { layer } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('5 minutes')
      play.root.setProps({ route: free })
      yield* play.expect(timer).toHaveText('02:08')
      yield* play.expect(button('Commencer')).toExist()
      play.root.setProps({ route })
      yield* play.expect(found).toExist()
      yield* play.expect(timer).toHaveText('40:00')
    }).pipe(over(layer))
  })

  test.effect('gives the focus to what takes the place of a control that goes', () => {
    const { layer } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      const presses = [
        ['Commencer', 'Pause'],
        ['Pause', 'Reprendre'],
        ['Reprendre', 'Pause'],
        ['Arrêter', 'Reprendre'],
      ] as const
      for (const [pressed, next] of presses) {
        yield* play.click(button(pressed))
        yield* play.expect(button(next)).toBeFocused()
      }
      yield* play
        .expect(end)
        .toHaveText(
          'JouerArrêter ici ?Temps de pratique 00:00La pause du milieu est exclue.ReprendreArrêter ici'
        )
      yield* play.click(button('Arrêter ici'))
      yield* play.expect(heading('Séance écourtée')).toBeFocused()
      yield* play.click(note)
      yield* play.expect(minutes).toBeFocused()
      // The most a day has
      yield* play.type(minutes, '1440')
      yield* play.click(note)
      yield* play.expect(heading('1\u202F440 min · Jouer')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('leaves the focus where it went meanwhile, at its end and once noted', () => {
    const { layer } = hostOf(BRIEF, SLOW)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Tab, { at: 'session' })
      yield* play.click(button('Commencer'))
      yield* play.focus(elsewhere)
      yield* TestClock.adjust('8 minutes')
      yield* play.expect(heading('Séance terminée')).toExist()
      yield* play.expect(elsewhere).toBeFocused()
      yield* play.click(note)
      yield* play.focus(elsewhere)
      yield* TestClock.adjust('1 second')
      yield* play.expect(heading('3 min · Jouer')).toExist()
      yield* play.expect(elsewhere).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect(
    'leaves the focus elsewhere when its note is refused, and has it again once it is back',
    () => {
      const first = cutFirst(2)
      const { layer } = hostOf(PLAYING, {
        kept: overOn(TODAY),
        calls: ({ TickAction }) => ({
          TickAction: (tick) => Effect.delay(first(TickAction(tick)), '1 second'),
        }),
      })
      return Effect.gen(function* () {
        yield* TestClock.setTime(EVENING)
        const play = yield* HtmlPlay.make(Tab, { at: 'session' })
        yield* play.click(note)
        yield* play.focus(elsewhere)
        yield* TestClock.adjust('1 second')
        yield* play.expect(alert).toHaveText('Coupé.')
        yield* play.expect(elsewhere).toBeFocused()
        // A click gives it back to the page
        yield* play.click(note)
        yield* TestClock.adjust('1 second')
        yield* play.expect(minutes).toBeFocused()
      }).pipe(over(layer))
    }
  )

  test.effect('leaves the focus elsewhere when another window holds its clock', () => {
    const { layer } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Tab, { at: 'session' })
      yield* play.click(button('Commencer'))
      yield* play.focus(elsewhere)
      yield* HtmlPlay.make(GuidedPage, { route })
      yield* TestClock.adjust('1 second')
      yield* play.expect(Locator.text('Minuteur en pause.')).toExist()
      yield* play.expect(elsewhere).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('has nothing over its clock when its goal has no next step', () => {
    const { layer } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.expect(clock).toHaveText('Concentration45:00Durée prévueCommencerRetour')
      yield* play.expect(HtmlLocator.role('heading')).toHaveCount(2)
      yield* play.click(button('Commencer'))
      yield* play.expect(said).toHaveText('Concentration')
    }).pipe(over(layer))
  })

  // 8,2 minutes are 492 seconds, which the machine multiplies into 491.99999999999994; 8,21 are
  // 492,6, of which the clock shows the whole ones
  test.effect.each([
    { target: 8.2, words: '8,2 min' },
    { target: 8.21, words: '8,21 min' },
  ])('says its length and its pause in whole seconds: $words', ({ target, words }) => {
    const { layer } = hostOf(playingWith({ dose: { ...DOSE, target, short: 1 } }))
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play
        .expect(
          Locator.inside(
            HtmlLocator.role('group', { name: 'Durée' }),
            Locator.attr('aria-pressed', 'true')
          )
        )
        .toHaveText(words)
      yield* play.expect(timer).toHaveText('08:12')
      // Chosen again
      yield* play.click(button('1 min'))
      yield* play.click(button(words))
      yield* play.expect(timer).toHaveText('08:12')
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('247 seconds')
      yield* play.expect(Locator.text('Puis reprendre pour 04:06.')).toExist()
    }).pipe(over(layer))
  })

  test.effect('has its sound allowed by whatever tap takes it up', () => {
    const { layer, device } = hostOf(BRIEF)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      yield* Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(GuidedPage, { route })
          yield* play.expect(toggle(/^Signal sonore/u)).toBeChecked(false)
          yield* play.click(toggle(/^Signal sonore/u))
          assert.strictEqual(device.unlocked, 1)
          yield* play.click(button('Commencer'))
          yield* TestClock.adjust('2 minutes')
        })
      )
      assert.deepStrictEqual(device.beeps, [990])
      // Another page: a browser plays nothing of it before a tap
      device.unlocked = 0
      const again = yield* HtmlPlay.make(GuidedPage, { route })
      yield* again.click(button('Passer la pause'))
      assert.strictEqual(device.unlocked, 1)
      yield* TestClock.adjust('90 seconds')
      yield* again.expect(heading('Séance terminée')).toExist()
      assert.deepStrictEqual(device.beeps, [990, 990])
    }).pipe(over(layer))
  })

  test.effect(
    'held overnight on a page left open, is over in the morning, for the day before',
    () => {
      // Begun at ten to midnight in Paris, held eight minutes later
      const { layer, device } = hostOf(PLAYING, {
        today: addDays(TODAY, 1),
        kept: heldOn(TODAY),
      })
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-12-25T03:59:00.000Z'))
        const play = yield* HtmlPlay.make(GuidedPage, { route })
        yield* play.expect(Locator.text('Minuteur en pause.')).toExist()
        // Five in the morning, and nobody there
        yield* TestClock.adjust('1 minute')
        yield* play.expect(heading('Séance écourtée')).toBeFocused()
        assert.deepStrictEqual(device.beeps, [])
        yield* play.expect(field('Minutes à noter, jeudi 24 décembre')).toHaveValue('8')
      }).pipe(over(layer))
    }
  )

  test.effect('waits under its title, and says that it does not load on a failure alone', () => {
    const shown = (Goals: NonNullable<Calls['Goals']>) =>
      HtmlPlay.make(GuidedPage, { route }).pipe(
        over(hostOf(PLAYING, { calls: () => ({ Goals }) }).layer)
      )
    const waiting = Locator.text('Chargement…')
    return Effect.gen(function* () {
      const late = yield* shown(() => Effect.never)
      assert.strictEqual(late.root.head().title, 'Séance guidée')
      yield* late.expect(heading('Séance guidée')).toExist()
      yield* late.expect(waiting).toExist()
      yield* late.expect(alert).toBeAbsent()
      const cut = yield* shown(() => Effect.fail(CUT))
      yield* cut.expect(heading('Séance guidée')).toExist()
      yield* cut.expect(alert).toHaveText('La séance ne se charge pas.')
      yield* cut.expect(waiting).toBeAbsent()
    })
  })

  const gone = Locator.className('empty')
  const GONE =
    'Séance introuvableCette action n’est plus disponible pour une séance guidée.Retour aux objectifs'

  test.effect('says so once its goal is closed, its session still kept', () => {
    const { layer, tracker, device } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(button('Commencer'))
      // Its goal closed meanwhile, until the goals are read again
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'reached' })
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(gone).toHaveText(GONE)
      yield* play.expect(link('Retour aux objectifs')).toHaveAttribute('href', '/objectifs')
      assert.isTrue(device.store.has(KEY))
    }).pipe(over(layer))
  })

  test.effect('takes no cut reading for an action gone, whatever was read before it', () => {
    let cut = false
    const { layer, tracker } = hostOf(PLAYING, {
      calls: ({ Goals }) => ({ Goals: () => (cut ? Effect.fail(CUT) : Goals()) }),
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Tab, { at: 'session' })
      // There when the goals were last read
      cut = true
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(alert).toHaveText('Pas à jour, la dernière lecture a échoué.')
      yield* play.expect(button('Commencer')).toExist()
      // Its goal closed when they were, two minutes before this page came: it may be open again since
      cut = false
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'reached' })
      play.root.setProps({ at: 'goals' })
      yield* play.expect(alert).toBeAbsent()
      cut = true
      yield* TestClock.adjust('2 minutes')
      play.root.setProps({ at: 'session' })
      yield* play.expect(gone).toBeAbsent()
      yield* play.expect(heading('Séance guidée')).toExist()
      yield* play.expect(alert).toHaveText('La séance ne se charge pas.')
      cut = false
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(gone).toHaveText(GONE)
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('waits for a reading on its way before it calls an action gone', () => {
    let late = false
    const { layer, tracker } = hostOf(PLAYING, {
      calls: ({ Goals }) => ({
        Goals: () => (late ? Effect.delay(Goals(), '3 seconds') : Goals()),
      }),
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'reached' })
      const play = yield* HtmlPlay.make(Tab, { at: 'goals' })
      yield* play.expect(heading('Objectifs')).toExist()
      // Opened again from elsewhere since this page read the goals, on a slow network
      late = true
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'open' })
      yield* TestClock.adjust('2 minutes')
      play.root.setProps({ at: 'session' })
      yield* play.expect(heading('Séance guidée')).toExist()
      yield* play.expect(Locator.text('Chargement…')).toExist()
      yield* play.expect(gone).toBeAbsent()
      yield* TestClock.adjust('3 seconds')
      yield* play.expect(button('Commencer')).toExist()
    }).pipe(over(layer))
  })

  test.effect(
    'is there at once from the last reading, though the next one is late, then cut',
    () => {
      let network: 'good' | 'slow' | 'cut' = 'good'
      const { layer } = hostOf(PLAYING, {
        calls: ({ Goals }) => ({
          Goals: () =>
            network === 'cut'
              ? Effect.fail(CUT)
              : Effect.delay(Goals(), network === 'slow' ? '3 seconds' : 0),
        }),
      })
      return Effect.gen(function* () {
        yield* TestClock.setTime(NOON)
        const play = yield* HtmlPlay.make(Tab, { at: 'goals' })
        yield* play.expect(heading('Objectifs')).toExist()
        for (const way of ['slow', 'cut'] as const) {
          network = way
          // Read more than a minute before the page comes
          yield* TestClock.adjust('2 minutes')
          play.root.setProps({ at: 'session' })
          yield* play.expect(button('Commencer')).toExist()
          play.root.setProps({ at: 'goals' })
        }
      }).pipe(over(layer))
    }
  )

  test.effect('keeps its card, and the focus on its link, while the goals are read again', () => {
    const { layer, tracker } = hostOf(PLAYING, {
      calls: ({ Goals }) => ({ Goals: () => Effect.delay(Goals(), '1 second') }),
    })
    const back = link('Retour aux objectifs')
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'reached' })
      const play = yield* HtmlPlay.make(Tab, { at: 'goals' })
      // Read half a minute before: up to date, no other reading on its way
      yield* TestClock.adjust('30 seconds')
      play.root.setProps({ at: 'session' })
      yield* play.focus(back)
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(back).toBeFocused()
      // Its goal opened again from elsewhere: the next reading says so
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'open' })
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(button('Commencer')).toExist()
    }).pipe(over(layer))
  })

  test.effect('keeps it under a reading that is cut, and while the next one is on its way', () => {
    let network: 'good' | 'cut' | 'slow' = 'good'
    const { layer, tracker } = hostOf(PLAYING, {
      calls: ({ Goals }) => ({
        Goals: () =>
          network === 'cut'
            ? Effect.fail(CUT)
            : Effect.delay(Goals(), network === 'slow' ? '3 seconds' : 0),
      }),
    })
    const back = link('Retour aux objectifs')
    const stale = 'Pas à jour, la dernière lecture a échoué.'
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'reached' })
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.focus(back)
      // Its goal opened again from elsewhere, which this page cannot read yet
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'open' })
      network = 'cut'
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(alert).toHaveText(stale)
      yield* play.expect(gone).toHaveText(GONE)
      yield* play.expect(back).toBeFocused()
      network = 'slow'
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(alert).toHaveText(stale)
      yield* play.expect(back).toBeFocused()
      yield* TestClock.adjust('3 seconds')
      yield* play.expect(button('Commencer')).toExist()
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('is said by the server already', () => {
    const { layer, tracker } = hostOf()
    return Effect.gen(function* () {
      yield* tracker.calls.SetGoalState({ id: PIANO, to: 'reached' })
      const { html, adopted } = yield* ssr(GuidedPage, { route })
      assert.include(html, 'Séance introuvable')
      assert.include(adopted, '/GuidedPage')
    }).pipe(over(layer))
  })

  test.effect.each([
    { of: 'an action gone', goal: PLAYING, search: { goal: PIANO, action: PIANO } },
    { of: 'an action counted in pages', goal: playingWith({ dose: { ...DOSE, unit: 'pages' } }) },
    { of: 'an action without a length', goal: playingWith({ dose: null }) },
    { of: 'a goal alone', goal: PLAYING, search: { goal: PIANO } },
    { of: 'an action alone', goal: PLAYING, search: { action: PLAY } },
  ])('is not there for $of', ({ goal, search = { goal: PIANO, action: PLAY } }) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(GuidedPage, { route: AppRoute.Guided({ search }) })
      yield* play.expect(gone).toHaveText(GONE)
    }).pipe(over(hostOf(goal).layer))
  )
})

describe('what to do in a guided session', () => {
  // As the goal's own screen says it, once it shows one: else its next step
  for (const [name, shown, prompt, todo] of [
    ['the block that starts it says it', true, 'Le début, lentement.', 'Le début, lentement.'],
    ['a block that says nothing leaves it to the next step', true, null, 'La page deux.'],
    ['so does a screen put away', false, 'Le début, lentement.', 'La page deux.'],
  ] as const) {
    test.effect(name, () => {
      const id = instantOf(Date.parse('2026-12-01T09:00:00.000Z'))
      const block = { id, kind: 'session', title: 'Au piano', action: PLAY, prompt } as const
      const numbers = numbersOf({ goal: PLAYING, known: knownOn(TODAY) }, null)
      const screen = { goal: PIANO, shown, blocks: [block], done: [], answers: [], numbers }
      const { layer } = hostOf(
        { ...PLAYING, next_step: 'La page deux.' },
        {
          calls: ({ Goals }) => ({
            Goals: () =>
              Effect.map(Goals(), (view) => ({
                ...view,
                screens: { kind: 'read' as const, screens: [screen] },
              })),
          }),
        }
      )
      return Effect.gen(function* () {
        yield* TestClock.setTime(NOON)
        const play = yield* HtmlPlay.make(Tab, { at: 'session' })
        yield* play.expect(clock).toHaveText(new RegExp(`^Concentration${todo}45:00`, 'u'))
      }).pipe(over(layer))
    })
  }
})

describe('the minutes of a guided session', () => {
  const kept = overOn(TODAY)

  test.effect('asks for no sentence while the journal is off', () => {
    const { layer, tracker, journal } = hostOf(PLAYING, { kept, features: ['goals'] })
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.expect(minutes).toHaveValue('20')
      yield* play.expect(sentence).toBeAbsent()
      yield* play.click(note)
      yield* play.expect(end).toHaveText('Séance notée20 min · JouerRetour')
      yield* play.expect(Locator.inside(end, Locator.className('dose-text'))).toBeAbsent()
      assert.deepStrictEqual(tracker.called, [tickOf(20)])
      assert.deepStrictEqual(journal.notes, [])
    }).pipe(over(layer))
  })

  test.effect('notes what was typed in its sentence, the journal turned off since', () => {
    const { layer, tracker, journal } = hostOf(PLAYING, { kept })
    const exercise = {
      kind: 'focus',
      name: 'Jouer',
      goal: PIANO,
      action: PLAY,
      what: null,
      dose: DOSE,
      since: '2026-11-16',
      days: [],
    } as const
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(GuidedPlayer, { exercise, today: TODAY, journal: true })
      yield* play.type(sentence, 'Lent.')
      // Turned off in another window, the settings read again
      play.root.setProps({ exercise, today: TODAY, journal: false })
      yield* play.expect(sentence).toBeAbsent()
      yield* play.click(note)
      yield* play.expect(end).toHaveText('Séance notée20 min · JouerLent.Retour')
      assert.deepStrictEqual(tracker.called, [tickOf(20)])
      assert.deepStrictEqual(journal.notes, [{ day: TODAY, text: 'Lent.' }])
    }).pipe(over(layer))
  })

  // A journal that refuses its first sentence
  const refusing = () => {
    const first = cutFirst(1)
    return hostOf(PLAYING, {
      kept,
      calls: ({ LogNote }) => ({ LogNote: (noted) => first(LogNote(noted)) }),
    })
  }

  test.effect('is kept until its sentence is written too, the minutes sent again the same', () => {
    const { layer, tracker, device, journal } = refusing()
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.type(sentence, 'Lent.')
      yield* play.click(note)
      yield* play.expect(alert).toHaveText('Coupé.')
      assert.isTrue(device.store.has(KEY))
      yield* play.click(note)
      yield* play.expect(heading('20 min · Jouer')).toExist()
      assert.isFalse(device.store.has(KEY))
      assert.deepStrictEqual(tracker.called, [tickOf(20), tickOf(20)])
      assert.deepStrictEqual(journal.notes, [{ day: TODAY, text: 'Lent.' }])
    }).pipe(over(layer))
  })

  test.effect('never proposes less than its day holds since', () => {
    const { layer, tracker } = refusing()
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.type(minutes, '25')
      yield* play.type(sentence, 'Lent.')
      yield* play.click(note)
      yield* play.expect(alert).toHaveText('Coupé.')
      yield* play.expect(minutes).toHaveValue('25')
      // A quarter of an hour more, noted from the phone
      yield* tracker.calls.TickAction(tickOf(40)[1])
      const again = yield* HtmlPlay.make(GuidedPage, { route })
      yield* again.expect(minutes).toHaveValue('40')
      // Over what was typed too, once the goals are read again
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(minutes).toHaveValue('40')
    }).pipe(over(layer))
  })

  test.effect(
    'writes the day’s total, the same when an answer is lost, on a page loaded again too',
    () => {
      const first = cutFirst(2)
      const { layer, tracker, journal } = hostOf(
        { ...PLAYING, ticks: [...PLAYING.ticks, { action: PLAY, day: TODAY, amount: 10 }] },
        {
          calls: ({ TickAction }) => ({
            TickAction: (tick) =>
              Effect.flatMap(TickAction(tick), (saved) => first(Effect.succeed(saved))),
          }),
        }
      )
      const before = Locator.text('déjà notées', { exact: false })
      return Effect.gen(function* () {
        yield* TestClock.setTime(NOON)
        yield* Effect.scoped(
          Effect.gen(function* () {
            const play = yield* HtmlPlay.make(GuidedPage, { route })
            const durations = Locator.inside(
              HtmlLocator.role('group', { name: 'Durée' }),
              Locator.attr('aria-pressed', 'true')
            )
            yield* play.expect(durations).toHaveText('45 min')
            yield* play.click(button('10 min'))
            yield* play.expect(durations).toHaveText('10 min')
            yield* play.click(toggle(/^Pause à mi-parcours/u))
            yield* play.click(button('Commencer'))
            yield* TestClock.adjust('10 minutes')
            yield* play
              .expect(end)
              .toHaveText(
                'JouerSéance terminéeTemps de pratique 10:00Minutes à noterDont 10 min déjà notées.Une phrase (facultatif)Noter la séanceQuitter sans noter'
              )
            yield* play.expect(minutes).toHaveValue('20')
            yield* play.click(note)
            yield* play.expect(alert).toHaveText('Coupé.')
            // The goals are read again: the day holds these minutes now, and nothing says they were there
            yield* play.expect(minutes).toHaveValue('20')
            yield* play.expect(before).toBeAbsent()
            yield* play.click(note)
            yield* play.expect(alert).toHaveText('Coupé.')
          })
        )
        const again = yield* HtmlPlay.make(GuidedPage, { route })
        yield* again.expect(heading('Séance terminée')).toExist()
        yield* again.expect(minutes).toHaveValue('20')
        yield* again.expect(before).toBeAbsent()
        yield* again.type(sentence, 'Lent.')
        yield* again.click(note)
        yield* again.expect(heading('20 min · Jouer')).toExist()
        assert.deepStrictEqual(tracker.called, [tickOf(20), tickOf(20), tickOf(20)])
        assert.lengthOf(journal.notes, 1)
      }).pipe(over(layer))
    }
  )

  test.effect('is written and forgotten once noted, its page left before the answer', () => {
    const { layer, tracker, device } = hostOf(PLAYING, { ...SLOW, kept })
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Tab, { at: 'session' })
      yield* play.click(note)
      // Its goal's card, drawn before the answer
      play.root.setProps({ at: 'goals' })
      yield* play.expect(link('Noter la séance')).toExist()
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(tracker.called, [tickOf(20)])
      assert.isFalse(device.store.has(KEY))
      yield* play.expect(link('Noter la séance')).toBeAbsent()
      yield* play
        .expect(Locator.className('dose-complete'))
        .toHaveText('Sauvé · 20 minLa journée compte.')
    }).pipe(over(layer))
  })

  test.effect('says it is noted once the goals are read again', () => {
    let reads = 0
    const { layer } = hostOf(PLAYING, {
      kept,
      calls: ({ Goals }) => ({
        Goals: () => {
          reads += 1
          return reads === 1 ? Goals() : Effect.delay(Goals(), '1 second')
        },
      }),
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(note)
      yield* play.expect(note).toHaveAttribute('aria-disabled', 'true')
      yield* TestClock.adjust('1 second')
      yield* play.expect(heading('20 min · Jouer')).toExist()
    }).pipe(over(layer))
  })

  test.effect('opened again before its answer, notes the same total again', () => {
    const { layer, tracker, device } = hostOf(PLAYING, { ...SLOW, kept })
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Tab, { at: 'session' })
      yield* play.click(note)
      play.root.setProps({ at: 'goals' })
      yield* play.expect(link('Noter la séance')).toExist()
      play.root.setProps({ at: 'session' })
      yield* play.expect(minutes).toHaveValue('20')
      // Answered under it
      yield* TestClock.adjust('2 seconds')
      assert.isFalse(device.store.has(KEY))
      yield* play.click(note)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(heading('20 min · Jouer')).toExist()
      assert.deepStrictEqual(tracker.called, [tickOf(20), tickOf(20)])
      assert.isFalse(device.store.has(KEY))
    }).pipe(over(layer))
  })

  test.effect('is noted once, whatever is pressed twice', () => {
    const { layer, tracker, device } = hostOf(PLAYING, SLOW)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('1 minute')
      yield* play.click(button('Arrêter'))
      yield* play.click(button('Arrêter ici'))
      yield* play.expect(note).toHaveAttribute('aria-disabled', false)
      yield* play.expect(minutes).toHaveAttribute('readonly', false)
      yield* play.click(note)
      // Held with its button: what is typed meanwhile would not be what is written
      yield* play.expect(minutes).toHaveAttribute('readonly', '')
      yield* play.expect(sentence).toHaveAttribute('readonly', '')
      yield* play.expect(note).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(note)
      // Left meanwhile, it is kept until it is written: refused, its row would still have it
      yield* play.click(leave)
      assert.isTrue(device.store.has(KEY))
      yield* TestClock.adjust('1 second')
      yield* play.expect(heading('1 min · Jouer')).toExist()
      assert.deepStrictEqual(tracker.called, [tickOf(1)])
      assert.isFalse(device.store.has(KEY))
    }).pipe(over(layer))
  })

  test.effect('gives its minutes to the day it was begun', () => {
    const { layer, tracker, journal } = hostOf(PLAYING, { today: addDays(TODAY, 1) })
    return Effect.gen(function* () {
      // Ten to midnight in Paris, held two minutes past it
      yield* TestClock.setTime(Date.parse(`${TODAY}T22:50:00.000Z`))
      yield* Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(GuidedPage, { route })
          yield* play.click(button('Commencer'))
          yield* TestClock.adjust('12 minutes')
          yield* play.click(button('Pause'))
        })
      )
      // Past 05:00
      yield* TestClock.adjust('5 hours')
      const again = yield* HtmlPlay.make(GuidedPage, { route })
      yield* again.expect(heading('Séance écourtée')).toExist()
      yield* again.expect(field('Minutes à noter, jeudi 24 décembre')).toHaveValue('12')
      yield* again.type(sentence, 'Tard.')
      yield* again.click(note)
      yield* again.expect(heading('12 min · Jouer')).toExist()
      assert.deepStrictEqual(tracker.called, [tickOf(12)])
      assert.deepStrictEqual(journal.notes, [{ day: TODAY, text: 'Tard.' }])
    }).pipe(over(layer))
  })

  test.effect('has nothing to note of a day that can no longer be noted', () => {
    // Half an hour noted on Wednesday, before twenty minutes of that evening left without being noted
    const { layer, tracker, device } = hostOf({
      ...PLAYING,
      ticks: [...PLAYING.ticks, { action: PLAY, day: '2026-12-23', amount: 30 }],
    })
    const openedOn = (day: string, at: string) =>
      Effect.gen(function* () {
        device.store.set(KEY, overOn(day))
        yield* TestClock.setTime(Date.parse(at))
        return yield* HtmlPlay.make(GuidedPage, { route })
      })
    return Effect.gen(function* () {
      // Of the tenth, at half past midnight on the 24th: the goals no longer tell what that day holds
      const late = yield* openedOn('2026-12-10', '2026-12-23T23:30:00.000Z')
      yield* late.expect(button('Commencer')).toExist()
      const eve = yield* openedOn('2026-12-23', '2026-12-24T07:00:00.000Z')
      yield* eve.expect(field('Minutes à noter, mercredi 23 décembre')).toHaveValue('50')
      // Its cue changed that morning: the server takes no tick of the days before
      const to = { text: 'Jouer', cue: 'après le déjeuner', per_week: 5, check: null, dose: DOSE }
      yield* tracker.calls.AdaptAction({ id: PIANO, action: PLAY, to })
      const moved = yield* openedOn('2026-12-23', '2026-12-24T07:05:00.000Z')
      yield* moved.expect(button('Commencer')).toExist()
    }).pipe(over(layer))
  })

  test.effect('still has the minutes of the evening its action began', () => {
    const { layer } = hostOf(
      { ...playingWith({ from: TODAY }), ticks: [] },
      { today: addDays(TODAY, 1), kept }
    )
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse('2026-12-24T23:05:00.000Z'))
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.expect(field('Minutes à noter, jeudi 24 décembre')).toHaveValue('20')
    }).pipe(over(layer))
  })

  test.effect('goes on in a window that keeps nothing, noted again after a refusal', () => {
    const first = cutFirst(1)
    const { layer, tracker } = hostOf(PLAYING, {
      isPrivate: true,
      calls: ({ TickAction }) => ({ TickAction: (tick) => first(TickAction(tick)) }),
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('3 minutes')
      yield* play.expect(timer).toHaveText('42:00')
      yield* play.click(button('Arrêter'))
      yield* play.click(button('Arrêter ici'))
      yield* play.click(note)
      yield* play.expect(alert).toHaveText('Coupé.')
      yield* play.click(note)
      yield* play.expect(heading('3 min · Jouer')).toExist()
      assert.deepStrictEqual(tracker.called, [tickOf(3), tickOf(3)])
    }).pipe(over(layer))
  })

  test.effect('is forgotten once left without its minutes', () => {
    const { layer, tracker, device } = hostOf(BRIEF)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('30 seconds')
      yield* play.click(button('Arrêter'))
      yield* play.click(button('Arrêter ici'))
      yield* play.expect(minutes).toHaveValue('')
      yield* play.type(sentence, 'Lent.')
      for (const typed of ['', '0,5', '1441']) {
        yield* play.type(minutes, typed)
        yield* play.click(note)
        yield* play.expect(alert).toHaveText('Indique les minutes effectuées.')
        yield* play.expect(minutes).toHaveValue(typed)
      }
      yield* play.click(leave)
      assert.isFalse(device.store.has(KEY))
      assert.deepStrictEqual(tracker.called, [])
      // Its page still there, the link opened in another tab: the next one has nothing of it
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('8 minutes')
      yield* play.expect(minutes).toHaveValue('3')
      yield* play.expect(sentence).toHaveValue('')
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('left without being noted, is forgotten before its page is gone', () => {
    const { layer, device } = hostOf(PLAYING, { kept })
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      // The click, and the page gone in the same turn: nothing of the session runs any more
      Locator.fire(play.root.get(leave), 'click')
      play.root.setProps({ route: free })
      yield* play.expect(heading('Respirer')).toExist()
      assert.isFalse(device.store.has(KEY))
    }).pipe(over(layer))
  })
})

describe('a guided session in two windows', () => {
  const kept = overOn(TODAY)

  test.effect('is one session in two windows, noted by one of them', () => {
    const { layer, tracker, device } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const one = yield* HtmlPlay.make(GuidedPage, { route })
      yield* one.click(button('Commencer'))
      yield* TestClock.adjust('5 minutes')
      const two = yield* HtmlPlay.make(GuidedPage, { route })
      yield* two.expect(found).toExist()
      // The first one sees it held at its next look, a quarter of a second later
      yield* TestClock.adjust('250 millis')
      yield* one.expect(Locator.text('Minuteur en pause.')).toExist()
      yield* one.expect(timer).toHaveText('40:00')
      // Held, or asking, it sees it taken up as well
      yield* two.click(button('Reprendre'))
      yield* TestClock.adjust('1 second')
      yield* one.expect(timer).toHaveText('39:59')
      yield* one.click(button('Arrêter'))
      yield* TestClock.adjust('1 second')
      yield* two.click(button('Reprendre'))
      yield* TestClock.adjust('1 second')
      yield* one.expect(timer).toHaveText('39:58')
      yield* one.click(button('Arrêter'))
      yield* one.click(button('Arrêter ici'))
      yield* two.click(button('Pause'))
      yield* two.expect(heading('Séance écourtée')).toBeFocused()
      yield* one.click(note)
      yield* one.expect(heading('5 min · Jouer')).toExist()
      yield* two.click(note)
      yield* two.expect(alert).toHaveText(ELSEWHERE)
      yield* two.expect(minutes).toBeFocused()
      // Pressed again, its goals read since: that its day holds as much does not make it noted from here
      yield* two.click(note)
      yield* two.expect(alert).toHaveText(ELSEWHERE)
      // Another one begun since is not this page's to note over, nor to leave
      const next = yield* HtmlPlay.make(GuidedPage, { route })
      yield* next.click(button('Commencer'))
      const begun = device.store.get(KEY)
      yield* two.click(note)
      yield* two.expect(alert).toHaveText(ELSEWHERE)
      yield* two.click(leave)
      assert.strictEqual(device.store.get(KEY), begun)
      assert.deepStrictEqual(tracker.called, [tickOf(5)])
      // Its page still there, it follows that one to its end, with nothing of the first
      yield* next.click(button('Arrêter'))
      yield* next.click(button('Arrêter ici'))
      yield* TestClock.adjust('1 second')
      yield* two.expect(minutes).toHaveValue('')
      yield* two.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('noted elsewhere while its tab slept, is not taken up again by a tap', () => {
    const { layer, device } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const one = yield* HtmlPlay.make(GuidedPage, { route })
      yield* one.click(button('Commencer'))
      yield* TestClock.adjust('5 minutes')
      // All of it before the first one looks again
      const two = yield* HtmlPlay.make(GuidedPage, { route })
      yield* two.click(button('Arrêter'))
      yield* two.click(button('Arrêter ici'))
      yield* two.click(note)
      yield* two.expect(heading('5 min · Jouer')).toExist()
      yield* one.click(button('Pause'))
      yield* one.expect(button('Commencer')).toBeFocused()
      assert.isFalse(device.store.has(KEY))
    }).pipe(over(layer))
  })

  test.effect('is noted by the window it ended in, another one opened since', () => {
    const { layer, tracker } = hostOf(BRIEF)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const one = yield* HtmlPlay.make(GuidedPage, { route })
      yield* one.click(button('Commencer'))
      yield* TestClock.adjust('8 minutes')
      yield* one.expect(heading('Séance terminée')).toBeFocused()
      const two = yield* HtmlPlay.make(GuidedPage, { route })
      yield* two.expect(heading('Séance terminée')).toExist()
      yield* one.click(note)
      yield* one.expect(heading('3 min · Jouer')).toExist()
      assert.deepStrictEqual(tracker.called, [tickOf(3)])
    }).pipe(over(layer))
  })

  test.effect('refused, then left in another window, is not noted', () => {
    const asked = Arr.empty<unknown>()
    const { layer } = hostOf(PLAYING, {
      kept,
      calls: () => ({
        TickAction: (tick) => {
          asked.push(tick)
          return Effect.fail(CUT)
        },
      }),
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const one = yield* HtmlPlay.make(GuidedPage, { route })
      yield* one.click(note)
      yield* one.expect(alert).toHaveText('Coupé.')
      const two = yield* HtmlPlay.make(GuidedPage, { route })
      yield* two.click(leave)
      yield* one.click(note)
      yield* one.expect(alert).toHaveText(ELSEWHERE)
      assert.lengthOf(asked, 1)
    }).pipe(over(layer))
  })

  test.effect('leaves alone a session begun before its answer', () => {
    const { layer, tracker } = hostOf(PLAYING, { ...SLOW, kept })
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(GuidedPage, { route })
      yield* play.click(note)
      // Left in another window, its minutes sent already: they are written all the same
      const next = yield* HtmlPlay.make(GuidedPage, { route })
      yield* next.click(leave)
      yield* next.click(button('Commencer'))
      yield* TestClock.adjust('5 seconds')
      yield* play.expect(heading('20 min · Jouer')).toExist()
      assert.deepStrictEqual(tracker.called, [tickOf(20)])
      yield* next.expect(timer).toHaveText('44:55')
    }).pipe(over(layer))
  })

  test.effect(
    'shows what another window left running as the clock has it now, and rings nothing',
    () => {
      const { layer, device } = hostOf()
      return Effect.gen(function* () {
        yield* TestClock.setTime(NOON)
        const one = yield* HtmlPlay.make(GuidedPage, { route })
        yield* Effect.scoped(
          Effect.gen(function* () {
            const two = yield* HtmlPlay.make(GuidedPage, { route })
            yield* two.click(toggle(/^Signal sonore/u))
            yield* two.click(button('Commencer'))
          })
        )
        yield* TestClock.adjust('1 hour')
        yield* one.click(button('Commencer'))
        yield* one.expect(heading('Séance terminée')).toBeFocused()
        // Over for ten minutes
        assert.deepStrictEqual(device.beeps, [])
      }).pipe(over(layer))
    }
  )

  test.effect('is noted though under a minute, another window opened since', () => {
    const { layer, tracker } = hostOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const one = yield* HtmlPlay.make(GuidedPage, { route })
      yield* one.click(button('Commencer'))
      yield* TestClock.adjust('40 seconds')
      yield* one.click(button('Arrêter'))
      yield* one.click(button('Arrêter ici'))
      const two = yield* HtmlPlay.make(GuidedPage, { route })
      yield* two.expect(button('Commencer')).toExist()
      yield* one.type(minutes, '1')
      yield* one.click(note)
      yield* one.expect(heading('1 min · Jouer')).toExist()
      assert.deepStrictEqual(tracker.called, [tickOf(1)])
      // Nothing kept any more is what the other one shows: it begins
      yield* two.click(button('Commencer'))
      yield* two.expect(button('Pause')).toExist()
    }).pipe(over(layer))
  })
})

describe('a breathing', () => {
  test.effect('breathes whole cycles, writes nothing, and begins anew the next time', () => {
    const { layer, tracker, device } = hostOf()
    const phase = Locator.attr('aria-live', 'polite')
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      yield* Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(GuidedPage, { route: free })
          yield* play.expect(heading('Respirer')).toExist()
          yield* play.expect(Locator.text('Séance libre')).toExist()
          yield* play
            .expect(clock)
            .toHaveText(
              'RespirationInspire, bloque, expire, bloque.02:08Durée prévueCommencerRetour'
            )
          yield* play
            .expect(side)
            .toHaveText(
              'Avant de commencer4 · 4 · 4 · 45 · 5Chaque nombre indique une durée en secondes. 8 cycles · 2 min 08 sMouvement du cercleLa consigne reste toujours écrite.Signal sonoreÀ chaque changement de phase'
            )
          yield* play.expect(link('Retour')).toHaveAttribute('href', '/objectifs')
          const cycles = Locator.inside(
            HtmlLocator.role('group', { name: 'Cycle en secondes' }),
            Locator.attr('aria-pressed', 'true')
          )
          yield* play.expect(cycles).toHaveText('4 · 4 · 4 · 4')
          yield* play.expect(toggle(/^Mouvement du cercle/u)).toBeChecked()
          yield* play.click(button('5 · 5'))
          yield* play.expect(cycles).toHaveText('5 · 5')
          yield* play
            .expect(clock)
            .toHaveText('RespirationInspire, puis expire.02:00Durée prévueCommencerRetour')
          yield* play
            .expect(Locator.text('Chaque nombre indique une durée en secondes. 12 cycles · 2 min'))
            .toExist()
          yield* play.click(button('4 · 4 · 4 · 4'))
          yield* play.click(toggle(/^Signal sonore/u))
          yield* play.click(button('Commencer'))
          yield* TestClock.adjust('1 second')
          yield* play
            .expect(clock)
            .toHaveText(
              'RespirationInspire, bloque, expire, bloque.Inspire3 s02:07Temps restantPauseArrêter'
            )
          yield* play
            .expect(side)
            .toHaveText(
              'Pendant la séanceMouvement du cercleLa consigne reste toujours écrite.Signal sonoreÀ chaque changement de phase'
            )
          // Its phase is read out as it changes, its seconds are not
          yield* play.expect(phase).toHaveText('Inspire')
          yield* play.expect(Locator.text('3 s')).toHaveAttribute('aria-hidden', 'true')
          yield* play.expect(said).toHaveText('')
          yield* TestClock.adjust('4 seconds')
          yield* play.expect(phase).toHaveText('Bloque')
          assert.deepStrictEqual(device.beeps, [660])
          yield* TestClock.adjust('122 seconds')
          yield* play.expect(timer).toHaveText('00:01')
          yield* TestClock.adjust('1 second')
          yield* play
            .expect(end)
            .toHaveText('RespirationSéance terminéeTemps de pratique 02:08Retour')
          yield* play.expect(link('Retour')).toHaveAttribute('href', '/objectifs')
          yield* play.expect(said).toHaveText('Séance terminée')
        })
      )
      const again = yield* HtmlPlay.make(GuidedPage, { route: free })
      yield* again.expect(button('Commencer')).toExist()
      yield* again.click(button('5 · 5'))
      yield* again.click(button('Commencer'))
      yield* TestClock.adjust('5 seconds')
      yield* again.expect(phase).toHaveText('Expire')
      yield* TestClock.adjust('114 seconds')
      yield* again.expect(timer).toHaveText('00:01')
      yield* TestClock.adjust('1 second')
      yield* again.expect(heading('Séance terminée')).toExist()
      assert.deepStrictEqual(tracker.called, [])
    }).pipe(over(layer))
  })

  test.effect('holds its circle whole where less motion is asked, until told to move', () => {
    const { layer } = hostOf()
    const circle = Locator.inside(Locator.className('guided-breath'), Locator.tag('i'))
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      yield* TestMediaQueries.set('(prefers-reduced-motion: reduce)', true)
      const play = yield* HtmlPlay.make(GuidedPage, { route: free })
      const moves = toggle(/^Mouvement du cercle/u)
      yield* play.expect(moves).toBeChecked(false)
      yield* play.click(button('Commencer'))
      yield* TestClock.adjust('1 second')
      yield* play.expect(circle).toHaveAttribute('style', '--size:1')
      yield* play.click(moves)
      yield* play.expect(circle).toHaveAttribute('style', '--size:0.825')
    }).pipe(over(layer))
  })
})
