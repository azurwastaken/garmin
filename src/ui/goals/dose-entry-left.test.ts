// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Result, Schema } from 'effect'
import type { Duration } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { TestClock } from 'effect/testing'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import { dayNoteOf, METRICS, openOf, withTick } from '../../goals/goal.ts'
import type { Goal, Tick } from '../../goals/goal.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { DoseEntry } from './dose-entry.ts'
import { PIANO, PLAY, PLAYING, TODAY, viewOf } from './testing.ts'

// The entry of a dose left open for a night, its day noted from another device meanwhile, and an answer
// that comes late: « Jouer », 45 minutes and 10 on a bad day

const EVE = '2026-12-23'
const NEXT = '2026-12-25'

// The entry of a page, a field of another part beside it
const Page = Html.component({
  name: 'LeftPage',
  props: Schema.Struct({}),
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
      h.input.attrs({ type: 'text', 'aria-label': 'Dis-moi' }),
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
            dose: {
              asked: day.dose,
              amount: day.amount,
              state: day.state,
              since: row.since,
              ease: null,
              at: 0,
            },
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
  // It reads nothing to whoever asks
  cut: boolean
  // How long a write takes
  writes: Duration.Input
}

const serverOf = (start: Partial<Server> = {}) => {
  const server: Server = {
    goal: PLAYING,
    today: TODAY,
    refuses: false,
    cut: false,
    writes: '0 millis',
    ...start,
  }
  const called: Array<string> = []
  const written = (tick: Pick<Tick, 'action' | 'day'>) => (goal: Goal) => {
    const replaced = dayNoteOf(server.goal, tick)
    server.goal = goal
    return Effect.succeed({ saved: goal, replaced })
  }
  const refused = (message: string) => Effect.fail(new Refused({ status: 400, message }))
  const api = apiOf({
    Goals: () =>
      Effect.suspend(() =>
        server.cut
          ? refused('Coupé.')
          : Effect.succeed({
              at: 0,
              today: server.today,
              goals: [viewOf(server.goal, { today: server.today })],
              metrics: METRICS,
              assistant: true,
              about: false,
              progression: false,
              season: null,
              screens: { kind: 'read' as const, screens: [] },
            })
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
    layer: Layer.mergeAll(api.pipe(Layer.provideMerge(TestHost.layer())), deviceOf().layer),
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
const EVENING = at(`${TODAY}T20:00`)

const button = (name: string) => HtmlLocator.role('button', { name })
const more = button('Autre durée ou minuteur')
const close = button('Fermer la saisie')
const field = (name: string) => HtmlLocator.role('textbox', { name })
const other = field('Autre durée (min)')
const forEve = field('Autre durée (min), mercredi 23 décembre')
const elsewhere = field('Dis-moi')
const state = Locator.className('dose-complete')
const said = HtmlLocator.role('status')
const alert = HtmlLocator.role('alert')
// From one tap to the next, when the two are not a double one
const aMoment = TestClock.adjust('400 millis')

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

  test.effect('still empty, is closed with what is taken back here', () => {
    const { server, layer } = serverOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      // Noted from another device
      server.goal = noted(TODAY, 20)
      yield* TestClock.adjust('5 minutes')
      yield* play.click(button('Annuler'))
      yield* play.expect(more).toHaveAttribute('aria-expanded', 'false')
      yield* play.expect(other).toBeAbsent()
    }).pipe(over(layer))
  })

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

  test.effect('erased and left, goes with the day drawn', () => {
    const { called, server, layer } = serverOf()
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.type(other, '30')
      yield* play.type(other, '')
      server.today = NEXT
      yield* TestClock.adjust('10 hours')
      yield* play.type(other, '20')
      yield* play.click(button('Valider'))
      assert.deepStrictEqual(called, [NEXT])
    }).pipe(over(layer))
  })

  test.effect('erased the morning after, asks nothing: « Fait » is for that morning', () => {
    const { server, layer } = serverOf()
    const forTheEvening = field('Autre durée (min), jeudi 24 décembre')
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.type(other, '30')
      // Noted from another device
      server.goal = noted(TODAY, 20)
      server.today = NEXT
      yield* TestClock.adjust('10 hours')
      yield* play.type(forTheEvening, '')
      yield* play.expect(forTheEvening).toExist()
      yield* play.click(button('Fait (45 min)'))
      assert.strictEqual(amountOn(server, NEXT), 45)
      assert.strictEqual(amountOn(server, TODAY), 20)
      yield* play.expect(forTheEvening).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('takes a button under a question for the day it asks about', () => {
    const { called, server, layer } = serverOf({ writes: '1 second' })
    const whole = button('Fait (45 min)')
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.type(other, '30')
      server.today = NEXT
      yield* TestClock.adjust('5 hours')
      yield* play.click(whole)
      yield* play.expect(whole).toBeFocused()
      // Today is not what is being written. All of it is held meanwhile: what is typed is never erased
      yield* play.expect(state).toBeAbsent()
      yield* play.expect(whole).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(more).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(button('Valider')).toHaveAttribute('aria-disabled', 'true')
      yield* play
        .expect(field('Autre durée (min), jeudi 24 décembre'))
        .toHaveAttribute('readonly', '')
      yield* aMoment
      yield* play.click(whole)
      yield* play.click(more)
      yield* play.click(button('Valider'))
      yield* TestClock.adjust('1 second')
      // The amount alone: what that day asked is not known here, its own mark says how it stands
      yield* play.expect(said).toHaveText('Jeudi 24 décembre. 45 min')
      yield* play.expect(said).toHaveAttribute('class', 'dose-hint')
      yield* play.expect(state).toBeAbsent()
      // « Valider » is gone with its question
      yield* play.expect(whole).toBeFocused()
      assert.deepStrictEqual(called, [TODAY])
      assert.strictEqual(amountOn(server, TODAY), 45)
    }).pipe(over(layer))
  })

  test.effect('answered for the day before, leaves the focus on what stays', () => {
    const { server, layer } = serverOf({ writes: '10 minutes' })
    const short = button('Court (10 min)')
    return Effect.gen(function* () {
      yield* TestClock.setTime(EVENING)
      const play = yield* HtmlPlay.make(Page, {})
      // Still empty, it goes with the day drawn
      yield* play.click(more)
      yield* play.click(short)
      server.today = NEXT
      yield* TestClock.adjust('5 minutes')
      // « Annuler » is gone with that day, its write still on its way
      yield* play.expect(button('Fait (45 min)')).toBeFocused()
      yield* play.focus(other)
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(said).toHaveText('Jeudi 24 décembre. 10 min')
      yield* play.expect(other).toBeFocused()

      yield* play.type(other, '30')
      server.today = '2026-12-26'
      yield* TestClock.adjust('5 minutes')
      yield* play.click(button('Valider'))
      yield* play.focus(short)
      yield* TestClock.adjust('10 minutes')
      yield* play.expect(said).toHaveText('Vendredi 25 décembre. 30 min')
      yield* play.expect(short).toBeFocused()
    }).pipe(over(layer))
  })
})

test.effect('the day after takes the place of a day left there, and of what was said of it', () => {
  const { server, layer } = serverOf({ refuses: true })
  const whole = button('Fait (45 min)')
  const short = button('Court (10 min)')
  return Effect.gen(function* () {
    yield* TestClock.setTime(EVENING)
    const play = yield* HtmlPlay.make(Page, {})
    yield* play.click(whole)
    yield* play.expect(alert).toHaveText('Refusé.')
    yield* play.focus(short)
    server.today = NEXT
    yield* TestClock.adjust('5 hours')
    yield* play.expect(alert).toBeAbsent()
    yield* play.expect(short).toBeFocused()
    server.refuses = false
    yield* play.click(whole)
    yield* play.expect(button('Annuler')).toBeFocused()
    server.today = '2026-12-26'
    yield* TestClock.adjust('24 hours')
    yield* play.expect(said).toHaveText('')
    yield* play.expect(whole).toBeFocused()
  }).pipe(over(layer))
})

describe('a question under a day already noted', () => {
  test.effect(
    'keeps the minutes refused once today is taken back, to put them in its place',
    () => {
      const { server, layer } = serverOf({ refuses: true })
      return Effect.gen(function* () {
        yield* TestClock.setTime(EVENING)
        const play = yield* HtmlPlay.make(Page, {})
        yield* play.click(more)
        yield* play.type(other, '20')
        yield* play.click(button('Valider'))
        yield* play.expect(alert).toHaveText('Refusé.')
        yield* play.expect(other).toBeFocused()
        // Noted from another device
        server.goal = noted(TODAY, 45)
        yield* TestClock.adjust('5 minutes')
        yield* play.expect(state).toExist()
        yield* play.expect(other).toHaveValue('20')
        server.refuses = false
        yield* play.click(button('Annuler'))
        yield* play.expect(state).toBeAbsent()
        yield* play.expect(other).toHaveValue('20')
        yield* aMoment
        yield* play.click(button('Valider'))
        assert.strictEqual(amountOn(server, TODAY), 20)
      }).pipe(over(layer))
    }
  )

  // 45 minutes typed on Wednesday evening and left there; on Thursday, as many noted from another device
  const leftOverNight = (server: Server) =>
    Effect.gen(function* () {
      yield* TestClock.setTime(at(`${EVE}T20:00`))
      const play = yield* HtmlPlay.make(Page, {})
      yield* play.click(more)
      yield* play.type(other, '45')
      server.today = TODAY
      server.goal = noted(TODAY, 45)
      yield* TestClock.adjust('5 hours')
      yield* play.expect(state).toHaveText('Fait · 45 minCible atteinte')
      yield* play.expect(forEve).toHaveValue('45')
      return play
    })

  test.effect('about another day, stays once today is taken back', () => {
    const { server, layer } = serverOf({ today: EVE })
    return Effect.gen(function* () {
      const play = yield* leftOverNight(server)
      yield* play.click(button('Annuler'))
      yield* play.expect(state).toBeAbsent()
      yield* play.expect(forEve).toHaveValue('45')
      assert.isNull(amountOn(server, TODAY))
    }).pipe(over(layer))
  })

  test.effect('is answered under today taken back, though that is not read again', () => {
    const { server, layer } = serverOf({ today: EVE })
    return Effect.gen(function* () {
      const play = yield* leftOverNight(server)
      server.cut = true
      yield* play.click(button('Annuler'))
      yield* play.expect(state).toBeAbsent()
      server.writes = '1 second'
      yield* aMoment
      yield* play.click(button('Valider'))
      // « Annuler » is gone with what it took back
      yield* play.expect(button('Fait (45 min)')).toBeFocused()
      yield* TestClock.adjust('1 second')
      yield* play.expect(forEve).toBeAbsent()
      yield* play.expect(button('Fait (45 min)')).toBeFocused()
      assert.strictEqual(amountOn(server, EVE), 45)
    }).pipe(over(layer))
  })

  test.effect('refused, stays for its own day, whatever today holds', () => {
    const { server, layer } = serverOf({ today: EVE })
    return Effect.gen(function* () {
      const play = yield* leftOverNight(server)
      server.refuses = true
      yield* play.click(button('Valider'))
      yield* play.expect(alert).toHaveText('Refusé.')
      yield* play.expect(forEve).toHaveValue('45')
      yield* play.expect(said).toHaveText('')
    }).pipe(over(layer))
  })

  test.effect('closed by its cross tapped twice, leaves what is noted', () => {
    const { called, server, layer } = serverOf({ today: EVE })
    return Effect.gen(function* () {
      const play = yield* leftOverNight(server)
      yield* play.click(close)
      yield* TestClock.adjust('399 millis')
      // « Annuler » came in the place of the cross
      yield* play.click(button('Annuler'))
      assert.lengthOf(called, 0)
      yield* TestClock.adjust('1 millis')
      yield* play.click(button('Annuler'))
      assert.deepStrictEqual(called, [TODAY])
    }).pipe(over(layer))
  })

  test.effect('keeps its field, its day and the focus while what is typed is erased', () => {
    const { server, layer } = serverOf({ today: EVE })
    return Effect.gen(function* () {
      const play = yield* leftOverNight(server)
      yield* play.focus(forEve)
      yield* play.type(forEve, '')
      yield* play.expect(forEve).toBeFocused()
      // Noted otherwise meanwhile, from another device
      server.goal = noted(TODAY, 20)
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(state).toHaveText('Sauvé · 20 minLa journée compte.')
      yield* play.expect(forEve).toBeFocused()
      yield* play.click(button('Annuler'))
      yield* play.expect(state).toBeAbsent()
      yield* play.type(forEve, '30')
      yield* aMoment
      yield* play.click(button('Valider'))
      assert.strictEqual(amountOn(server, EVE), 30)
      assert.isNull(amountOn(server, TODAY))
    }).pipe(over(layer))
  })

  test.effect('is closed by its cross, what is noted staying', () => {
    const { called, server, layer } = serverOf({ today: EVE })
    return Effect.gen(function* () {
      const play = yield* leftOverNight(server)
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
    const { server, layer } = serverOf({ today: EVE, writes: '1 second' })
    return Effect.gen(function* () {
      const play = yield* leftOverNight(server)
      yield* play.click(button('Valider'))
      yield* play.expect(button('Annuler')).toBeFocused()
      yield* play.expect(close).toHaveAttribute('aria-disabled', 'true')
      yield* play.focus(elsewhere)
      yield* TestClock.adjust('1 second')
      yield* play.expect(forEve).toBeAbsent()
      yield* play.expect(elsewhere).toBeFocused()
      assert.strictEqual(amountOn(server, EVE), 45)
    }).pipe(over(layer))
  })

  for (const { name, held } of [
    { name: 'its field', held: forEve },
    { name: 'its cross', held: close },
  ]) {
    test.effect(`written late, gives the focus left on ${name} to « Annuler »`, () => {
      const { server, layer } = serverOf({ today: EVE, writes: '1 second' })
      return Effect.gen(function* () {
        const play = yield* leftOverNight(server)
        yield* play.click(button('Valider'))
        yield* play.focus(held)
        yield* TestClock.adjust('1 second')
        yield* play.expect(held).toBeAbsent()
        yield* play.expect(button('Annuler')).toBeFocused()
      }).pipe(over(layer))
    })
  }
})

test.effect('a write refused late leaves the focus where it went meanwhile', () => {
  const { layer } = serverOf({ writes: '1 second', refuses: true })
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Page, {})
    yield* play.click(button('Court (10 min)'))
    yield* play.focus(elsewhere)
    yield* TestClock.adjust('1 second')
    yield* play.expect(alert).toHaveText('Refusé.')
    yield* play.expect(elsewhere).toBeFocused()
  }).pipe(over(layer))
})
