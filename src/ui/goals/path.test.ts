// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { instantOf } from '../../caffeine/intake.ts'
import type { Goal, Milestone } from '../../goals/goal.ts'

import { Path } from './path.ts'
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
import { goalsTrackerOf, PIANO, PLAYING, TODAY, WALK, WALKING } from './testing.ts'

// Where a goal leads, one line of its card, on Thursday 24 December 2026: its pace, the next step and
// its milestones

const PATH = 'Jalons et prochaine étape'
const path = fold(PATH)
const lines = Locator.inside(path, Locator.className('coach-mark-line'))
const count = Locator.inside(path, Locator.className('coach-foot'))
const status = Locator.inside(path, HtmlLocator.role('status'))
const field = HtmlLocator.role('textbox', { name: 'Jalon' })
const date = HtmlLocator.label('Date (facultative)')
const step = HtmlLocator.role('textbox', { name: 'Prochaine étape' })
const adding = button('Ajouter un jalon')
const pencil = (name: string) => button(`Modifier le jalon « ${name} »`)

const idOf = (n: number) => instantOf(Date.parse('2026-12-02T07:00:00.000Z') + n)
const SCALES = idOf(0)
const PIECE = idOf(1)
const FRIENDS = idOf(2)
const milestones: ReadonlyArray<Milestone> = [
  { id: SCALES, text: 'Jouer deux gammes', by: '2026-12-10', done: '2026-12-08' },
  { id: PIECE, text: 'Finir un morceau', by: '2027-02-15', done: null },
  { id: FRIENDS, text: 'Jouer devant des amis', by: null, done: null },
]
const AIMING: Goal = { ...PLAYING, milestones, next_step: 'Choisir un morceau court' }

// The card with its fold open
const opened = Effect.gen(function* () {
  yield* TestClock.setTime(NOON)
  const play = yield* HtmlPlay.make(CardPage, {})
  yield* play.expect(heading('Jalons', 3)).toBeAbsent()
  yield* play.fire(path, 'toggle', { open: true })
  return play
})

describe('the milestones of a goal', () => {
  test.effect('begin with a first one, on a goal without a method too', () => {
    const { layer, tracker } = cardOf(WALKING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(text('Tu n’as pas encore de jalon.')).toExist()
      yield* play.expect(count).toHaveText('Jalons')
      yield* play.click(button('Ajouter mon premier jalon'))
      yield* play.expect(heading('Ajouter un jalon', 4)).toExist()
      yield* play.expect(field).toBeFocused()
      yield* play.expect(text('Tu n’as pas encore de jalon.')).toBeAbsent()
      // It needs a text
      yield* play.type(field, '   ')
      yield* play.click(button('Ajouter'))
      yield* play.expect(Locator.inside(path, alert)).toHaveText('Indique le jalon à atteindre.')
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveAttribute('aria-invalid', 'true')
      assert.deepStrictEqual(tracker.called, [])
      yield* play.type(field, ' Marcher une heure ')
      yield* play.type(date, '2027-01-31')
      yield* play.click(button('Ajouter'))
      assert.deepStrictEqual(tracker.called, [
        [
          'SetMilestone',
          {
            id: WALK,
            change: {
              milestone: null,
              to: { text: 'Marcher une heure', by: '2027-01-31', done: null },
            },
          },
        ],
      ])
      yield* play.expect(status).toHaveText('Jalon ajouté. 0 jalon sur 1.')
      yield* play.expect(count).toHaveText('Jalons 0 sur 1')
      yield* play.expect(lines).toHaveText('Marcher une heure 31 janv.')
      yield* play.expect(pencil('Marcher une heure')).toBeFocused()
      yield* play.expect(text('Tu n’as pas encore de jalon.')).toBeAbsent()
      // The one just added, among others too
      yield* play.click(adding)
      yield* play.type(field, 'Marcher deux heures')
      yield* play.click(button('Ajouter'))
      yield* play.expect(pencil('Marcher deux heures')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('are ticked on the day they are reached, shown so at once', () => {
    const tracker = goalsTrackerOf([AIMING])
    const { layer } = cardOf(AIMING, {
      calls: {
        ...tracker.calls,
        SetMilestone: (asked) => later(tracker.calls.SetMilestone(asked)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(lines).toHaveCount(3)
      yield* play.expect(count).toHaveText('Jalons 1 sur 3')
      const piece = button('Finir un morceau 15 févr.')
      yield* play
        .expect(button('Jouer deux gammes 10 déc.'))
        .toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(piece).toHaveAttribute('aria-pressed', 'false')
      yield* play.click(piece)
      yield* play.expect(piece).toHaveAttribute('aria-pressed', 'true')
      yield* play.expect(Locator.inside(lines, Locator.attr('data-state', 'kept'))).toHaveCount(2)
      // One write at a time
      yield* play.expect(button('Jouer devant des amis')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Jouer devant des amis'))
      yield* play.expect(button('Jouer devant des amis')).toHaveAttribute('aria-pressed', 'false')
      yield* TestClock.adjust('1 second')
      yield* play.expect(status).toHaveText('2 jalons sur 3.')
      yield* play.expect(count).toHaveText('Jalons 2 sur 3')
      yield* play.click(piece)
      yield* TestClock.adjust('1 second')
      yield* play.expect(piece).toHaveAttribute('aria-pressed', 'false')
      yield* play.expect(piece).toBeFocused()
      assert.deepStrictEqual(tracker.called, [
        ['SetMilestone', { id: PIANO, change: { milestone: PIECE, to: { done: TODAY } } }],
        ['SetMilestone', { id: PIANO, change: { milestone: PIECE, to: { done: null } } }],
      ])
    }).pipe(over(layer))
  })

  test.effect('say under them why one was not ticked, and show it as it was', () => {
    const { layer } = cardOf(AIMING, {
      calls: { SetMilestone: refused('Ce jalon n’existe plus.') },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      const friends = button('Jouer devant des amis')
      yield* play.click(friends)
      yield* play.expect(friends).toHaveAttribute('aria-pressed', 'false')
      yield* play.expect(Locator.inside(path, alert)).toHaveText('Ce jalon n’existe plus.')
      yield* play.click(adding)
      yield* play.expect(Locator.inside(path, alert)).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('are changed in their own place, the tick kept', () => {
    const { layer, tracker } = cardOf(AIMING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(pencil('Jouer deux gammes'))
      yield* play.expect(field).toBeFocused()
      yield* play.expect(field).toHaveValue('Jouer deux gammes')
      yield* play.expect(date).toHaveValue('2026-12-10')
      // One thing written at a time
      yield* play.expect(lines).toHaveCount(2)
      yield* play.expect(adding).toBeAbsent()
      yield* play.expect(pencil('Finir un morceau')).toBeAbsent()
      yield* play.expect(button('Modifier la prochaine étape')).toBeAbsent()
      yield* play.click(button('Annuler'))
      yield* play.expect(pencil('Jouer deux gammes')).toBeFocused()
      assert.deepStrictEqual(tracker.called, [])
      yield* play.click(pencil('Jouer deux gammes'))
      yield* play.type(field, 'Jouer trois gammes')
      yield* play.type(date, '')
      yield* play.click(button('Enregistrer'))
      assert.deepStrictEqual(tracker.called, [
        [
          'SetMilestone',
          {
            id: PIANO,
            change: { milestone: SCALES, to: { text: 'Jouer trois gammes', by: null } },
          },
        ],
      ])
      yield* play.expect(status).toHaveText('Jalon modifié. 1 jalon sur 3.')
      yield* play.expect(pencil('Jouer trois gammes')).toBeFocused()
      yield* play.expect(button('Jouer trois gammes')).toHaveAttribute('aria-pressed', 'true')
    }).pipe(over(layer))
  })

  test.effect('are changed in what was typed alone, so that nothing old is put back', () => {
    const { layer, tracker } = cardOf(AIMING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(pencil('Finir un morceau'))
      yield* play.type(field, 'Finir deux morceaux')
      // To the bin and back, still known as what it was
      yield* play.click(button('Supprimer ce jalon'))
      yield* play.click(button('Annuler'))
      yield* play.click(button('Enregistrer'))
      yield* play.click(pencil('Finir deux morceaux'))
      yield* play.type(date, '2027-03-20')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(button('Finir deux morceaux 20 mars')).toExist()
      assert.deepStrictEqual(
        tracker.called,
        Arr.map([{ text: 'Finir deux morceaux' }, { by: '2027-03-20' }], (to) => [
          'SetMilestone',
          { id: PIANO, change: { milestone: PIECE, to } },
        ])
      )
    }).pipe(over(layer))
  })

  test.effect('go once it is said twice, the focus on the one that comes next', () => {
    const { layer, tracker } = cardOf(AIMING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(pencil('Jouer devant des amis'))
      yield* play.type(field, 'Jouer devant tout le monde')
      yield* play.click(button('Supprimer ce jalon'))
      const asked = HtmlLocator.role('group', { name: 'Supprimer ce jalon ?' })
      yield* play
        .expect(Locator.inside(asked, text('sera retiré')))
        .toHaveText('« Jouer devant des amis » sera retiré de ton objectif.')
      yield* play.expect(button('Annuler')).toBeFocused()
      // Back to what was typed of it
      yield* play.click(button('Annuler'))
      yield* play.expect(field).toHaveValue('Jouer devant tout le monde')
      yield* play.expect(field).toBeFocused()
      yield* play.click(button('Supprimer ce jalon'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(status).toHaveText('Jalon supprimé. 1 jalon sur 2.')
      // The last of the list: the last one left
      yield* play.expect(pencil('Finir un morceau')).toBeFocused()
      yield* play.click(pencil('Jouer deux gammes'))
      yield* play.click(button('Supprimer ce jalon'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(pencil('Finir un morceau')).toBeFocused()
      yield* play.click(pencil('Finir un morceau'))
      yield* play.click(button('Supprimer ce jalon'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(status).toHaveText('Jalon supprimé. Aucun jalon.')
      yield* play.expect(button('Ajouter mon premier jalon')).toBeFocused()
      assert.deepStrictEqual(
        tracker.called,
        Arr.map([FRIENDS, SCALES, PIECE], (milestone) => [
          'SetMilestone',
          { id: PIANO, change: { milestone, to: null } },
        ])
      )
    }).pipe(over(layer))
  })

  test.effect('are not taken away while a change of them is sent', () => {
    const tracker = goalsTrackerOf([AIMING])
    const { layer } = cardOf(AIMING, {
      calls: {
        ...tracker.calls,
        SetMilestone: (asked) => later(tracker.calls.SetMilestone(asked)),
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(pencil('Finir un morceau'))
      yield* play.type(field, 'Finir deux morceaux')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(button('Supprimer ce jalon')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Supprimer ce jalon'))
      yield* play.expect(field).toHaveValue('Finir deux morceaux')
      yield* TestClock.adjust('1 second')
      yield* play.expect(pencil('Finir deux morceaux')).toBeFocused()
    }).pipe(over(layer))
  })

  test.effect('keep what was typed when the server refuses it, sent once', () => {
    let sent = 0
    const { layer } = cardOf(AIMING, {
      calls: {
        SetMilestone: () => {
          sent += 1
          return later(refused('Vingt jalons au plus.')())
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(adding)
      yield* play.type(field, 'Jouer un concert')
      yield* play.click(button('Ajouter'))
      yield* play.expect(field).toHaveAttribute('readonly', '')
      yield* play.expect(date).toHaveAttribute('readonly', '')
      yield* play.expect(button('Ajouter')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(button('Annuler')).toHaveAttribute('aria-disabled', 'true')
      yield* play.click(button('Ajouter'))
      yield* play.click(button('Annuler'))
      yield* TestClock.adjust('1 second')
      assert.strictEqual(sent, 1)
      yield* play.expect(Locator.inside(path, alert)).toHaveText('Vingt jalons au plus.')
      yield* play.expect(field).toHaveValue('Jouer un concert')
      yield* play.expect(field).toHaveAttribute('readonly', false)
      yield* play.click(button('Annuler'))
      yield* play.expect(adding).toBeFocused()
      yield* play.expect(Locator.inside(path, alert)).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('say why one could not go in the question itself', () => {
    const { layer } = cardOf(AIMING, {
      calls: { SetMilestone: () => later(refused('Cet objectif est fermé.')()) },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(pencil('Finir un morceau'))
      yield* play.click(button('Supprimer ce jalon'))
      yield* play.click(button('Supprimer'))
      yield* play.expect(button('Supprimer')).toHaveAttribute('aria-disabled', 'true')
      yield* play.expect(button('Annuler')).toHaveAttribute('aria-disabled', 'true')
      yield* TestClock.adjust('1 second')
      const asked = HtmlLocator.role('group', { name: 'Supprimer ce jalon ?' })
      yield* play.expect(Locator.inside(asked, alert)).toHaveText('Cet objectif est fermé.')
      yield* play.click(button('Annuler'))
      yield* play.expect(alert).toBeAbsent()
    }).pipe(over(layer))
  })

  test.effect('come back with « Back » as they were typed, a write under way never', () =>
    Effect.sync(() => {
      const { restore } = Path.definition
      const edit = { _tag: 'Addition', text: 'Jouer un concert', by: '' }
      const back = restore ? restore({ edit, pending: { _tag: 'Edit' } }, {}) : restore
      assert.deepStrictEqual(back, { edit, pending: null, said: '' })
    })
  )

  test.effect('leave their form when another device takes the one it is about', () => {
    let isGone = false
    const tracker = goalsTrackerOf([AIMING])
    const without = goalsTrackerOf([{ ...AIMING, milestones: Arr.drop(milestones, 1) }])
    const { layer } = cardOf(AIMING, {
      calls: {
        Goals: () => Effect.suspend(() => (isGone ? without : tracker).calls.Goals()),
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(pencil('Jouer deux gammes'))
      isGone = true
      yield* TestHost.setVisible(false)
      yield* TestClock.adjust('5 minutes')
      yield* TestHost.setVisible(true)
      yield* play.expect(field).toBeAbsent()
      yield* play.expect(lines).toHaveCount(2)
      yield* play.expect(adding).toExist()
    }).pipe(over(layer))
  })
})

describe('a milestone that went from elsewhere', () => {
  test.effect('says so under the others once a change of it is refused', () => {
    let isGone = false
    const tracker = goalsTrackerOf([AIMING])
    const without = goalsTrackerOf([{ ...AIMING, milestones: Arr.take(milestones, 1) }])
    const { layer } = cardOf(AIMING, {
      calls: {
        Goals: () => Effect.suspend(() => (isGone ? without : tracker).calls.Goals()),
        SetMilestone: () => {
          isGone = true
          return refused('Ce jalon n’existe plus.')()
        },
      },
    })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(pencil('Finir un morceau'))
      yield* play.type(field, 'Finir deux morceaux')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(field).toBeAbsent()
      yield* play.expect(Locator.inside(path, alert)).toHaveText('Ce jalon n’existe plus.')
    }).pipe(over(layer))
  })
})

describe('the next step of a goal', () => {
  test.effect('is written, changed, or taken away by an empty field', () => {
    const { layer, tracker } = cardOf(AIMING)
    return Effect.gen(function* () {
      const play = yield* opened
      const edit = button('Modifier la prochaine étape')
      const shown = Locator.inside(path, Locator.className('coach-upcoming'))
      yield* play.expect(shown).toHaveText('Prochaine étapeChoisir un morceau court')
      yield* play.click(edit)
      yield* play.expect(step).toBeFocused()
      yield* play.expect(step).toHaveValue('Choisir un morceau court')
      yield* play.type(step, 'Autre chose')
      yield* play.click(button('Annuler'))
      yield* play.expect(edit).toBeFocused()
      yield* play.expect(shown).toHaveText('Prochaine étapeChoisir un morceau court')
      yield* play.click(edit)
      yield* play.type(step, ' Accorder le piano ')
      yield* play.click(button('Enregistrer'))
      yield* play.expect(shown).toHaveText('Prochaine étapeAccorder le piano')
      yield* play.expect(status).toHaveText('Prochaine étape enregistrée.')
      yield* play.expect(edit).toBeFocused()
      yield* play.click(edit)
      yield* play.type(step, '')
      yield* play.click(button('Enregistrer'))
      yield* play
        .expect(shown)
        .toHaveText('Prochaine étapeNote la première chose à faire la prochaine fois.')
      assert.deepStrictEqual(tracker.called, [
        ['EditGoal', { id: PIANO, next_step: 'Accorder le piano' }],
        ['EditGoal', { id: PIANO, next_step: null }],
      ])
    }).pipe(over(layer))
  })
})

describe('a next step refused', () => {
  test.effect('says why in its form, what was typed kept', () => {
    const { layer } = cardOf(AIMING, { calls: { EditGoal: refused('Cet objectif est fermé.') } })
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.click(button('Modifier la prochaine étape'))
      yield* play.type(step, 'Accorder le piano')
      yield* play.click(button('Enregistrer'))
      const form = Locator.className('coach-next')
      yield* play.expect(Locator.inside(form, alert)).toHaveText('Cet objectif est fermé.')
      yield* play.expect(step).toHaveValue('Accorder le piano')
    }).pipe(over(layer))
  })
})

describe('where the pace leads', () => {
  test.effect('is an estimate that says where it comes from', () => {
    const { layer } = cardOf(AIMING)
    return Effect.gen(function* () {
      const play = yield* opened
      const pace = Locator.inside(path, Locator.className('coach-pace'))
      yield* play.expect(pace).toHaveText(/^À ce rythme, \d+ h d’ici le 30 juin\.$/u)
      yield* play
        .expect(Locator.inside(fold('D’où vient l’estimation ?'), Locator.className('dose-text')))
        .toHaveText(/^Le rythme des 28 derniers jours est prolongé jusqu’au 30 juin\./u)
    }).pipe(over(layer))
  })

  test.effect('is not said of a goal without a method', () => {
    const { layer } = cardOf(WALKING)
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(Locator.className('coach-pace')).toBeAbsent()
      yield* play.expect(fold('D’où vient l’estimation ?')).toBeAbsent()
    }).pipe(over(layer))
  })
})
