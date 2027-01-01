// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { Refused } from '../../api/rpcs.ts'
import type { DayView } from '../../day/day.ts'
import { DAY, dayInput, readings, session as plannedSession } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { addDays } from '../../days.ts'
import type { Home, Theme } from '../../features.ts'
import { PIANO, playing } from '../../goals/testing.ts'
import type { MorningInputs } from '../../morning/morning.ts'
import { messageOf } from '../../proactive/words.ts'
import { dashboardOf } from '../day/testing.ts'
import { PATHS } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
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
  alone: true,
} as const
const draft = messageOf(red, 'drafts')
// The evening of the day it is of, its session in the calendar; `kept`: once its owner keeps it today
const redDay = (kept: number | null) =>
  dayViewOf({
    ...dayInput({
      clock: '19:00',
      readings: readings({ hrv: 31, resting_hr: 62 }),
      planned: [plannedSession('Seuil', { steps: '3× [interval 10:00 HR zone 4]', minutes: 50 })],
    }),
    kept,
  })
// Its two sessions at noon, and the draft of the first one
const RUN = { ...plannedSession('Sortie longue', { minutes: 75 }), id: 11 }
const LIFT = { ...plannedSession('Renfo B', { sport: 'strength_training', minutes: 35 }), id: 12 }
const noonWith = (planned: MorningInputs['planned'], kept: number | null = null) =>
  dayViewOf({
    ...dayInput({
      clock: '12:30',
      readings: readings({ hrv: 31, resting_hr: 62 }),
      morning: { planned },
    }),
    kept,
  })
const ofTwo = messageOf(
  {
    ...red,
    session: { id: 11, kind: 'long', minutes: 75, name: 'Sortie longue' },
    alone: false,
  },
  'drafts'
)
const session = messageOf(red, 'nudge')

// A server holding these messages: closed, one is there no more, and the day is the one `after`. `called`:
// each close and each move. Its answer can be interrupted, which the page's own call cannot: a test that
// fails then ends at once
const serverOf = (
  coach: DayView['coach'],
  options: {
    readonly home?: Home
    readonly theme?: Theme
    readonly day?: DayView
    readonly after?: DayView
    readonly refuses?: string
  } = {}
) => {
  const called: Array<unknown> = []
  const { home = 'board', theme = 'classic', refuses } = options
  const { day = dayViewOf(dayInput({ clock: '19:00' })), after = day } = options
  let left = coach
  const answer = (call: unknown, done: () => void) =>
    Effect.suspend(() => {
      called.push(call)
      if (refuses !== undefined) {
        return Effect.fail(new Refused({ status: 400, message: refuses }))
      }
      done()
      return Effect.void
    }).pipe(Effect.delay('1 second'), Effect.interruptible)
  const layer = Layer.mergeAll(
    apiOf({
      Settings: () => Effect.succeed({ theme, home, features: ['today', 'goals'] }),
      Day: () => Effect.sync(() => ({ ...(left === coach ? day : after), coach: left })),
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

const queue = Locator.className('coach-queue')
const card = HtmlLocator.role('region', { name: 'Message du coach' })
const button = (name: string) => HtmlLocator.role('button', { name })
const title = (name: string) =>
  Locator.inside(card, HtmlLocator.role('heading', { name, level: 2 }))
const cross = button('Fermer ce message')
// The draft's two buttons, the first one leading
const CONFIRM = Locator.and(Locator.className('primary'), button('Confirmer mardi'))
const KEEP = button('Garder aujourd’hui')
// The line over the title, with its icon
const kicker = (line: string, icon: IconName) =>
  Locator.inside(Locator.text(line, { exact: true }), Locator.attr('d', PATHS[icon]))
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
        yield* play.expect(kicker('Coach · 1 sur 2', 'notebook-pen')).toExist()
        yield* play.expect(Locator.inside(cross, Locator.attr('d', PATHS.x))).toExist()
        yield* play.click(cross)
        yield* play.click(cross)
        yield* play.expect(cross).toHaveAttribute('aria-disabled', 'true')
        yield* TestClock.adjust('2 seconds')
        assert.deepStrictEqual(called, [{ reason: 'morning', keeps: 31 }])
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
        const change = Locator.className('coach-change')
        yield* play.expect(kicker('Coach · 1 sur 3', 'notebook-pen')).toExist()
        yield* play.expect(change).toHaveText('Seuil · 50 minMardi 8 décembre')
        yield* play.expect(Locator.text('La séance ne change qu’après ta confirmation.')).toExist()
        assert.deepStrictEqual(called, [])
        yield* play.click(CONFIRM)
        yield* play.click(CONFIRM)
        // All its buttons are held meanwhile, and the focus stays on the one pressed
        yield* play
          .expect(Locator.inside(card, Locator.attr('aria-disabled', 'true')))
          .toHaveCount(3)
        yield* play.expect(CONFIRM).toBeFocused()
        yield* TestClock.adjust('2 seconds')
        const moved = Locator.text('Séance déplacée · mardi 8 décembre')
        yield* play.expect(Locator.and(HtmlLocator.role('status'), moved)).toBeFocused()
        yield* TestClock.adjust('2 seconds')
        assert.deepStrictEqual(called, [
          { schedule_id: 31, name: 'Seuil', from: DAY, to: MORROW },
          { reason: 'morning' },
        ])
        // A plain card with these words alone, over the next one; closed, that one takes both away
        yield* play.expect(Locator.className('coach-message')).toHaveCount(1)
        yield* play
          .expect(queue)
          .toHaveText(
            /^Séance déplacée · mardi 8 décembreTu as confirmé le brouillon du coach\.Coach · 1 sur 2Obj/u
          )
        yield* play.click(cross)
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(DONE).toBeAbsent()
        yield* play.expect(title('Bilan du soir')).toBeFocused()
      }).pipe(over(layer))
    }
  )

  test.effect('leave the session where it is with the draft’s other button', () => {
    const { called, layer } = serverOf([draft, evening])
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(KEEP)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ reason: 'morning', keeps: 31 }])
      yield* play.expect(DONE).toBeAbsent()
      yield* play.expect(title('Bilan du soir')).toBeFocused()
    }).pipe(over(layer))
  })

  // Refuge's board is the one that lists a session without an hour
  test.effect.each(['board', 'dial', 'thread'] as const)(
    'say a move as advice, then the session as planned once it is kept: %s',
    (home) => {
      const { layer } = serverOf([draft], {
        home,
        theme: 'refuge',
        day: redDay(null),
        after: redDay(1),
      })
      const moved = Locator.text('déplacée')
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play.expect(Locator.text('Report conseillé · demain')).toHaveCount(1)
        yield* play.expect(moved).toBeAbsent()
        // Neither in the evening's sentence nor in the check-in
        yield* play.expect(Locator.text('Demain')).toBeAbsent()
        yield* play.click(KEEP)
        yield* TestClock.adjust('2 seconds')
        yield* play.expect(card).toBeAbsent()
        yield* play.expect(Locator.text('Report conseillé')).toBeAbsent()
        yield* play.expect(Locator.text('50 min', { exact: true })).toHaveCount(1)
        yield* play.expect(moved).toBeAbsent()
      }).pipe(over(layer))
    }
  )

  // The first answered, the second keeps its own advice, and no message of it comes
  const SECOND = Locator.text('Report conseillé · mercredi 9 décembre')
  test.effect.each(['board', 'dial', 'thread'] as const)(
    'say which of two sessions stays today: %s',
    (home) => {
      const { called, layer } = serverOf([ofTwo], {
        home,
        theme: 'refuge',
        day: noonWith([RUN, LIFT]),
        after: noonWith([RUN, LIFT], RUN.id),
      })
      return Effect.gen(function* () {
        const play = yield* opened
        yield* play
          .expect(
            Locator.text(
              'Repos conseillé. Tu peux reporter «\u00A0Sortie longue\u00A0» à demain et «\u00A0Renfo B\u00A0» au mercredi 9\u00A0décembre.'
            )
          )
          .toHaveCount(1)
        yield* play.expect(Locator.text('Report conseillé · demain')).toHaveCount(1)
        yield* play.expect(SECOND).toHaveCount(1)
        yield* play.click(KEEP)
        yield* TestClock.adjust('2 seconds')
        assert.deepStrictEqual(called, [{ reason: 'morning', keeps: 11 }])
        yield* play
          .expect(
            Locator.text(
              'Ta sortie longue est toujours prévue aujourd’hui. Le repos reste conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» au mercredi 9\u00A0décembre.'
            )
          )
          .toHaveCount(1)
        yield* play.expect(Locator.text('1 h 15', { exact: true })).toHaveCount(1)
        yield* play.expect(Locator.text('demain')).toBeAbsent()
        yield* play.expect(SECOND).toHaveCount(1)
        yield* play.expect(card).toBeAbsent()
      }).pipe(over(layer))
    }
  )

  test.effect('say which of two sessions has moved', () => {
    const { layer } = serverOf([ofTwo], {
      theme: 'refuge',
      day: noonWith([RUN, LIFT]),
      after: noonWith([LIFT, { ...RUN, id: 33, day: MORROW }]),
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(CONFIRM)
      yield* TestClock.adjust('4 seconds')
      yield* play
        .expect(queue)
        .toHaveText('Séance déplacée · mardi 8 décembreSortie longue · 1 h 15')
      yield* play
        .expect(
          Locator.text(
            'Repos conseillé. Tu peux reporter «\u00A0Renfo B\u00A0» au mercredi 9\u00A0décembre.'
          )
        )
        .toHaveCount(1)
      yield* play.expect(Locator.text('Report conseillé · demain')).toBeAbsent()
      yield* play.expect(SECOND).toHaveCount(1)
    }).pipe(over(layer))
  })

  test.effect('take away what was done with the last of them', () => {
    const { layer } = serverOf([draft, evening])
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(CONFIRM)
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
      yield* play.click(CONFIRM)
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(HtmlLocator.role('alert')).toHaveText(refuses)
      yield* play.expect(CONFIRM).toBeFocused()
      yield* play.click(CONFIRM)
      yield* TestClock.adjust('2 seconds')
      const move = { schedule_id: 31, name: 'Seuil', from: DAY, to: MORROW }
      assert.deepStrictEqual(called, [move, move])
      yield* play.click(cross)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called[2], { reason: 'morning', keeps: 31 })
      // Five minutes later the evening's has come behind it, then in its place
      nowHas([draft, evening])
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(kicker('Coach · 1 sur 2', 'notebook-pen')).toExist()
      yield* play.expect(HtmlLocator.role('alert')).toHaveText(refuses)
      nowHas([evening])
      yield* TestClock.adjust('5 minutes')
      yield* play.expect(title('Bilan du soir')).toExist()
      yield* play.expect(HtmlLocator.role('alert')).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect.each([
    { message: evening, icon: 'moon-star', link: 'Ouvrir le bilan' },
    { message: goal, icon: 'target', link: 'Voir mon objectif' },
    { message: session, icon: 'activity', link: 'Revoir la séance' },
  ] as const)('close behind the page they lead to, without a word: $link', (shown) => {
    const { message, icon, link } = shown
    const { called, layer } = serverOf([message])
    return Effect.gen(function* () {
      const play = yield* opened
      // Alone, it is not counted; and nothing in it speaks of a change
      yield* play.expect(kicker('Coach', icon)).toExist()
      assert.deepStrictEqual(Arr.map(play.root.all(card), Locator.textOf), [
        `Coach${message.title}${message.text}${link}Fermer`,
      ])
      yield* play.click(
        Locator.and(Locator.className('cta'), HtmlLocator.role('link', { name: link }))
      )
      yield* TestClock.adjust('2 seconds')
      yield* play.expect(card).toBeAbsent()
      yield* play.expect(CLOSED).toBeAbsent()
      assert.deepStrictEqual(called, [{ reason: message.reason }])
    }).pipe(over(layer))
  })

  // It proposes nothing: closed, it says nothing of its session
  test.effect('are only closed when they are reminders', () => {
    const { called, layer } = serverOf([session])
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Fermer'))
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(called, [{ reason: 'morning' }])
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
