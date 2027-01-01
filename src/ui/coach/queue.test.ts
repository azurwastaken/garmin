// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { DayView } from '../../day/day.ts'
import { DAY, dayInput } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { addDays } from '../../days.ts'
import type { Home } from '../../features.ts'
import { PIANO, playing } from '../../goals/testing.ts'
import { messageOf } from '../../proactive/words.ts'
import { dashboardOf } from '../day/testing.ts'
import { HomePage } from '../pages/home-page.ts'
import { deviceOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

// The coach's messages over the home page: one at a time, each closed once, a change applied by its own
// button alone

const MORROW = addDays(DAY, 1)
const evening = messageOf({ reason: 'evening', day: DAY, actions: ['Jouer'] }, 'drafts')
const goal = messageOf(
  { reason: 'priority', goal: PIANO, action: playing(), rate: { done: 3, due: 5 }, left: 2 },
  'drafts'
)
const red = {
  reason: 'morning',
  light: 'red',
  day: DAY,
  session: { id: 31, kind: 'quality', minutes: 50, name: 'Seuil' },
  move_to: MORROW,
} as const
const draft = messageOf(red, 'drafts')
const session = messageOf(red, 'nudge')

// A server holding these messages: closed, one is there no more. `called`: each close and each move
const serverOf = (
  coach: DayView['coach'],
  options: { readonly home?: Home; readonly refuses?: string } = {}
) => {
  const called: Array<unknown> = []
  const { home = 'board', refuses } = options
  let left = coach
  const answer = (call: unknown, done: () => void) =>
    Effect.suspend(() => {
      called.push(call)
      if (refuses !== undefined) {
        return Effect.fail(new Refused({ status: 400, message: refuses }))
      }
      done()
      return Effect.void
    }).pipe(Effect.delay('1 second'))
  const layer = Layer.mergeAll(
    apiOf({
      Settings: () => Effect.succeed({ theme: 'classic', home, features: ['today', 'goals'] }),
      Day: () => Effect.sync(() => ({ ...dayViewOf(dayInput({ clock: '19:00' })), coach: left })),
      Dashboard: () => Effect.sync(dashboardOf),
      CloseMessage: (closed) =>
        answer(closed, () => {
          left = Arr.filter(left, ({ reason }) => reason !== closed.reason)
        }),
      MoveWorkout: (move) => answer(move, () => {}),
    }),
    deviceOf().layer
  ).pipe(Layer.provideMerge(TestHost.layer()))
  const nowHas = (next: DayView['coach']) => {
    left = next
  }
  return { called, layer, nowHas }
}

const card = Locator.className('coach-message')
const button = (name: string) => HtmlLocator.role('button', { name })
const title = (name: string) =>
  Locator.inside(card, HtmlLocator.role('heading', { name, level: 2 }))
const cross = button('Fermer ce message')
const CLOSED = Locator.text('Message fermé.')
const DONE = Locator.text('Tu as confirmé le brouillon du coach.')
const TEXT = Locator.text('Il te reste «\u00A0Jouer\u00A0» à cocher aujourd’hui.')
const opened = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(HomePage, {})
  yield* TestClock.adjust('1 second')
  return play
})

describe('the coach’s messages', () => {
  test.effect.each(['board', 'dial', 'thread'] as const)(
    'are said one at a time, and closed once: %s',
    (home) => {
      const { called, layer } = serverOf([draft, evening], { home })
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(card).toHaveCount(1)
        yield* play.expect(title('Brouillon du coach')).toExist()
        yield* play.expect(Locator.text('Coach · 1 sur 2')).toExist()
        yield* play.click(cross)
        yield* play.click(cross)
        yield* play.expect(cross).toHaveAttribute('aria-disabled', 'true')
        yield* TestClock.adjust('2 seconds')
        assert.deepStrictEqual(called, [{ reason: 'morning' }])
        // The next one takes the focus, by its title
        yield* play.expect(card).toHaveCount(1)
        yield* play.expect(title('Bilan du soir')).toBeFocused()
        yield* play.expect(TEXT).toExist()
        yield* play.expect(CLOSED).toBeAbsent()

        yield* play.click(button('Fermer'))
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(card).toBeAbsent()
        yield* play.expect(CLOSED).toExist()
      }).pipe(over(layer))
    }
  )

  test.effect(
    'move a session by their own button alone, once, and say it over the next one',
    () => {
      const { called, layer } = serverOf([draft, goal, evening])
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(Locator.text('La séance ne change qu’après ta confirmation.')).toExist()
        yield* play.expect(button('Garder aujourd’hui')).toExist()
        assert.deepStrictEqual(called, [])
        yield* play.click(button('Confirmer mardi'))
        yield* play.click(button('Confirmer mardi'))
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(Locator.text('Séance déplacée · mardi 8 décembre')).toBeFocused()
        yield* play.expect(DONE).toExist()
        yield* TestClock.adjust('2 seconds')
        assert.deepStrictEqual(called, [
          { schedule_id: 31, name: 'Seuil', from: DAY, to: MORROW },
          { reason: 'morning' },
        ])
        // The next one right under it, which is no message itself; closed, it takes both away
        yield* play.expect(card).toHaveCount(1)
        yield* play.expect(title('Objectif de la semaine')).toExist()
        yield* play.click(cross)
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(DONE).toBeAbsent()
        yield* play.expect(title('Bilan du soir')).toBeFocused()
      }).pipe(over(layer))
    }
  )

  test.effect('take away what was done with the last of them', () => {
    const { layer } = serverOf([draft, evening])
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Confirmer mardi'))
      yield* TestClock.adjust('4 seconds')
      yield* play.expect(DONE).toExist()
      yield* play.click(cross)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(DONE).toBeAbsent()
      yield* play.expect(card).toBeAbsent()
      yield* play.expect(CLOSED).toExist()
    }).pipe(over(layer))
  })

  test.effect('say a refusal under the message it is of, which can be tried again', () => {
    const refuses = 'La séance a changé de jour.'
    const { called, layer, nowHas } = serverOf([draft], { refuses })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Confirmer mardi'))
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(HtmlLocator.role('alert')).toHaveText(refuses)
      yield* play.expect(button('Confirmer mardi')).toBeFocused()
      yield* play.click(button('Confirmer mardi'))
      yield* TestClock.adjust('2 seconds')
      const move = { schedule_id: 31, name: 'Seuil', from: DAY, to: MORROW }
      assert.deepStrictEqual(called, [move, move])
      yield* play.click(cross)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(HtmlLocator.role('alert')).toHaveText(refuses)
      assert.deepStrictEqual(called[2], { reason: 'morning' })
      // Five minutes later the evening's has come in its place
      nowHas([evening])
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(title('Bilan du soir')).toExist()
      yield* play.expect(HtmlLocator.role('alert')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect.each([
    { message: evening, link: 'Ouvrir le bilan' },
    { message: goal, link: 'Voir mon objectif' },
    { message: session, link: 'Revoir la séance' },
  ])('close behind the page they lead to, without a word: $link', ({ message, link }) => {
    const { called, layer } = serverOf([message])
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(HtmlLocator.role('link', { name: link }))
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(card).toBeAbsent()
      yield* play.expect(CLOSED).toBeAbsent()
      assert.deepStrictEqual(called, [{ reason: message.reason }])
    }).pipe(over(layer))
  })

  test.effect('come while the page is open, after the last one was closed too', () => {
    const { layer, nowHas } = serverOf([])
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(card).toBeAbsent()
      nowHas([draft])
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(title('Brouillon du coach')).toExist()
      yield* play.click(cross)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(CLOSED).toExist()
      nowHas([evening])
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(title('Bilan du soir')).toExist()
      yield* play.expect(CLOSED).toBeAbsent()
    }).pipe(over(layer))
  })
})
