// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { Goal } from '../../goals/goal.ts'

import {
  alert,
  button,
  cardOf,
  CardPage,
  fold,
  heading,
  later,
  NOON,
  refused,
  text,
} from './testing-card.ts'
import { GOAL, goalsTrackerOf, PHONE, PIANO, PLAY, PLAYING, READING, VARIANTS } from './testing.ts'

// Three other forms of an action, asked of Claude from the method's fold, on Thursday 24 December 2026.
// PLAYING slips: its fold is open for that alone

const claude = fold('Avec Claude')
const ask = button('Demander trois variantes')
const legend = Locator.inside(claude, Locator.tag('legend'))
const radio = (name: string) => HtmlLocator.role('radio', { name })
const LUNCH = 'Après le déjeuner 45 min · 5 fois par semaine Laisse tes matinées libres.'
const SCALES =
  'Faire ses gammes après le café · sans durée · 4 fois par semaine Commence par le plus simple.'
const lunch = radio(LUNCH)
const apply = button('Appliquer')
const status = Locator.inside(claude, HtmlLocator.role('status'))

const opened = Effect.gen(function* () {
  yield* TestClock.setTime(NOON)
  const play = yield* HtmlPlay.make(CardPage, {})
  yield* play.fire(claude, 'toggle', { open: true })
  return play
})

const asked: [string, unknown] = ['ProposeVariants', { id: PIANO, action: PLAY }]

// Claude takes a second to answer
const slowly = (goal: Goal) => {
  const tracker = goalsTrackerOf([goal])
  return cardOf(goal, {
    calls: {
      ...tracker.calls,
      ProposeVariants: (payload) => later(tracker.calls.ProposeVariants(payload)),
    },
  })
}

describe('three variants of an action', () => {
  test.effect('are asked for once it is said what leaves, then wait to be chosen', () => {
    const { layer } = slowly(PLAYING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play
        .expect(text('Claude peut proposer'))
        .toHaveText(
          'Claude peut proposer trois variantes de cette action. Tu choisis celle à appliquer.'
        )
      yield* play
        .expect(Locator.inside(claude, text('partent chez Anthropic')))
        .toHaveText(
          /ton suivi, tes raisons notées, ta prochaine étape et ce que Health te propose d’essayer partent chez Anthropic\./u
        )
      yield* play.click(ask)
      const held = button('Claude cherche…')
      yield* play.expect(held).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(held).toBeFocused()
      yield* TestClock.adjust('1 second')
      yield* play.expect(legend).toHaveText('Trois variantes de Claude')
      yield* play.expect(legend).toBeFocused()
      yield* play.expect(status).toHaveText('Claude propose trois variantes.')
      yield* play.expect(HtmlLocator.role('radio')).toHaveCount(3)
      yield* play.expect(lunch).toBeChecked(false)
      yield* play
        .expect(
          radio(
            'Après le café 35 min · 5 fois par semaine Raccourcis chaque séance de dix minutes.'
          )
        )
        .toExist()
      yield* play.expect(radio(SCALES)).toExist()
      yield* play.expect(text('Rien ne change avant')).toExist()
      yield* play.expect(apply).toBeDisabled()
    }).pipe(over(layer))
  })

  test.effect('change that action alone, said where it was chosen', () => {
    const { layer, tracker } = cardOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ask)
      yield* play.click(lunch)
      yield* play.expect(lunch).toBeChecked()
      yield* play.click(apply)
      assert.deepStrictEqual(tracker.called, [
        asked,
        ['AdaptAction', { id: PIANO, action: PLAY, to: VARIANTS[0]?.to }],
      ])
      yield* play
        .expect(text('5 fois par semaine'))
        .toHaveText('5 fois par semaine · Après le déjeuner')
      // Its fold stays open, now that the verdict has nothing more to decide
      const applied = HtmlLocator.role('group', { name: 'Variante appliquée' })
      yield* play
        .expect(Locator.inside(applied, text('Seule')))
        .toHaveText('Seule l’action « Jouer » a changé.')
      yield* play.expect(applied).toBeFocused()
      yield* play.expect(ask).toExist()
    }).pipe(over(layer))
  })

  test.effect('take the duration away when the one chosen has none', () => {
    const { layer, tracker } = cardOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ask)
      yield* play.click(radio(SCALES))
      yield* play.click(apply)
      assert.deepStrictEqual(tracker.called, [
        asked,
        ['AdaptAction', { id: PIANO, action: PLAY, to: { ...VARIANTS[2]?.to, dose: null } }],
      ])
      yield* play.expect(heading('Faire ses gammes', 3)).toExist()
      yield* play.expect(text('Seule l’action «\u00A0Faire ses gammes\u00A0» a changé.')).toExist()
    }).pipe(over(layer))
  })

  test.effect('leave everything as it was once let go, the focus back on the button', () => {
    const { layer, tracker } = cardOf(PLAYING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ask)
      yield* play.click(lunch)
      yield* play.click(button('Annuler'))
      yield* play.expect(lunch).toBeAbsent()
      yield* play.expect(ask).toBeFocused()
      assert.deepStrictEqual(tracker.called, [asked])
    }).pipe(over(layer))
  })

  test.effect('leave the focus where the user went meanwhile', () => {
    const { layer } = slowly(PLAYING)
    return Effect.gen(function* () {
      const play = yield* opened
      const done = button('Fait (45 min)')
      yield* play.click(ask)
      yield* play.focus(done)
      yield* TestClock.adjust('1 second')
      yield* play.expect(legend).toExist()
      yield* play.expect(done).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('say why Claude did not answer, and can be asked for again', () => {
    const { layer } = cardOf(PLAYING, {
      calls: { ProposeVariants: refused('Claude n’a pas répondu.') },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ask)
      yield* play.expect(Locator.inside(claude, alert)).toHaveText('Claude n’a pas répondu.')
      yield* play.expect(ask).toHaveAttribute('aria-disabled', false)
      yield* play.expect(ask).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('stay chosen when one is refused, sent once', () => {
    let sent = 0
    const { layer } = cardOf(PLAYING, {
      calls: {
        AdaptAction: () => {
          sent += 1
          return later(refused('Cet objectif est fermé.')())
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(ask)
      yield* play.click(lunch)
      yield* play.click(apply)
      yield* play.expect(apply).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(apply)
      yield* play.click(button('Annuler'))
      yield* TestClock.adjust('1 second')
      assert.strictEqual(sent, 1)
      yield* play.expect(Locator.inside(claude, alert)).toHaveText('Cet objectif est fermé.')
      yield* play.expect(lunch).toBeChecked()
      yield* play.expect(apply).toHaveAttribute('aria-disabled', false)
    }).pipe(over(layer))
  })

  test.effect('are asked for action by action when the method has several', () => {
    const { layer, tracker } = cardOf(READING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(text('trois variantes d’une action')).toExist()
      yield* play.expect(button(/^Demander trois variantes : /u)).toHaveCount(3)
      const phone = button('Demander trois variantes : Téléphone hors de la chambre')
      yield* play.click(phone)
      yield* play
        .expect(legend)
        .toHaveText('Trois variantes de Claude, « Téléphone hors de la chambre »')
      yield* play.click(button('Annuler'))
      yield* play.expect(phone).toBeFocused()
      assert.deepStrictEqual(tracker.called, [['ProposeVariants', { id: GOAL, action: PHONE }]])
    }).pipe(over(layer))
  })

  test.effect('are not offered without the sign-in, but how to do without', () => {
    const { layer } = cardOf(PLAYING, { view: { assistant: false } })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(ask).toBeDisabled()
      yield* play
        .expect(Locator.inside(claude, text('demande des variantes à Claude dans son app')))
        .toExist()
    }).pipe(over(layer))
  })

  test.effect('go with an action that left the method from elsewhere', () => {
    let isGone = false
    const tracker = goalsTrackerOf([READING])
    const without = goalsTrackerOf([
      {
        ...READING,
        method: READING.method && {
          ...READING.method,
          actions: Arr.filter(READING.method.actions, ({ id }) => id !== PHONE),
        },
      },
    ])
    const { layer } = cardOf(READING, {
      calls: { Goals: () => Effect.suspend(() => (isGone ? without : tracker).calls.Goals()) },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Demander trois variantes : Téléphone hors de la chambre'))
      yield* play.expect(legend).toExist()
      isGone = true
      yield* TestHost.setVisible(false)
      yield* TestClock.adjust('5 minutes')
      yield* TestHost.setVisible(true)
      yield* play.expect(legend).toBeAbsent()
      yield* play.expect(button(/^Demander trois variantes : /u)).toHaveCount(2)
    }).pipe(over(layer))
  })
})
