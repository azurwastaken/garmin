// @vitest-environment happy-dom
import { describe, it as test } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { DayView } from '../../day/day.ts'
import { activity, connected, dayInput, session } from '../../day/testing.ts'
import type { Situation } from '../../day/testing.ts'
import { dayViewOf } from '../../day/view.ts'
import { FEATURES } from '../../features.ts'
import { HomePage } from '../pages/home-page.ts'
import { apiOf } from '../testing.ts'

// The home page arranged as a thread, over made-up days

const day = (situation: Situation): DayView => dayViewOf(dayInput(situation))

const home = (view: DayView) =>
  apiOf({
    Day: () => Effect.succeed(view),
    Settings: () => Effect.succeed({ theme: 'classic', home: 'thread', features: FEATURES }),
  }).pipe(Layer.provideMerge(TestHost.layer()))

const text = (part: string) => Locator.text(part, { exact: false })
const link = (name: string) => HtmlLocator.role('link', { name })
const thread = HtmlLocator.role('list', { name: 'Le fil du jour' })
const now = Locator.className('thread-now')

describe('HomeThread', () => {
  test.effect('writes the morning as a letter, its one action hanging from it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play.expect(HtmlLocator.role('heading', { name: 'Bonjour.', level: 1 })).toExist()
      yield* play
        .expect(Locator.inside(now, Locator.className('thread-when')))
        .toHaveText('Maintenant07:42')
      yield* play
        .expect(Locator.inside(now, Locator.className('coach-words')))
        .toHaveText('Tu as bien dormi, 7 h 21, et ton cœur est calme. Fais la séance prévue.')
      // Its figure opens its page
      yield* play.expect(link('7 h 21')).toHaveAttribute('href', '/sleep')
      // What is now hangs from it, with the coach's one button
      yield* play
        .expect(Locator.inside(now, Locator.className('thread-act-moment')))
        .toHaveText(/^Footing 45’/u)
      yield* play.expect(Locator.inside(now, Locator.className('cta'))).toHaveText('Voir la séance')
      // What comes is on the thread with its hour; the night is not given twice
      yield* play.expect(Locator.inside(thread, text('Au lit'))).toExist()
      yield* play.expect(link('Ta nuit')).toBeAbsent()
      yield* play.expect(text('Ta semaine')).toExist()
      yield* play
        .expect(HtmlLocator.role('link', { name: /^Ta semaine/u }))
        .toHaveAttribute('href', '/semaine')
      yield* play.expect(HtmlLocator.role('button', { name: 'Je ne me sens pas bien' })).toExist()
    }).pipe(
      over(home(day({ clock: '07:42', planned: [session('Footing 45’')], garmin: connected })))
    )
  )

  test.effect('folds what is done on one line, the hours on the thread inside', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play
        .expect(Locator.inside(Locator.className('thread-done'), Locator.tag('summary')))
        .toHaveText('2 moments depuis ce matin')
      yield* play
        .expect(Locator.inside(Locator.className('thread-done'), text('Footing')))
        .toExist()
    }).pipe(
      over(
        home(
          day({
            clock: '15:00',
            activities: [activity(1, '09:00', { name: 'Footing' })],
            garmin: connected,
          })
        )
      )
    )
  )

  test.effect('folds a session missed with what is behind, out of « Quand tu veux »', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      yield* play
        .expect(Locator.inside(Locator.className('thread-done'), Locator.tag('summary')))
        .toHaveText('1 moment depuis ce matin, une séance pas faite')
      yield* play
        .expect(Locator.inside(Locator.className('thread-done'), text('pas faite, ')))
        .toExist()
      yield* play
        .expect(Locator.inside(Locator.className('thread-free'), text('Footing')))
        .toBeAbsent()
    }).pipe(
      over(home(day({ clock: '21:00', planned: [session('Footing 45’')], garmin: connected })))
    )
  )

  test.effect('still reads on an empty account: what will come, and the one thing to do', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HomePage, {})
      // One button, the coach's
      yield* play.expect(Locator.inside(now, Locator.className('cta'))).toHaveCount(1)
      yield* play
        .expect(Locator.inside(now, Locator.className('cta')))
        .toHaveText('Connecter Garmin')
      yield* play.expect(link('Connecter Garmin')).toHaveAttribute('href', '/garmin')
      yield* play.expect(Locator.className('thread-figures')).toBeAbsent()
    }).pipe(
      over(
        home(
          day({
            clock: '09:00',
            night: null,
            readings: [],
            garmin: { connected: false, trouble: 'Pas connecté', syncing: false, last_ok: null },
          })
        )
      )
    )
  )
})
