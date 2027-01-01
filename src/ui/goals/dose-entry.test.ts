// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Schema } from 'effect'
import type { Duration } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { RpcClientError } from 'effect/rpc'
import { TestClock } from 'effect/testing'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { Goal } from '../../goals/goal.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { AppRoute } from '../routes.ts'
import { REFETCH_BUDGET } from '../rpc.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { DoseEntry } from './dose-entry.ts'
import { keptOf, MINUTE, sessionKey, StageJson } from './guided.ts'
import { goalsTrackerOf, heldOn, PIANO, PLAY, PLAYING, TODAY } from './testing.ts'

// The day's entry of an action with a dose, over a goal kept by the core's own functions: « Jouer »,
// 45 minutes and 10 on a bad day, on Thursday 24 December 2026

// A page of the entry alone, its goal read again after each write
const Page = Html.component({
  name: 'EntryPage',
  props: Schema.Struct({
    ease: Schema.NullOr(Schema.String),
    href: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const view = Option.getOrUndefined(AsyncResult.value(h.queries.goals))
    const row = view?.goals[0]?.followed?.adherence.actions[0]
    const day = row?.days.at(-1)
    return h.div.children(
      view !== undefined &&
        row !== undefined &&
        day !== undefined &&
        day.dose !== null &&
        DoseEntry(h, {
          props: {
            goal: PIANO,
            action: PLAY,
            text: row.action.text,
            detail: row.action.cue,
            href: h.props.href,
            today: day.day,
            dose: {
              asked: day.dose,
              amount: day.amount,
              state: day.state,
              since: row.since,
              ease: h.props.ease,
              at: view.at,
            },
          },
        })
    )
  },
})

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

// A call whose answer never comes
const CUT = new RpcClientError.RpcClientError({
  reason: new RpcClientError.RpcClientDefect({ message: 'Failed to fetch', cause: null }),
})

const entryOf = (
  goal: Goal = PLAYING,
  options: { readonly store?: Readonly<Record<string, string>>; readonly calls?: Calls } = {}
) => {
  const tracker = goalsTrackerOf([goal])
  const { device, layer } = deviceOf({ store: options.store ?? {} })
  return {
    tracker,
    device,
    layer: Layer.mergeAll(
      apiOf({ ...tracker.calls, ...options.calls }).pipe(Layer.provideMerge(TestHost.layer())),
      layer
    ),
  }
}

const NOON = Date.parse(`${TODAY}T11:00:00.000Z`)
const PROPS = { ease: null, href: null }

// Noted today already
const noted = (amount: number): Goal => ({
  ...PLAYING,
  ticks: [...PLAYING.ticks, { action: PLAY, day: TODAY, amount }],
})

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const field = (name: string) => HtmlLocator.role('textbox', { name })
const alert = HtmlLocator.role('alert')
const said = HtmlLocator.role('status')
const state = Locator.className('dose-complete')
const more = button('Autre durée ou minuteur')
const other = field('Autre durée (min)')
const first = Locator.make('the first of the buttons', (root) =>
  Arr.take(
    Locator.all(
      root,
      Locator.inside(Locator.className('dose-controls'), HtmlLocator.role('button'))
    ),
    1
  )
)

// From one tap to the next, when the two are not a double one
const aMoment = TestClock.adjust('400 millis')

const sessionLink = (name: string) => HtmlLocator.role('link', { name })
const SESSION = AppRoute.Guided.href({ search: { goal: PIANO, action: PLAY } })

// Of 45 minutes and no pause, as its page leaves it in the browser
const begunAt = (started: number) =>
  keptOf({
    work: 45 * MINUTE,
    rest: 0,
    cycle: null,
    chime: false,
    moves: null,
    stage: StageJson.Running({ started, part: 'work', done: 0, since: started }),
  }) ?? ''

describe('the session of an action', () => {
  test.effect('opens from « … »', () => {
    const { layer } = entryOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.expect(sessionLink('Démarrer le minuteur')).toBeAbsent()
      yield* play.click(more)
      yield* play.expect(sessionLink('Démarrer le minuteur')).toHaveAttribute('href', SESSION)
      yield* play.expect(HtmlLocator.role('link')).toHaveCount(1)
    }).pipe(over(layer))
  })

  test.effect('left in this browser, is said by its row, its day noted or not', () => {
    const kept = { store: { [sessionKey(PLAY)]: begunAt(NOON) } }
    const rowAt = (minutes: number, goal: Goal = PLAYING) =>
      Effect.andThen(TestClock.setTime(NOON + minutes * MINUTE), HtmlPlay.make(Page, PROPS)).pipe(
        over(entryOf(goal, kept).layer)
      )
    return Effect.gen(function* () {
      const held = yield* rowAt(10)
      yield* held.expect(sessionLink('Reprendre la séance')).toHaveAttribute('href', SESSION)
      yield* held.click(button('Autre durée'))
      yield* held.expect(sessionLink('Démarrer le minuteur')).toBeAbsent()
      const ended = yield* rowAt(60)
      yield* ended.expect(sessionLink('Noter la séance')).toHaveAttribute('href', SESSION)
      const second = yield* rowAt(10, noted(20))
      yield* second.expect(sessionLink('Reprendre la séance')).toExist()
    })
  })

  test.effect('is followed by its row, whatever becomes of it meanwhile', () => {
    const { layer, device } = entryOf()
    const session = HtmlLocator.role('link')
    const aSecond = TestClock.adjust('1 second')
    // A minute to five in the morning
    const early = Date.parse(`${TODAY}T03:59:00.000Z`)
    return Effect.gen(function* () {
      yield* TestClock.setTime(early)
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.expect(session).toBeAbsent()
      // Held in another window, until its night ends
      device.store.set(sessionKey(PLAY), heldOn('2026-12-23'))
      yield* aSecond
      yield* play.expect(session).toHaveText('Reprendre la séance')
      yield* TestClock.adjust('1 minute')
      yield* play.expect(session).toHaveText('Noter la séance')
      // Another one begun, until its clock ends
      device.store.set(sessionKey(PLAY), begunAt(early))
      yield* aSecond
      yield* play.expect(session).toHaveText('Reprendre la séance')
      yield* TestClock.adjust('45 minutes')
      yield* play.expect(session).toHaveText('Noter la séance')
      // Noted, or left without being noted
      device.store.delete(sessionKey(PLAY))
      yield* aSecond
      yield* play.expect(session).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('the entry of a dose', () => {
  test.effect('notes the whole dose with one tap, says it once, and takes it back', () => {
    const { layer, tracker } = entryOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.expect(HtmlLocator.role('heading', { name: 'Jouer, 45 min', level: 3 })).toExist()
      yield* play.expect(said).toHaveText('')
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(said).toHaveText('Fait. 45 min')
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* play.expect(button('Fait (45 min)')).toBeAbsent()
      yield* aMoment
      yield* play.click(button('Annuler'))
      yield* play.expect(state).toBeAbsent()
      yield* play.expect(said).toHaveText('Saisie annulée.')
      yield* play.expect(button('Fait (45 min)')).toBeFocused()
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: PIANO, action: PLAY, day: TODAY, done: true, amount: 45 }],
        ['TickAction', { id: PIANO, action: PLAY, day: TODAY, done: false }],
      ])
    }).pipe(over(layer))
  })

  test.effect('saves the day with the short version', () => {
    const { layer } = entryOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(button('Court (10 min)'))
      yield* play.expect(state).toHaveText('Sauvé · 10 minLa journée compte.')
      yield* play.expect(said).toHaveText('Sauvé. 10 min')
    }).pipe(over(layer))
  })

  test.effect('says what is missing under the short version', () => {
    const { layer } = entryOf(noted(6))
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.expect(state).toHaveText('En cours · 6 minEncore 4 min pour sauver le jour.')
      yield* play.click(button('Annuler'))
      yield* play.expect(button('Court (10 min)')).toExist()
    }).pipe(over(layer))
  })

  test.effect('puts the short version first on a hard day, with its reason', () => {
    const ease = 'Feu rouge ce matin. Tu peux te limiter à 10 min.'
    return Effect.gen(function* () {
      const usual = yield* HtmlPlay.make(Page, PROPS).pipe(over(entryOf().layer))
      yield* usual.expect(first).toHaveText('Fait (45 min)')
      yield* usual.expect(first).toHaveAttribute('class', 'primary')
      yield* usual.expect(button('Court (10 min)')).toHaveAttribute('class', 'secondary')

      const hard = yield* HtmlPlay.make(Page, { ...PROPS, ease }).pipe(over(entryOf().layer))
      yield* hard.expect(Locator.text(ease)).toExist()
      yield* hard.expect(first).toHaveText('Court (10 min)')
      yield* hard.expect(first).toHaveAttribute('class', 'primary')
      yield* hard.expect(button('Fait (45 min)')).toHaveAttribute('class', 'secondary')
    })
  })

  test.effect('takes another amount as it is typed in French, and refuses what is none', () => {
    const { layer, tracker } = entryOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.expect(more).toHaveAttribute('aria-expanded', 'false')
      yield* play.click(more)
      yield* play.expect(more).toHaveAttribute('aria-expanded', 'true')
      yield* play.type(other, 'beaucoup')
      yield* play.click(button('Valider'))
      yield* play.expect(alert).toHaveText('Autre durée : un nombre, 100 000 au plus.')
      yield* play.expect(other).toHaveValue('beaucoup')
      assert.lengthOf(tracker.called, 0)
      yield* play.type(other, '12,5')
      yield* play.submit(Locator.className('dose-pair'))
      yield* play.expect(state).toHaveText('Sauvé · 12,5 minLa journée compte.')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(other).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('gives the focus back to the control a refusal brings back', () => {
    const refusing = (goal: Goal) =>
      entryOf(goal, {
        calls: {
          TickAction: () =>
            Effect.fail(new Refused({ status: 400, message: 'Refusé.' })).pipe(
              Effect.delay('1 second')
            ),
        },
      }).layer
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS).pipe(over(refusing(PLAYING)))
      yield* play.click(button('Court (10 min)'))
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* TestClock.adjust('1 second')
      yield* play.expect(alert).toHaveText('Refusé.')
      yield* play.expect(button('Fait (45 min)')).toBeFocused()

      const taken = yield* HtmlPlay.make(Page, PROPS).pipe(over(refusing(noted(45))))
      yield* taken.click(button('Annuler'))
      yield* taken.expect(button('Fait (45 min)')).toBeFocused()
      yield* TestClock.adjust('1 second')
      yield* taken.expect(button('Annuler')).toBeFocused()
    })
  })

  test.effect('sends one write at a time, shown at once', () => {
    const { layer, tracker } = entryOf(PLAYING, {})
    const slow = entryOf(PLAYING, {
      calls: {
        TickAction: (payload) =>
          Effect.andThen(Effect.sleep('1 second'), tracker.calls.TickAction(payload)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS).pipe(over(slow.layer))
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(said).toHaveText('')
      yield* play.expect(button('Annuler')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* aMoment
      yield* play.click(button('Annuler'))
      yield* TestClock.adjust('1 second')
      assert.lengthOf(tracker.called, 1)
      yield* play.expect(said).toHaveText('Fait. 45 min')
    }).pipe(over(layer))
  })

  test.effect('has no timer for another unit, and links to its goal from the home', () => {
    const pages = { unit: 'pages', target: 20, short: 5, step: 5 }
    const reading: Goal = {
      ...PLAYING,
      method: PLAYING.method && {
        ...PLAYING.method,
        actions: Arr.map(PLAYING.method.actions, (action) => ({ ...action, dose: pages })),
      },
      ticks: [],
    }
    const { layer } = entryOf(reading, { store: { [sessionKey(PLAY)]: begunAt(NOON) } })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON + 60_000)
      const play = yield* HtmlPlay.make(Page, { ...PROPS, href: '/objectifs' })
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Jouer, 20 pages' }))
        .toHaveAttribute('href', '/objectifs')
      yield* play.expect(sessionLink('Reprendre la séance')).toBeAbsent()
      yield* play.click(button('Autre quantité'))
      yield* play.expect(field('Autre quantité (pages)')).toExist()
      yield* play.expect(sessionLink('Démarrer le minuteur')).toBeAbsent()
    }).pipe(over(layer))
  })
})

const whole = button('Fait (45 min)')
const undo = button('Annuler')

// The goals over a network that slows down or breaks, another device beside it
const networkOf = () => {
  const network: {
    reads: 'good' | 'slow' | 'cut'
    // lost: written, its answer alone
    writes: 'good' | 'refused' | 'lost'
    // How long a write waits for its answer
    answers: Duration.Input
  } = { reads: 'good', writes: 'good', answers: 0 }
  const { calls } = goalsTrackerOf([PLAYING])
  const refused = (message: string) => Effect.fail(new Refused({ status: 400, message }))
  const elsewhere = (amount: number | null) =>
    calls.TickAction({
      id: PIANO,
      action: PLAY,
      day: TODAY,
      done: amount !== null,
      ...(amount === null ? {} : { amount }),
    })
  const { layer } = entryOf(PLAYING, {
    calls: {
      Goals: () =>
        network.reads === 'cut'
          ? refused('Coupé.')
          : Effect.delay(calls.Goals(), network.reads === 'slow' ? '30 seconds' : 0),
      TickAction: (tick) => {
        const { writes, answers } = network
        if (writes === 'refused') {
          return Effect.delay(refused('Refusé.'), answers)
        }
        const written = calls.TickAction(tick)
        return writes === 'lost'
          ? Effect.andThen(written, Effect.delay(Effect.fail(CUT), answers))
          : written
      },
    },
  })
  return { network, calls, elsewhere, layer }
}

test.effect('takes a double tap for one, whatever its second falls on', () => {
  const { network, layer } = networkOf()
  const short = button('Court (10 min)')
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Page, PROPS)
    // « Annuler » comes over the end of « Court »
    yield* play.click(short)
    yield* TestClock.adjust('399 millis')
    yield* play.click(undo)
    yield* play.expect(state).toHaveText('Sauvé · 10 minLa journée compte.')
    yield* TestClock.adjust('1 millis')
    yield* play.click(undo)
    // « … » and the end of « Court » come under « Annuler »
    yield* play.click(more)
    yield* play.expect(more).toHaveAttribute('aria-expanded', 'false')
    yield* play.click(short)
    yield* play.expect(state).toBeAbsent()
    yield* aMoment
    // « Valider » stays once refused
    yield* play.click(more)
    yield* play.type(other, '30')
    network.writes = 'refused'
    yield* play.click(button('Valider'))
    network.writes = 'good'
    yield* play.click(button('Valider'))
    yield* play.expect(alert).toHaveText('Refusé.')
    yield* aMoment
    // « … » stays too: closed by it, the row takes the next tap at once
    yield* play.click(more)
    yield* play.click(whole)
    yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
  }).pipe(over(layer))
})

test.effect(
  'leaves what comes up from under its question out of a double tap on « Valider »',
  () => {
    const { layer } = networkOf()
    const row = HtmlLocator.role('group', { name: 'Jouer, 45 min' })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(more)
      yield* play.type(other, '30')
      yield* play.click(button('Valider'))
      // Its question gone, the next action is under the finger: the page takes no tap (styles/dose.css)
      yield* play.expect(other).toBeAbsent()
      yield* play.expect(row).toHaveAttribute('data-settling', '')
      yield* TestClock.adjust('399 millis')
      yield* play.expect(row).toHaveAttribute('data-settling', '')
      yield* TestClock.adjust('1 millis')
      yield* play.expect(row).toHaveAttribute('data-settling', false)
      // « Annuler » and « Fait » move nothing else: the next action may be noted at once
      for (const tapped of [undo, whole]) {
        yield* play.click(tapped)
        yield* play.expect(row).toHaveAttribute('data-settling', false)
        yield* aMoment
      }
    }).pipe(over(layer))
  }
)

describe('what was written of a day not read again', () => {
  test.effect('stays, and the focus with it, while the next reading is late, then cut', () => {
    const { network, layer } = networkOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      network.reads = 'slow'
      yield* play.click(whole)
      yield* TestClock.adjust(REFETCH_BUDGET)
      yield* play.expect(said).toHaveText('Fait. 45 min')
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(undo).toBeFocused()
      yield* TestClock.adjust('30 seconds')
      network.reads = 'cut'
      yield* play.click(undo)
      yield* play.expect(said).toHaveText('Saisie annulée.')
      yield* play.expect(state).toBeAbsent()
      yield* play.expect(whole).toBeFocused()
      yield* aMoment
      yield* play.click(button('Court (10 min)'))
      yield* play.expect(state).toHaveText('Sauvé · 10 minLa journée compte.')
      yield* play.expect(undo).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('stays taken back, though the reading before it comes while it is written', () => {
    const { calls } = networkOf()
    const { layer } = entryOf(PLAYING, {
      calls: {
        Goals: () => Effect.delay(calls.Goals(), '15 seconds'),
        TickAction: (tick) => Effect.delay(calls.TickAction(tick), '5 seconds'),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* TestClock.adjust('15 seconds')
      yield* play.click(whole)
      // Noted after 5 seconds, read after 20: « Annuler » is pressed at 17, and written at 22
      yield* TestClock.adjust('17 seconds')
      yield* play.click(undo)
      yield* TestClock.adjust('5 seconds')
      yield* TestClock.adjust(REFETCH_BUDGET)
      yield* play.expect(said).toHaveText('Saisie annulée.')
      yield* play.expect(state).toBeAbsent()
      yield* play.expect(whole).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('stays when taking it back is refused', () => {
    const { network, layer } = networkOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      network.reads = 'cut'
      yield* play.click(whole)
      network.writes = 'refused'
      yield* aMoment
      yield* play.click(undo)
      yield* play.expect(alert).toHaveText('Refusé.')
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(undo).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('gives way to what is read while taking it back is refused', () => {
    const { network, elsewhere, layer } = networkOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      network.reads = 'cut'
      yield* play.click(whole)
      network.reads = 'good'
      network.writes = 'refused'
      network.answers = '6 minutes'
      yield* aMoment
      yield* play.click(undo)
      yield* elsewhere(20)
      yield* TestClock.adjust('6 minutes')
      yield* play.expect(alert).toHaveText('Refusé.')
      yield* play.expect(state).toHaveText('Sauvé · 20 minLa journée compte.')
    }).pipe(over(layer))
  })

  test.effect('gives way to what is read next, noted or taken back from elsewhere', () => {
    const { network, elsewhere, layer } = networkOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      network.reads = 'cut'
      yield* play.click(whole)
      network.reads = 'good'
      for (const { amount, words } of [
        { amount: 20, words: 'Sauvé · 20 minLa journée compte.' },
        { amount: 6, words: 'En cours · 6 minEncore 4 min pour sauver le jour.' },
      ]) {
        yield* elsewhere(amount)
        yield* TestClock.adjust('5 minutes')
        yield* play.expect(state).toHaveText(words)
      }
      yield* elsewhere(null)
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(state).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('is not said over another amount read since it was sent', () => {
    const { calls, elsewhere } = networkOf()
    // Another device writes once this one has, before the day is read again
    const { layer } = entryOf(PLAYING, {
      calls: {
        Goals: calls.Goals,
        TickAction: (tick) => Effect.tap(calls.TickAction(tick), () => elsewhere(20)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(whole)
      yield* play.expect(state).toHaveText('Sauvé · 20 minLa journée compte.')
    }).pipe(over(layer))
  })
})

describe('a reading that changes the row', () => {
  // Read each five minutes, and that takes thirty seconds on a slow network
  const again = TestClock.adjust('6 minutes')

  test.effect('gives the focus to what takes the place of what it takes away', () => {
    const { elsewhere, layer } = networkOf()
    const read = (amount: number | null) => Effect.andThen(elsewhere(amount), again)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* read(20)
      yield* play.focus(undo)
      yield* read(null)
      yield* play.expect(whole).toBeFocused()
      yield* play.focus(button('Court (10 min)'))
      yield* read(20)
      yield* play.expect(undo).toBeFocused()
      // « … » still empty folds under an amount
      yield* read(null)
      yield* play.click(more)
      yield* play.focus(other)
      yield* read(45)
      yield* play.expect(other).toBeAbsent()
      yield* play.expect(undo).toBeFocused()
      // The cross goes with its question
      yield* read(null)
      yield* play.type(other, '30')
      yield* read(45)
      yield* play.focus(button('Fermer la saisie'))
      yield* read(30)
      yield* play.expect(other).toBeAbsent()
      yield* play.expect(undo).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('leaves it on what stays, and out of the row', () => {
    const { network, elsewhere, layer } = networkOf()
    const read = (amount: number | null) => Effect.andThen(elsewhere(amount), again)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, { ...PROPS, href: '/objectifs' })
      const name = HtmlLocator.role('link', { name: 'Jouer, 45 min' })
      yield* read(20)
      yield* play.expect(undo).toBeFocused(false)
      // Gone from each part of it to the name of its goal
      for (const { from, amount } of [
        { from: undo, amount: null },
        { from: whole, amount: 20 },
      ]) {
        yield* play.focus(from)
        yield* play.focus(name)
        yield* read(amount)
        yield* play.expect(name).toBeFocused()
      }
      yield* read(null)
      yield* play.click(more)
      yield* play.focus(other)
      yield* play.focus(name)
      yield* read(20)
      yield* play.expect(name).toBeFocused()
      yield* read(null)
      yield* play.type(other, '30')
      yield* play.focus(other)
      yield* read(20)
      yield* play.expect(state).toExist()
      yield* play.expect(other).toBeFocused()
      yield* play.focus(button('Fermer la saisie'))
      yield* read(15)
      yield* play.expect(button('Fermer la saisie')).toBeFocused()
      // Taken back here already, whatever is read while it is written
      network.writes = 'lost'
      network.answers = '6 minutes'
      yield* play.click(undo)
      yield* play.focus(button('Court (10 min)'))
      yield* again
      yield* play.expect(said).toHaveText('Saisie annulée.')
      yield* play.expect(button('Court (10 min)')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('answers the write whose answer was lost', () => {
    const { network, elsewhere, layer } = networkOf()
    const aMinute = TestClock.adjust('1 minute')
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      network.reads = 'slow'
      network.writes = 'lost'
      yield* play.click(whole)
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(whole).toBeFocused()
      yield* aMinute
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(undo).toBeFocused()

      // A question goes with its amount
      yield* elsewhere(null)
      yield* again
      yield* play.click(more)
      yield* play.type(other, '30')
      yield* play.click(button('Valider'))
      yield* play.expect(alert).toHaveText('Le serveur ne répond pas.')
      yield* play.expect(other).toBeFocused()
      yield* aMinute
      yield* play.expect(state).toHaveText('Sauvé · 30 minLa journée compte.')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(other).toBeAbsent()
      yield* play.expect(undo).toBeFocused()

      // Not one typed since
      yield* elsewhere(null)
      yield* again
      yield* play.click(more)
      yield* play.type(other, '30')
      yield* play.click(button('Valider'))
      yield* play.type(other, '35')
      yield* aMinute
      yield* play.expect(state).toHaveText('Sauvé · 30 minLa journée compte.')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(other).toHaveValue('35')
      yield* play.expect(other).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('answers it too when it comes before the write is given up', () => {
    const { network, layer } = networkOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      network.writes = 'lost'
      network.answers = '6 minutes'
      yield* play.click(more)
      yield* play.type(other, '30')
      yield* play.click(button('Valider'))
      yield* again
      yield* play.expect(state).toHaveText('Sauvé · 30 minLa journée compte.')
      yield* play.expect(said).toHaveText('Sauvé. 30 min')
      yield* play.expect(alert).toBeAbsent()
      yield* play.expect(other).toBeAbsent()
      yield* play.expect(undo).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('ends what was said of the row before it, one that changes nothing does not', () => {
    const { network, elsewhere, layer } = networkOf()
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(whole)
      yield* aMoment
      yield* play.click(undo)
      yield* again
      yield* play.expect(said).toHaveText('Saisie annulée.')
      yield* elsewhere(45)
      yield* again
      yield* play.expect(said).toHaveText('')
      network.writes = 'refused'
      yield* play.click(undo)
      yield* again
      yield* play.expect(alert).toHaveText('Refusé.')
      yield* elsewhere(20)
      yield* again
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })
})
