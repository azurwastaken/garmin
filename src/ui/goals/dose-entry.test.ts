// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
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
              at: 0,
            },
          },
        })
    )
  },
})

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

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

describe('what was written of a day not read again', () => {
  const whole = button('Fait (45 min)')
  const undo = button('Annuler')

  // The goals over a network that slows down or breaks, another device beside it
  const networkOf = () => {
    const network: { reads: 'good' | 'slow' | 'cut'; refuses: boolean } = {
      reads: 'good',
      refuses: false,
    }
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
        TickAction: (tick) => (network.refuses ? refused('Refusé.') : calls.TickAction(tick)),
      },
    })
    return { network, calls, elsewhere, layer }
  }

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
      network.refuses = true
      yield* play.click(undo)
      yield* play.expect(alert).toHaveText('Refusé.')
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(undo).toBeFocused()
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
