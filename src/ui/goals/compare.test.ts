// @vitest-environment happy-dom
import { describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, String as Str } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { Goal } from '../../goals/goal.ts'
import { methodOf, pianoGoal, playing, SING, ticksFrom } from '../../goals/testing.ts'

import { cardOf, CardPage, fold, text } from './testing-card.ts'
import { viewOf } from './testing.ts'

// What a goal's card says of a change, on Thursday 24 December 2026: another moment since the 10th, two
// weeks ago, after four weeks from the 12th of November

const CHANGED = '2026-12-10'
const FROM = '2026-11-12'

const before = fold('Avant et après')
const periods = Locator.inside(before, Locator.className('coach-period'))
const period = (title: string) =>
  Locator.make(`the period « ${title} »`, (root) =>
    Arr.filter(periods.all(root), (node) => Str.startsWith(title)(Locator.textOf(node)))
  )

// 9 of 20, then 4 of 5 twice
const FOUND: Goal = pianoGoal({
  method: methodOf([playing({ from: CHANGED, cue: 'après le déjeuner' })], {
    from: FROM,
    former: [{ ...playing({ from: FROM }), until: '2026-12-09' }],
  }),
  ticks: ticksFrom(FROM, 'kk..... kk.k... kk..... kk..... kkkk... .kk.kk.'),
})

describe('the forms of an action side by side', () => {
  test.effect('are told over as many days each, the present one last', () => {
    const { layer } = cardOf(FOUND)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.expect(periods).toHaveCount(2)
      const last = period('Après le déjeuner')
      yield* play
        .expect(period('Après le café'))
        .toHaveText(
          'Après le café 4 sur 10Du 26 novembre au 9 décembre · 45 min40 % · Aujourd’hui, +40 points'
        )
      yield* play
        .expect(last)
        .toHaveText('Après le déjeuner 8 sur 10Du 10 au 23 décembre · 45 minForme actuelle · 80 %')
      yield* play.expect(Locator.inside(last, Locator.className('hit'))).toHaveCount(8)
      // Said by the words, never by the marks
      yield* play
        .expect(Locator.inside(last, Locator.className('coach-track')))
        .toHaveAttribute('aria-hidden', 'true')
      yield* play
        .expect(Locator.inside(fold('Comment lire ces chiffres ?'), text('ne prouvent pas')))
        .toExist()
      yield* play
        .expect(Locator.inside(before, HtmlLocator.role('heading', { hidden: true })))
        .toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('are named when the method has other actions', () => {
    const { layer } = cardOf({
      ...FOUND,
      method: FOUND.method && {
        ...FOUND.method,
        actions: [...FOUND.method.actions, playing({ id: SING, text: 'Chanter', from: FROM })],
      },
    })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play
        .expect(Locator.inside(before, HtmlLocator.role('heading', { hidden: true })))
        .toHaveText('Jouer')
      yield* play.expect(periods).toHaveCount(2)
    }).pipe(over(layer))
  })

  test.effect('are not told while there is only one', () => {
    const { layer } = cardOf(
      pianoGoal({ method: methodOf([playing({ from: FROM })], { from: FROM }) })
    )
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.expect(Locator.className('dose-report')).toExist()
      yield* play.expect(before).toBeAbsent()
    }).pipe(over(layer))
  })
})

describe('a rhythm found again', () => {
  test.effect('is said of the goal, with what it was before the change', () => {
    const { layer } = cardOf(FOUND)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play
        .expect(Locator.className('coach-trial'))
        .toHaveText(
          'Depuis le 10 décembreTu as retrouvé ton rythme.Deux semaines de suite à 4 séances sur 5. Avant le changement, c’était 9 sur 20.'
        )
    }).pipe(over(layer))
  })

  test.effect('is not said any more once it is lost again', () => {
    // Nothing since the 23rd: one of five in the last seven days
    const today = '2026-12-29'
    const { layer } = cardOf(FOUND, { view: { today, goals: [viewOf(FOUND, { today })] } })
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CardPage, {})
      yield* play.expect(text('C’est «\u00A0Jouer\u00A0» qui coince.')).toExist()
      yield* play.expect(Locator.className('coach-trial')).toBeAbsent()
    }).pipe(over(layer))
  })
})
