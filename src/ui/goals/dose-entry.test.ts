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
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { DoseEntry } from './dose-entry.ts'
import { goalsTrackerOf, PIANO, PLAY, PLAYING, TODAY } from './testing.ts'
import { timerKey } from './timer.ts'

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
            dose: { asked: day.dose, amount: day.amount, state: day.state, ease: h.props.ease },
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

  test.effect('counts the time on from a page to the next, then notes its whole minutes', () => {
    const { layer, tracker, device } = entryOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(more)
      yield* play.click(button('Démarrer le minuteur'))
      yield* play.expect(said).toHaveText('Minuteur démarré.')
      yield* play.expect(button('Terminer')).toBeFocused()
      yield* play.expect(button('Fait (45 min)')).toBeAbsent()
      assert.strictEqual(device.store.get(timerKey(PLAY)), String(NOON))
      yield* TestClock.adjust('754 seconds')
      yield* play.expect(HtmlLocator.role('timer')).toHaveText('12:34')

      // The same browser, another page: the timer never stopped
      const next = yield* HtmlPlay.make(Page, PROPS)
      yield* next.expect(HtmlLocator.role('timer')).toHaveText('12:34')
      yield* next.click(button('Terminer'))
      yield* next.expect(state).toHaveText('Sauvé · 12 minLa journée compte.')
      assert.isFalse(device.store.has(timerKey(PLAY)))
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: PIANO, action: PLAY, day: TODAY, done: true, amount: 12 }],
      ])
    }).pipe(over(layer))
  })

  test.effect('asks for the time when the timer cannot say it: too short, or left on', () => {
    const { layer, tracker, device } = entryOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(more)
      yield* play.click(button('Démarrer le minuteur'))
      yield* TestClock.adjust('30 seconds')
      yield* play.click(button('Terminer'))
      const short = 'Moins d’une minute. Indique une durée en minutes.'
      yield* play.expect(said).toHaveText(short)
      yield* play
        .expect(Locator.inside(Locator.className('dose-commands'), Locator.text(short)))
        .toExist()
      yield* play.expect(other).toBeFocused()
      assert.isFalse(device.store.has(timerKey(PLAY)))
      assert.lengthOf(tracker.called, 0)

      // Started the evening before, and forgotten: what is typed is for that day
      const late = entryOf(PLAYING, {
        store: { [timerKey(PLAY)]: String(Date.parse('2026-12-23T19:00:00.000Z')) },
      })
      const forgotten = yield* HtmlPlay.make(Page, PROPS).pipe(over(late.layer))
      yield* forgotten.expect(HtmlLocator.role('timer')).toHaveText('16:00:30')
      yield* forgotten.click(button('Terminer'))
      yield* forgotten
        .expect(said)
        .toHaveText('Plus de quatre heures. Indique une durée en minutes.')
      yield* forgotten.type(field('Autre durée (min), mercredi 23 décembre'), '50')
      yield* forgotten.click(button('Valider'))
      // The amount alone: what that day asked is not known here, its own mark says how it stands
      yield* forgotten.expect(said).toHaveText('Mercredi 23 décembre. 50 min')
      yield* forgotten.expect(said).toHaveAttribute('class', 'dose-hint')
      yield* forgotten.expect(button('Fait (45 min)')).toBeFocused()
      assert.deepStrictEqual(late.tracker.called, [
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-23', done: true, amount: 50 }],
      ])
    }).pipe(over(layer))
  })

  test.effect('takes a button under a question for the day it asks about', () => {
    const { layer, tracker } = entryOf(PLAYING, {
      store: { [timerKey(PLAY)]: String(Date.parse('2026-12-23T19:00:00.000Z')) },
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(button('Terminer'))
      yield* play.expect(field('Autre durée (min), mercredi 23 décembre')).toExist()
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(said).toHaveText('Mercredi 23 décembre. 45 min')
      yield* play.expect(state).toBeAbsent()
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-23', done: true, amount: 45 }],
      ])
    }).pipe(over(layer))
  })

  test.effect(
    'writes a timer begun before midnight on its own day, and nothing else meanwhile',
    () => {
      const tracker = goalsTrackerOf([PLAYING])
      const { layer } = entryOf(PLAYING, {
        store: { [timerKey(PLAY)]: String(Date.parse('2026-12-23T22:30:00.000Z')) },
        calls: {
          ...tracker.calls,
          TickAction: (payload) => Effect.delay(tracker.calls.TickAction(payload), '1 second'),
        },
      })
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-12-23T23:30:00.000Z'))
        const play = yield* HtmlPlay.make(Page, PROPS)
        yield* play.click(button('Terminer'))
        // Today is not what is being written
        yield* play.expect(state).toBeAbsent()
        yield* play.click(button('Fait (45 min)'))
        yield* play.click(button('Démarrer le minuteur'))
        yield* play.click(button('Valider'))
        yield* TestClock.adjust('1 second')
        yield* play.expect(HtmlLocator.role('timer')).toBeAbsent()
        yield* play.expect(said).toHaveText('Mercredi 23 décembre. 60 min')
        assert.deepStrictEqual(tracker.called, [
          ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-23', done: true, amount: 60 }],
        ])
      }).pipe(over(layer))
    }
  )

  test.effect('keeps what was measured when the server refuses it, and says why', () => {
    const { layer, device } = entryOf(PLAYING, {
      calls: {
        TickAction: () => Effect.fail(new Refused({ status: 400, message: 'Pas ce jour-là.' })),
      },
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(more)
      yield* play.click(button('Démarrer le minuteur'))
      yield* TestClock.adjust('20 minutes')
      yield* play.click(button('Terminer'))
      yield* play.expect(alert).toHaveText('Pas ce jour-là.')
      yield* play.expect(other).toHaveValue('20')
      yield* play.expect(other).toBeFocused()
      yield* play.expect(state).toBeAbsent()

      // The page read again before it is written: the time is still there
      const again = yield* HtmlPlay.make(Page, PROPS)
      yield* again.expect(HtmlLocator.role('timer')).toHaveText('20:00')

      // Closed by hand, it is given up
      yield* play.click(more)
      yield* play.expect(other).toBeAbsent()
      yield* play.expect(alert).toBeAbsent()
      assert.isFalse(device.store.has(timerKey(PLAY)))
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
    const { layer } = entryOf(reading, { store: { [timerKey(PLAY)]: String(NOON) } })
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON + 60_000)
      const play = yield* HtmlPlay.make(Page, { ...PROPS, href: '/objectifs' })
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Jouer, 20 pages' }))
        .toHaveAttribute('href', '/objectifs')
      yield* play.expect(HtmlLocator.role('timer')).toBeAbsent()
      yield* play.click(button('Autre quantité'))
      yield* play.expect(field('Autre quantité (pages)')).toExist()
      yield* play.expect(button('Démarrer le minuteur')).toBeAbsent()
    }).pipe(over(layer))
  })
})
