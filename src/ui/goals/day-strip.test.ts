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
import { weeksOf } from '../../goals/adherence.ts'
import type { Goal } from '../../goals/goal.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { apiOf } from '../testing.ts'

import { DayStrip } from './day-strip.ts'
import { GOAL, goalsTrackerOf, PIANO, PLAY, PLAYING, READ, READING } from './testing.ts'

// The last seven days of an action, from Friday 18 to Thursday 24 December 2026, put right one by one
// over a goal kept by the core's own functions

// A page of one action's strip, its goal read again after each write
const Page = Html.component({
  name: 'StripPage',
  props: Schema.Struct({
    // Which action of the goal
    at: Schema.Int,
    // Another first day than its own
    since: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const view = Option.getOrUndefined(AsyncResult.value(h.queries.goals))
    const goal = view?.goals[0]
    const row = goal?.followed?.adherence.actions[h.props.at]
    return h.div.children(
      view !== undefined &&
        goal !== undefined &&
        row !== undefined &&
        DayStrip(h, {
          props: {
            goal: goal.id,
            action: row.action.id,
            days: weeksOf(row.action.per_week, row.days).at(-1)?.days ?? [],
            today: view.today,
            since: row.action.check === null ? (h.props.since ?? row.since) : null,
          },
        })
    )
  },
})

type Calls = NonNullable<Parameters<typeof apiOf>[0]>

const stripOf = (goal: Goal, calls: Calls = {}) => {
  const tracker = goalsTrackerOf([goal])
  return {
    tracker,
    layer: apiOf({ ...tracker.calls, ...calls }).pipe(Layer.provideMerge(TestHost.layer())),
  }
}

const PROPS = { at: 0, since: null }

// Its target raised from 40 to 45 min on Monday 21
const RAISED: Goal = {
  ...PLAYING,
  method: PLAYING.method && {
    ...PLAYING.method,
    actions: Arr.map(PLAYING.method.actions, (action) => ({ ...action, from: '2026-12-21' })),
    former: Arr.map(PLAYING.method.actions, (action) => ({
      ...action,
      dose: { unit: 'min', target: 40, short: 10, step: 5 },
      until: '2026-12-20',
    })),
  },
}

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const panel = (date: string) => HtmlLocator.role('group', { name: `Saisie du ${date}` })
const close = button('Fermer la saisie')
const other = HtmlLocator.role('textbox', { name: 'Autre durée (min)' })
const note = Locator.className('dose-text')
const alert = HtmlLocator.role('alert')
const said = HtmlLocator.role('status')
const cells = HtmlLocator.role('listitem')
const missedDay = (state: string) => button(`mercredi 23 décembre, ${state}`)

describe('the seven days of an action', () => {
  test.effect('names each day with what it was, today marked, and opens none of them', () => {
    const { layer } = stripOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.expect(HtmlLocator.role('list', { name: 'Du 18 au 24 décembre' })).toExist()
      yield* play.expect(cells).toHaveCount(7)
      for (const [name, open] of [
        ['vendredi 18 décembre, pas prévu', 'false'],
        ['samedi 19 décembre, pas prévu', 'false'],
        ['dimanche 20 décembre, pas tenu', 'false'],
        ['lundi 21 décembre, tenu', 'false'],
        ['mardi 22 décembre, sauvé', 'false'],
        ['mercredi 23 décembre, pas tenu', 'false'],
        ['jeudi 24 décembre, à faire', 'false'],
      ] as const) {
        yield* play.expect(button(name)).toHaveAttribute('aria-expanded', open)
      }
      yield* play
        .expect(Locator.inside(Locator.attr('aria-current', 'date'), button(/jeudi 24/u)))
        .toExist()
      yield* play.expect(HtmlLocator.role('group')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('puts a forgotten day right with its whole dose, and says it once', () => {
    const { layer, tracker } = stripOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(missedDay('pas tenu'))
      yield* play.expect(panel('23 décembre')).toExist()
      yield* play.expect(missedDay('pas tenu')).toHaveAttribute('aria-expanded', 'true')
      yield* play.expect(close).toBeFocused()
      yield* play.expect(note).toHaveText('Aucune durée notée ce jour-là.')
      yield* play.expect(other).toHaveValue('')
      yield* play.expect(button('Retirer cette saisie')).toBeAbsent()
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(panel('23 décembre')).toBeAbsent()
      yield* play.expect(missedDay('tenu')).toBeFocused()
      yield* play.expect(said).toHaveText('23 décembre. Fait. 45 min')
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-23', done: true, amount: 45 }],
      ])
    }).pipe(over(layer))
  })

  test.effect('writes over what was noted, or takes it away', () => {
    const { layer, tracker } = stripOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(button('mardi 22 décembre, sauvé'))
      yield* play.expect(note).toHaveText('10 min déjà notées. La nouvelle durée les remplacera.')
      yield* play.expect(other).toHaveValue('10')
      yield* play.type(other, '6,5')
      yield* play.submit(Locator.className('dose-pair'))
      yield* play.expect(said).toHaveText('22 décembre. Sous le minimum. 6,5 min')
      yield* play.click(button('mardi 22 décembre, pas tenu'))
      yield* play.expect(note).toHaveText('6,5 min déjà notées. La nouvelle durée les remplacera.')
      yield* play.click(button('Retirer cette saisie'))
      yield* play.expect(said).toHaveText('22 décembre. Saisie retirée.')
      yield* play.click(button('mardi 22 décembre, pas tenu'))
      yield* play.expect(note).toHaveText('Aucune durée notée ce jour-là.')
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-22', done: true, amount: 6.5 }],
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-22', done: false }],
      ])
    }).pipe(over(layer))
  })

  test.effect('refuses what is no amount and keeps it as it was typed', () => {
    const { layer, tracker } = stripOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(missedDay('pas tenu'))
      yield* play.click(button('Noter'))
      const refused = 'Autre durée : un nombre, 100 000 au plus.'
      yield* play.expect(Locator.inside(panel('23 décembre'), alert)).toHaveText(refused)
      yield* play.type(other, 'beaucoup')
      yield* play.click(button('Noter'))
      yield* play.expect(alert).toHaveText(refused)
      yield* play.expect(other).toHaveValue('beaucoup')
      assert.lengthOf(tracker.called, 0)
    }).pipe(over(layer))
  })

  test.effect('opens one day at a time, and closes it with × or a second tap', () => {
    const { layer } = stripOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(button('mardi 22 décembre, sauvé'))
      yield* play.type(other, '30')
      yield* play.click(missedDay('pas tenu'))
      yield* play.expect(HtmlLocator.role('group')).toHaveCount(1)
      yield* play.expect(other).toHaveValue('')
      yield* play.click(close)
      yield* play.expect(panel('23 décembre')).toBeAbsent()
      yield* play.expect(missedDay('pas tenu')).toBeFocused()
      yield* play.click(missedDay('pas tenu'))
      yield* play.click(missedDay('pas tenu'))
      yield* play.expect(panel('23 décembre')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('asks of a day what was asked then, not what is asked today', () => {
    const { layer, tracker } = stripOf(RAISED)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(button('dimanche 20 décembre, pas tenu'))
      yield* play.click(button('Fait (40 min)'))
      yield* play.expect(button('dimanche 20 décembre, tenu')).toExist()
      yield* play.click(button('jeudi 24 décembre, à faire'))
      yield* play.expect(button('Fait (45 min)')).toExist()
      assert.lengthOf(tracker.called, 1)
    }).pipe(over(layer))
  })

  test.effect('ticks a day at once when its action has no dose', () => {
    const { layer, tracker } = stripOf(READING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      const sunday = (state: string) => button(`dimanche 20 décembre, ${state}`)
      yield* play.expect(sunday('pas tenu')).toHaveAttribute('aria-expanded', false)
      yield* play.click(sunday('pas tenu'))
      yield* play.expect(sunday('tenu')).toExist()
      yield* play.expect(said).toHaveText('20 décembre. Fait.')
      yield* play.expect(HtmlLocator.role('group')).toBeAbsent()
      yield* play.click(sunday('tenu'))
      yield* play.expect(sunday('pas tenu')).toExist()
      yield* play.expect(said).toHaveText('20 décembre. Coche retirée.')
      assert.deepStrictEqual(tracker.called, [
        ['TickAction', { id: GOAL, action: READ, day: '2026-12-20', done: true }],
        ['TickAction', { id: GOAL, action: READ, day: '2026-12-20', done: false }],
      ])
    }).pipe(over(layer))
  })

  test.effect('only says the days the watch reads, and those before the action', () => {
    return Effect.gen(function* () {
      const watched = yield* HtmlPlay.make(Page, { ...PROPS, at: 2 }).pipe(
        over(stripOf(READING).layer)
      )
      yield* watched.expect(cells).toHaveCount(7)
      yield* watched.expect(HtmlLocator.role('button')).toBeAbsent()
      yield* watched.expect(Locator.text('lundi 21 décembre, pas de données')).toExist()

      const late = yield* HtmlPlay.make(Page, { ...PROPS, since: '2026-12-22' }).pipe(
        over(stripOf(PLAYING).layer)
      )
      yield* late.expect(cells).toHaveCount(7)
      yield* late.expect(HtmlLocator.role('button')).toHaveCount(3)
      yield* late.expect(Locator.text('lundi 21 décembre, tenu')).toExist()
    })
  })

  test.effect('closes a day its action can no longer note, begun again since', () => {
    const { layer } = stripOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(missedDay('pas tenu'))
      yield* play.expect(panel('23 décembre')).toExist()
      play.root.setProps({ ...PROPS, since: '2026-12-24' })
      yield* play.expect(HtmlLocator.role('button')).toHaveCount(1)
      yield* play.expect(panel('23 décembre')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says a refusal in the panel, or under the row with its day', () => {
    const refuse = {
      TickAction: () => Effect.fail(new Refused({ status: 400, message: 'Pas ce jour-là.' })),
    }
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS).pipe(over(stripOf(PLAYING, refuse).layer))
      yield* play.click(missedDay('pas tenu'))
      yield* play.type(other, '20')
      yield* play.click(button('Noter'))
      yield* play.expect(Locator.inside(panel('23 décembre'), alert)).toHaveText('Pas ce jour-là.')
      yield* play.expect(other).toHaveValue('20')
      yield* play.expect(said).toHaveText('')

      const plain = yield* HtmlPlay.make(Page, PROPS).pipe(over(stripOf(READING, refuse).layer))
      yield* plain.click(button('dimanche 20 décembre, pas tenu'))
      yield* plain.expect(alert).toHaveText('20 décembre. Pas ce jour-là.')
      yield* plain.expect(button('dimanche 20 décembre, pas tenu')).toExist()
    })
  })

  test.effect('says under the row a refusal whose panel was left, until another day opens', () => {
    const { layer } = stripOf(PLAYING, {
      TickAction: () =>
        Effect.fail(new Refused({ status: 400, message: 'Refusé.' })).pipe(
          Effect.delay('1 second')
        ),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(missedDay('pas tenu'))
      yield* play.click(button('Fait (45 min)'))
      yield* play.click(button('mardi 22 décembre, sauvé'))
      yield* TestClock.adjust('1 second')
      yield* play.expect(alert).toHaveText('23 décembre. Refusé.')
      yield* play.expect(Locator.inside(panel('22 décembre'), alert)).toBeAbsent()
      yield* play.click(button('lundi 21 décembre, tenu'))
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('says which day is being written, the others waiting', () => {
    const { tracker } = stripOf(READING)
    const slow = stripOf(READING, {
      ...tracker.calls,
      TickAction: (payload) =>
        Effect.andThen(Effect.sleep('1 second'), tracker.calls.TickAction(payload)),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      const busy = Locator.attr('aria-busy', 'true')
      const sunday = (state: string) => button(`dimanche 20 décembre, ${state}`)
      const monday = button('lundi 21 décembre, tenu')
      yield* play.click(sunday('pas tenu'))
      yield* play.expect(Locator.inside(busy, sunday('pas tenu'))).toExist()
      yield* play.expect(busy).toHaveCount(1)
      yield* play.expect(monday).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(monday)
      yield* TestClock.adjust('1 second')
      yield* play.expect(sunday('tenu')).toExist()
      yield* play.expect(busy).toBeAbsent()
      yield* play.expect(monday).toHaveAttribute('aria-disabled', false)
      assert.lengthOf(tracker.called, 1)
    }).pipe(over(slow.layer))
  })

  test.effect('sends one write at a time, and leaves the focus where it went meanwhile', () => {
    const { tracker } = stripOf(PLAYING)
    const slow = stripOf(PLAYING, {
      ...tracker.calls,
      TickAction: (payload) =>
        Effect.andThen(Effect.sleep('1 second'), tracker.calls.TickAction(payload)),
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, PROPS)
      yield* play.click(missedDay('pas tenu'))
      yield* play.click(button('Fait (45 min)'))
      yield* play.expect(button('Court (10 min)')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Court (10 min)'))
      // Its panel goes with the answer, and what would be typed in it meanwhile
      yield* play.expect(other).toHaveAttribute('readonly', '')
      // Another day opened while the first is written
      yield* play.click(button('mardi 22 décembre, sauvé'))
      yield* play.expect(close).toBeFocused()
      yield* play.expect(other).toHaveAttribute('readonly', false)
      yield* TestClock.adjust('1 second')
      yield* play.expect(missedDay('tenu')).toExist()
      yield* play.expect(said).toHaveText('23 décembre. Fait. 45 min')
      yield* play.expect(panel('22 décembre')).toExist()
      yield* play.expect(close).toBeFocused()
      assert.deepStrictEqual(
        Arr.map(tracker.called, ([tag]) => tag),
        ['TickAction']
      )
    }).pipe(over(slow.layer))
  })
})
