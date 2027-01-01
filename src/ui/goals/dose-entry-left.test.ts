// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Result, Schema } from 'effect'
import type { Duration } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { TestClock } from 'effect/testing'
import { UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { dayNoteOf, METRICS, openOf, withTick } from '../../goals/goal.ts'
import type { Goal, Tick } from '../../goals/goal.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { Device } from '../strength/device.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { DoseEntry } from './dose-entry.ts'
import { PIANO, PLAY, PLAYING, TODAY, viewOf } from './testing.ts'
import { timerKey } from './timer.ts'

// The entry of a dose left open for a night, its page left while it writes, another tab beside it, and
// an answer that comes late: « Jouer », 45 minutes and 10 on a bad day

const EVE = '2026-12-23'
const NEXT = '2026-12-25'

const PageMessage = UiSchema.TaggedEnum({ Turned: {} })

// The entry as a page of the app has it: « Tourner la page » leaves it, then comes back, and a field
// of another part stands beside it
const Page = Html.component({
  name: 'LeftPage',
  props: Schema.Struct({}),
  model: Schema.Struct({ isHere: Schema.Boolean }),
  message: PageMessage,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
}).make({
  init: () => ({ isHere: true }),
  update: ($, message) =>
    PageMessage.match(message, { Turned: () => $.evolve({ isHere: !$.model.isHere }) }),
  view: (h, { isHere }) => {
    const view = Option.getOrUndefined(AsyncResult.value(h.queries.goals))
    const row = view?.goals[0]?.followed?.adherence.actions[0]
    const day = row?.days.at(-1)
    return h.div.children(
      h.button
        .attrs({ type: 'button' })
        .on('click', PageMessage.Turned())
        .children('Tourner la page'),
      h.input.attrs({ type: 'text', 'aria-label': 'Dis-moi' }),
      isHere &&
        row !== undefined &&
        day !== undefined &&
        day.dose !== null &&
        DoseEntry(h, {
          props: {
            goal: PIANO,
            action: PLAY,
            text: row.action.text,
            detail: row.action.cue,
            href: null,
            today: day.day,
            dose: { asked: day.dose, amount: day.amount, state: day.state, ease: null },
          },
        })
    )
  },
})

// The server, as another device or the night may change it between two reads
interface Server {
  goal: Goal
  today: string
  refuses: boolean
  // How long a write, then a read, takes
  writes: Duration.Input
  reads: Duration.Input
}

const serverOf = (start: Partial<Server> = {}, store: Readonly<Record<string, string>> = {}) => {
  const server: Server = {
    goal: PLAYING,
    today: TODAY,
    refuses: false,
    writes: '0 millis',
    reads: '0 millis',
    ...start,
  }
  const called: Array<string> = []
  const written = (tick: Pick<Tick, 'action' | 'day'>) => (goal: Goal) => {
    const replaced = dayNoteOf(server.goal, tick)
    server.goal = goal
    return Effect.succeed({ saved: goal, replaced })
  }
  const refused = (message: string) => Effect.fail(new Refused({ status: 400, message }))
  const { device, layer } = deviceOf({ store })
  const api = apiOf({
    Goals: () =>
      Effect.suspend(() =>
        Effect.delay(
          Effect.sync(() => ({
            today: server.today,
            goals: [viewOf(server.goal, { today: server.today })],
            metrics: METRICS,
            assistant: true,
            progression: false,
            season: null,
            screens: { kind: 'read' as const, screens: [] },
            at: 0,
          })),
          server.reads
        )
      ),
    TickAction: ({ id: _id, ...tick }) =>
      Effect.suspend(() => {
        called.push(tick.day)
        return Effect.delay(
          Effect.suspend(() =>
            server.refuses
              ? refused('Refusé.')
              : Result.match(
                  Result.flatMap(openOf(server.goal), (open) =>
                    withTick(open, tick, Date.parse(`${server.today}T11:00:00.000Z`))
                  ),
                  { onFailure: refused, onSuccess: written(tick) }
                )
          ),
          server.writes
        )
      }),
  })
  return {
    server,
    called,
    device,
    layer: Layer.mergeAll(api.pipe(Layer.provideMerge(TestHost.layer())), layer),
  }
}

// So much noted of a day, in place of what it had
const noted = (day: string, amount: number): Goal => ({
  ...PLAYING,
  ticks: [...Arr.filter(PLAYING.ticks, (tick) => tick.day !== day), { action: PLAY, day, amount }],
})
const amountOn = ({ goal }: Server, day: string) =>
  Option.getOrNull(
    Option.map(
      Arr.findFirst(goal.ticks, (tick) => tick.action === PLAY && tick.day === day),
      ({ amount }) => amount ?? null
    )
  )

const at = (clock: string) => Date.parse(`${clock}:00.000Z`)
const NOON = at(`${TODAY}T11:00`)
const EVENING = at(`${TODAY}T20:00`)
const minutesAfter = (start: number, minutes: number) => start + minutes * 60_000
const started = (start: number) => ({ [timerKey(PLAY)]: String(start) })

const button = (name: string) => HtmlLocator.role('button', { name })
const more = button('Autre durée ou minuteur')
const close = button('Fermer la saisie')
const turn = button('Tourner la page')
const field = (name: string) => HtmlLocator.role('textbox', { name })
const other = field('Autre durée (min)')
const forEve = field('Autre durée (min), mercredi 23 décembre')
const elsewhere = field('Dis-moi')
const state = Locator.className('dose-complete')
const timer = HtmlLocator.role('timer')

describe('an entry left open', () => {
  test.effect(
    'asks nothing while it is empty: it folds once today is noted, and follows the day',
    () => {
      const { server, layer } = serverOf()
      return Effect.gen(function* () {
        yield* TestClock.setTime(EVENING)
        const play = yield* HtmlPlay.make(Page, {})
        yield* play.click(more)
        yield* play.expect(other).toExist()
        // Noted from another device
        server.goal = noted(TODAY, 20)
        yield* TestClock.adjust('5 minutes')
        yield* play.expect(state).toExist()
        yield* play.expect(other).toBeAbsent()
        server.today = NEXT
        yield* TestClock.adjust('5 hours')
        yield* play.expect(other).toExist()
        yield* play.click(button('Fait (45 min)'))
        assert.strictEqual(amountOn(server, TODAY), 20)
        assert.strictEqual(amountOn(server, NEXT), 45)
      }).pipe(over(layer))
    }
  )

  test.effect('writes what is typed in the morning on that morning’s day', () => {
    const { called, server, layer } = serverOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* TestHost.setVisible(false)
      server.today = NEXT
      yield* TestClock.adjust('10 hours')
      yield* TestHost.setVisible(true)
      yield* play.type(other, '30')
      yield* play.click(button('Valider'))
      assert.deepStrictEqual(called, [NEXT])
    }).pipe(over(layer))
  })

  test.effect('writes what was typed the evening before on that evening’s day', () => {
    const { called, server, layer } = serverOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.type(other, '30')
      server.today = NEXT
      yield* TestClock.adjust('5 hours')
      yield* play.expect(field('Autre durée (min), jeudi 24 décembre')).toHaveValue('30')
      yield* play.click(button('Valider'))
      assert.deepStrictEqual(called, [TODAY])
    }).pipe(over(layer))
  })
})

describe('a timer', () => {
  const START = at(`${TODAY}T09:00`)

  for (const { name, after, away } of [
    { name: 'its page left before it is answered', after: '100 millis', away: '10 minutes' },
    {
      name: 'its page left before the goals are read again',
      after: '300 millis',
      away: '10 minutes',
    },
    { name: 'the next page drawn before it is answered', after: '100 millis', away: '0 millis' },
  ] as const) {
    test.effect(`stopped, never goes on, ${name}`, () => {
      const { called, server, device, layer } = serverOf({}, started(START))
      return Effect.gen(function* () {
        yield* TestClock.setTime(minutesAfter(START, 20))
        const play = yield* HtmlPlay.make(Page, {})
        server.writes = '200 millis'
        server.reads = '800 millis'
        yield* play.click(button('Terminer'))
        yield* TestClock.adjust(after)
        yield* play.click(turn)
        yield* TestClock.adjust(away)
        yield* play.click(turn)
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(timer).toBeAbsent()
        yield* play.expect(state).toHaveText('Sauvé · 20 minLa journée compte.')
        assert.isFalse(device.store.has(timerKey(PLAY)))
        assert.lengthOf(called, 1)
      }).pipe(over(layer))
    })
  }

  test.effect('goes on in a browser that keeps nothing, its minutes written the same', () => {
    const { server, layer } = serverOf()
    const forgetful = Layer.effect(
      Device,
      Effect.map(Device, (device) => ({ ...device, write: () => Effect.void }))
    )
    return Effect.gen(function* () {
      yield* TestClock.setTime(START)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.click(button('Démarrer le minuteur'))
      yield* TestClock.adjust('20 minutes')
      yield* play.expect(timer).toHaveText('20:00')
      yield* play.click(button('Terminer'))
      assert.strictEqual(amountOn(server, TODAY), 20)
    }).pipe(over(forgetful.pipe(Layer.provideMerge(layer))))
  })

  test.effect('stopped, says its minutes until the goals are read again', () => {
    const { server, layer } = serverOf({}, started(START))
    return Effect.gen(function* () {
      yield* TestClock.setTime(minutesAfter(START, 20))
      const play = yield* HtmlPlay.make(Page, {})
      server.reads = '2 seconds'
      yield* play.click(button('Terminer'))
      yield* TestClock.adjust('1 second')
      yield* play.expect(state).toHaveText('Sauvé · 20 minLa journée compte.')
    }).pipe(over(layer))
  })

  test.effect('goes on in its tab when a duration is typed in another', () => {
    const { device, server, layer } = serverOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(START)
      const second = yield* HtmlPlay.make(Page, {})
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.click(button('Démarrer le minuteur'))
      yield* second.click(more)
      yield* second.type(other, '30')
      yield* second.click(button('Valider'))
      assert.strictEqual(amountOn(server, TODAY), 30)
      assert.isTrue(device.store.has(timerKey(PLAY)))
    }).pipe(over(layer))
  })

  test.effect('goes on in its tab when « … » is closed in another', () => {
    const { device, layer } = serverOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(START)
      const second = yield* HtmlPlay.make(Page, {})
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.click(button('Démarrer le minuteur'))
      yield* TestClock.adjust('20 minutes')
      yield* second.click(more)
      yield* second.click(more)
      assert.isTrue(device.store.has(timerKey(PLAY)))
      yield* play.click(turn)
      yield* play.click(turn)
      yield* play.expect(timer).toHaveText('20:00')
    }).pipe(over(layer))
  })

  test.effect('leaves its minutes in the field until they are written, whatever is tapped', () => {
    // From half past eleven to half past midnight
    const start = at(`${EVE}T22:30`)
    const { server, layer } = serverOf({ writes: '1 second', refuses: true }, started(start))
    return Effect.gen(function* () {
      yield* TestClock.setTime(minutesAfter(start, 60))
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Terminer'))
      // Held, its field with it: an answer never erases what was typed meanwhile
      yield* play.expect(forEve).toHaveAttribute('readonly', '')
      yield* play.expect(more).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(more)
      yield* TestClock.adjust('1 second')
      yield* play.expect(forEve).toHaveValue('60')
      yield* play.expect(forEve).toHaveAttribute('readonly', false)
      server.refuses = false
      yield* play.click(button('Valider'))
      yield* TestClock.adjust('1 second')
      yield* play.expect(forEve).toBeAbsent()
      assert.strictEqual(amountOn(server, EVE), 60)
    }).pipe(over(layer))
  })
})

describe('a question under a day already noted', () => {
  test.effect(
    'keeps the minutes refused once today is taken back, to put them in its place',
    () => {
      const start = at(`${TODAY}T09:00`)
      const { server, device, layer } = serverOf(
        { goal: noted(TODAY, 45), refuses: true },
        started(start)
      )
      return Effect.gen(function* () {
        yield* TestClock.setTime(minutesAfter(start, 20))
        const play = yield* HtmlPlay.make(Page, {})
        yield* play.click(button('Terminer'))
        yield* play.expect(state).toExist()
        yield* play.expect(other).toHaveValue('20')
        server.refuses = false
        yield* play.click(button('Annuler'))
        yield* play.expect(state).toBeAbsent()
        yield* play.expect(other).toHaveValue('20')
        assert.isTrue(device.store.has(timerKey(PLAY)))
        yield* play.click(button('Valider'))
        assert.strictEqual(amountOn(server, TODAY), 20)
        assert.isFalse(device.store.has(timerKey(PLAY)))
      }).pipe(over(layer))
    }
  )

  // A timer forgotten the evening before: how long it was is asked at noon
  const forgotten = started(at(`${EVE}T19:00`))

  test.effect('about another day, stays once today is taken back', () => {
    const { server, layer } = serverOf({ goal: noted(TODAY, 45) }, forgotten)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Terminer'))
      yield* play.type(forEve, '50')
      yield* play.click(button('Annuler'))
      yield* play.expect(state).toBeAbsent()
      yield* play.expect(forEve).toHaveValue('50')
      assert.isNull(amountOn(server, TODAY))
    }).pipe(over(layer))
  })

  test.effect('is closed by its cross, what is noted staying', () => {
    const { called, layer } = serverOf({ goal: noted(TODAY, 45) }, forgotten)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.expect(close).toBeAbsent()
      yield* play.click(button('Terminer'))
      yield* play.expect(forEve).toExist()
      yield* play.expect(more).toBeAbsent()
      yield* play.click(close)
      yield* play.expect(forEve).toBeAbsent()
      yield* play.expect(close).toBeAbsent()
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      assert.lengthOf(called, 0)
    }).pipe(over(layer))
  })

  test.effect('written late, leaves the focus where it went meanwhile', () => {
    const { server, layer } = serverOf({ goal: noted(TODAY, 45) }, forgotten)
    return Effect.gen(function* () {
      yield* TestClock.setTime(NOON)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(button('Terminer'))
      yield* play.type(forEve, '50')
      server.writes = '1 second'
      yield* play.click(button('Valider'))
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* play.expect(close).toHaveAttribute('aria-disabled', 'true')
      yield* play.focus(elsewhere)
      yield* TestClock.adjust('1 second')
      yield* play.expect(forEve).toBeAbsent()
      yield* play.expect(elsewhere).toBeFocused()
    }).pipe(over(layer))
  })
})

test.effect('a write refused late leaves the focus where it went meanwhile', () => {
  const { layer } = serverOf({ writes: '1 second', refuses: true })
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Page, {})
    yield* play.click(button('Court (10 min)'))
    yield* play.focus(elsewhere)
    yield* TestClock.adjust('1 second')
    yield* play.expect(HtmlLocator.role('alert')).toHaveText('Refusé.')
    yield* play.expect(elsewhere).toBeFocused()
  }).pipe(over(layer))
})
