// @vitest-environment happy-dom
import { describe, expect, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { HtmlLocator, HtmlPlay, TestMediaQueries } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { Goal } from '../../goals/goal.ts'
import { goalDrafts, trackedOf } from '../../say/goals.ts'
import type { SaidGoals } from '../../say/goals.ts'
import {
  GOAL,
  goalsTrackerOf,
  PHONE,
  PIANO,
  PLAY,
  PLAYING,
  READ,
  READING,
  TODAY,
  viewOf,
  WALK,
  WALKING,
} from '../goals/testing.ts'
import { apiOf } from '../testing.ts'

import { SayBox } from './say-box.ts'

// What « Dis-moi » makes of a sentence about the goals: its words, its correction, and what is kept and
// undone, answered by the goals' own functions on Thursday 24 December 2026, at noon

const NOON = Date.parse(`${TODAY}T11:00:00.000Z`)

// « Jouer », 45 minutes and 10 at least, 45 noted on Monday and 10 on Tuesday; then reading: two actions
// without a dose, and its books, 2 on the 10th and 5 on the 20th
const BOOKS: Goal = {
  ...READING,
  title: 'Lire vingt livres',
  measure: {
    label: 'Livres finis',
    unit: 'livres',
    start: 0,
    target: 20,
    values: [
      { day: '2026-12-10', value: 2 },
      { day: '2026-12-20', value: 5 },
    ],
  },
}
const GOALS = [PLAYING, BOOKS]

// Claude's entries, by their number in the list
const done = (n: 1 | 2, amount: number | null, day = TODAY) => ({
  n,
  day,
  done: true,
  amount,
  why: null,
})
const skipped = (n: 1 | 2 | 3, day: string) => ({
  n,
  day,
  done: false,
  amount: null,
  why: 'tired' as const,
})
const books = (value: number, day = TODAY) => ({ n: 4, day, value })

const field = HtmlLocator.role('textbox', { name: 'Dis-moi' })
const button = (name: string) => HtmlLocator.role('button', { name })
const draft = (kind: string) => HtmlLocator.role('listitem', { name: kind })
const inside = (kind: string, name: string) => Locator.inside(draft(kind), button(name))
const amount = HtmlLocator.label('Durée (min)')
const day = HtmlLocator.label('Jour')
const reason = HtmlLocator.role('combobox', { name: 'Raison' })
const alert = HtmlLocator.role('alert')
const foot = Locator.className('say-foot')
const toast = Locator.attr('role', 'status')

const SESSION = 'Objectif · Séance'
const ACTION = 'Objectif · Action'
const ABSENCE = 'Objectif · Absence'
const RESULT = 'Objectif · Résultat'

// The box over the goals, and one whose sentence was sorted in these entries
const boxOf = (said: Partial<SaidGoals>, goals: ReadonlyArray<Goal> = GOALS) => {
  const tracker = goalsTrackerOf(goals)
  const tracked = trackedOf(Arr.map(goals, (goal) => viewOf(goal)))
  const drafts = Arr.getSuccesses(goalDrafts({ goals: [], values: [], ...said }, tracked, TODAY))
  const layer = apiOf({
    SayBox: () => Effect.succeed({ assistant: true, features: ['goals'], about: false }),
    Say: () => Effect.succeed({ drafts, answer: null, dropped: [], at: NOON }),
    TickAction: tracker.calls.TickAction,
    NoteValue: tracker.calls.NoteValue,
  }).pipe(Layer.provideMerge(Layer.merge(TestHost.layer(), TestMediaQueries.layer)))
  const sorted = Effect.gen(function* () {
    const play = yield* HtmlPlay.make(SayBox, {})
    yield* play.press('/')
    yield* play.type(field, 'du piano, et de la lecture')
    yield* play.click(button('Envoyer'))
    return play
  })
  return { tracker, layer, sorted }
}

describe('a goal in « Dis-moi »', () => {
  test.effect('says each kind of draft: its goal, its day, what was done and what it makes', () => {
    const box = boxOf({
      goals: [done(1, 40), done(2, null), skipped(3, '2026-12-23')],
      values: [books(7)],
    })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play
        .expect(draft(SESSION))
        .toHaveText(
          /Apprendre le piano\s*Aujourd’hui · Après le café\s*Jouer · 40 min sur 45\s*Sauvé · La séance compte pour la régularité\./u
        )
      yield* play
        .expect(draft(ACTION))
        .toHaveText(/Lire vingt livres\s*Aujourd’hui · 24 décembre\s*Lire dix pages\s*Fait/u)
      yield* play
        .expect(draft(ABSENCE))
        .toHaveText(
          /Lire vingt livres\s*Hier · 23 décembre\s*Téléphone hors de la chambre\s*Action sautée · Fatigué/u
        )
      yield* play
        .expect(draft(RESULT))
        .toHaveText(
          /Lire vingt livres\s*Aujourd’hui\s*Livres finis · 7 livres sur 20\s*Ce nombre remplace le précédent\./u
        )
      yield* play.expect(draft(RESULT)).toHaveAttribute('data-place', 'ahead')
    }).pipe(over(box.layer))
  })

  test.effect('says the target reached, the short version missed, and a day further back', () => {
    const box = boxOf({
      goals: [done(1, 45), done(1, 5, '2026-12-23'), skipped(3, '2026-12-19')],
    })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      const drafts = HtmlLocator.role('list', { name: 'À garder' })
      yield* play.expect(drafts).toHaveText(/Jouer · 45 min sur 45\s*Cible atteinte\./u)
      yield* play
        .expect(drafts)
        .toHaveText(
          /Hier · Après le café\s*Jouer · 5 min sur 45\s*Sous le minimum de 10 min\.\s*Garder/u
        )
      yield* play.expect(drafts).toHaveText(/Samedi 19 décembre\s*Téléphone hors de la chambre/u)
    }).pipe(over(box.layer))
  })

  test.effect('says what its day holds already, before it is kept', () => {
    const box = boxOf({
      goals: [done(1, 40, '2026-12-22'), done(2, null, '2026-12-23'), skipped(1, '2026-12-21')],
      values: [books(6, '2026-12-20')],
    })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play
        .expect(draft(SESSION))
        .toHaveText(/10 min déjà notées\. La nouvelle durée les remplacera\./u)
      yield* play.expect(draft(ACTION)).toHaveText(/Fait\s*Déjà noté ce jour-là\./u)
      yield* play
        .expect(draft(ABSENCE))
        .toHaveText(
          /Séance sautée · Fatigué\s*Tu as noté 45 min ce jour-là\. Cette absence remplace cette saisie\./u
        )
      yield* play
        .expect(draft(RESULT))
        .toHaveText(/Tu as noté 5 livres ce jour-là\. Ce nombre remplace le précédent\./u)
    }).pipe(over(box.layer))
  })

  test.effect('says that a number replaces another only when it does', () => {
    const fresh = { ...BOOKS, measure: BOOKS.measure && { ...BOOKS.measure, values: [] } }
    const replacesNone = (box: ReturnType<typeof boxOf>) =>
      Effect.gen(function* () {
        const play = yield* box.sorted
        yield* play.expect(draft(RESULT)).toHaveText(/livres sur 20\s*Livres finis à ce jour\.$/u)
      }).pipe(over(box.layer))
    return Effect.all([
      replacesNone(boxOf({ values: [books(7)] }, [PLAYING, fresh])),
      // 5 stands on the 20th, and stays what the goal shows
      replacesNone(boxOf({ values: [books(4, '2026-12-15')] })),
    ])
  })

  test.effect('warns of what its corrected day holds, and no more of the day it left', () => {
    const box = boxOf({ goals: [done(1, 40)], values: [books(7)] })
    const warning = Locator.text('10 min déjà notées. La nouvelle durée les remplacera.')
    return Effect.gen(function* () {
      const play = yield* box.sorted
      const moved = Effect.fnUntraced(function* (kind: string, to: string) {
        yield* play.click(inside(kind, 'Modifier'))
        yield* play.type(day, to)
        yield* play.click(button('Valider la correction'))
      })
      // Read as today, which holds nothing
      yield* play.expect(warning).toBeAbsent()
      yield* moved(SESSION, '2026-12-22')
      yield* play.expect(warning).toExist()
      yield* moved(SESSION, TODAY)
      yield* play.expect(warning).toBeAbsent()

      yield* moved(RESULT, '2026-12-20')
      yield* play.expect(draft(RESULT)).toHaveText(/sur 20\s*Tu as noté 5 livres ce jour-là\./u)
      yield* moved(RESULT, TODAY)
      yield* play.expect(draft(RESULT)).toHaveText(/sur 20\s*Ce nombre remplace le précédent\./u)
    }).pipe(over(box.layer))
  })

  test.effect('offers no day further back than those it knows, any for a measure', () => {
    const box = boxOf({ goals: [done(1, 40)], values: [books(7)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(inside(SESSION, 'Modifier'))
      yield* play.expect(day).toHaveAttribute('min', '2026-12-11')
      yield* play.expect(day).toHaveAttribute('max', TODAY)
      yield* play.click(button('Annuler'))
      yield* play.click(inside(RESULT, 'Modifier'))
      yield* play.expect(day).toHaveAttribute('max', TODAY)
      yield* play.expect(Locator.inside(draft(RESULT), Locator.attr('min'))).toBeAbsent()
    }).pipe(over(box.layer))
  })

  test.effect('corrects a duration and its day in the place of the words, then keeps it', () => {
    const box = boxOf({ goals: [done(1, 40)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(inside(SESSION, 'Modifier'))
      yield* play.expect(Locator.text('Jouer · 40 min sur 45')).toBeAbsent()
      yield* play.expect(amount).toBeFocused()
      yield* play.expect(amount).toHaveValue('40')
      yield* play.expect(day).toHaveValue(TODAY)
      // Not kept half corrected
      yield* play.expect(button('Garder')).toBeAbsent()
      yield* play.expect(foot).toHaveText('Dire autre chose')

      yield* play.type(amount, '45')
      yield* play.type(day, '2026-12-23')
      yield* play.click(button('Valider la correction'))
      yield* play
        .expect(draft(SESSION))
        .toHaveText(/Hier · Après le café\s*Jouer · 45 min sur 45\s*Cible atteinte\./u)
      yield* play.expect(inside(SESSION, 'Modifier')).toBeFocused()
      yield* play.click(button('Garder'))
      expect(box.tracker.called).toStrictEqual([
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-23', done: true, amount: 45 }],
      ])
    }).pipe(over(box.layer))
  })

  test.effect('puts the draft back as it was when its correction is given up', () => {
    const box = boxOf({ goals: [done(1, 40)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      const kept = /Aujourd’hui · Après le café\s*Jouer · 40 min sur 45/u
      yield* play.click(button('Modifier'))
      yield* play.type(amount, '5')
      yield* play.click(button('Annuler'))
      yield* play.expect(draft(SESSION)).toHaveText(kept)
      yield* play.expect(button('Modifier')).toBeFocused()
      // The pencil gives it up too, and nothing typed is left behind
      yield* play.click(button('Modifier'))
      yield* play.expect(amount).toHaveValue('40')
      yield* play.type(amount, '5')
      yield* play.click(button('Modifier'))
      yield* play.expect(draft(SESSION)).toHaveText(kept)
      yield* play.expect(button('Garder')).toExist()
    }).pipe(over(box.layer))
  })

  test.effect('asks of a day what the action asked then', () => {
    // 45 minutes since the 21st, nothing to count before: the same action all along
    const given = {
      ...PLAYING,
      method: PLAYING.method && {
        ...PLAYING.method,
        former: Arr.map(PLAYING.method.actions, (action) => ({
          ...action,
          dose: null,
          until: '2026-12-20',
        })),
        actions: Arr.map(PLAYING.method.actions, (action) => ({ ...action, from: '2026-12-21' })),
      },
    }
    const box = boxOf({ goals: [done(1, 40)] }, [given, BOOKS])
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(button('Modifier'))
      yield* play.type(day, '2026-12-19')
      yield* play.expect(amount).toBeAbsent()
      yield* play.click(button('Valider la correction'))
      yield* play.expect(draft(ACTION)).toHaveText(/Samedi 19 décembre\s*Jouer\s*Fait/u)
      yield* play.click(button('Garder'))
      expect(box.tracker.called).toStrictEqual([
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-19', done: true }],
      ])
    }).pipe(over(box.layer))
  })

  test.effect('says why a correction cannot be, and stays open', () => {
    const box = boxOf({ goals: [done(1, 40)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      const refused = Effect.fnUntraced(function* (why: RegExp | string) {
        yield* play.click(button('Valider la correction'))
        yield* play.expect(alert).toHaveText(why)
      })
      yield* play.click(button('Modifier'))
      yield* play.type(amount, 'beaucoup')
      yield* refused(/^Durée : un nombre, 100\s000 au plus\.$/u)
      yield* play.type(amount, '20,5')
      yield* play.type(day, '2026-12-25')
      yield* refused('Jouer : une action se note le jour même ou après.')
      yield* play.type(day, '2026-12-10')
      yield* refused('Jouer : ses jours se notent depuis le vendredi 11 décembre.')
      yield* play.type(day, '2026-12-11')
      yield* play.click(button('Valider la correction'))
      yield* play.expect(alert).toBeAbsent()
      yield* play
        .expect(draft(SESSION))
        .toHaveText(/Vendredi 11 décembre · Après le café\s*Jouer · 20,5 min sur 45/u)
    }).pipe(over(box.layer))
  })

  test.effect('corrects the day and the reason of an absence, the day alone of an action', () => {
    const box = boxOf({ goals: [skipped(3, '2026-12-23'), done(2, null)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(inside(ABSENCE, 'Modifier'))
      yield* play.expect(draft(ABSENCE)).toHaveText(/Téléphone hors de la chambre · Action sautée/u)
      yield* play.expect(day).toBeFocused()
      yield* play.type(day, '2026-12-21')
      yield* play.expect(reason).toHaveValue('tired')
      yield* play.change(reason, 'too_long')
      yield* play.click(button('Valider la correction'))
      yield* play
        .expect(draft(ABSENCE))
        .toHaveText(/Lundi 21 décembre\s*Téléphone hors de la chambre\s*Action sautée · Trop long/u)
      yield* play.click(inside(ABSENCE, 'Garder'))

      yield* play.click(inside(ACTION, 'Modifier'))
      yield* play.expect(draft(ACTION)).toHaveText(/Lire dix pages · Fait/u)
      yield* play.expect(amount).toBeAbsent()
      yield* play.expect(reason).toBeAbsent()
      yield* play.type(day, '2026-12-20')
      yield* play.click(button('Valider la correction'))
      yield* play.expect(draft(ACTION)).toHaveText(/Dimanche 20 décembre\s*Lire dix pages\s*Fait/u)
      yield* play.click(button('Garder'))
      expect(box.tracker.called).toStrictEqual([
        [
          'TickAction',
          { id: GOAL, action: PHONE, day: '2026-12-21', done: false, why: 'too_long' },
        ],
        ['TickAction', { id: GOAL, action: READ, day: '2026-12-20', done: true }],
      ])
    }).pipe(over(box.layer))
  })

  test.effect('corrects the total of a measure and its day', () => {
    const box = boxOf({ values: [books(7)] })
    const total = HtmlLocator.label('Livres finis à ce jour')
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(button('Modifier'))
      yield* play.expect(total).toBeFocused()
      yield* play.expect(total).toHaveValue('7')
      yield* play.type(total, '')
      yield* play.click(button('Valider la correction'))
      yield* play.expect(alert).toHaveText('Écris un nombre : 71,5.')
      yield* play.type(total, '6')
      yield* play.type(day, '2026-12-20')
      yield* play.click(button('Valider la correction'))
      yield* play
        .expect(draft(RESULT))
        .toHaveText(/Dimanche 20 décembre\s*Livres finis · 6 livres sur 20\s*Tu as noté 5 livres/u)
    }).pipe(over(box.layer))
  })

  test.effect('offers no « Garder » for the draft under correction, nor for all of them', () => {
    const box = boxOf({ goals: [done(1, 40), done(2, null)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(inside(SESSION, 'Modifier'))
      yield* play.expect(inside(SESSION, 'Garder')).toBeAbsent()
      yield* play.expect(inside(ACTION, 'Garder')).toExist()
      yield* play.expect(foot).toHaveText('Dire autre chose')
      yield* play.click(button('Annuler'))
      yield* play.expect(inside(SESSION, 'Garder')).toExist()
      yield* play.expect(button('Tout garder')).toExist()
    }).pipe(over(box.layer))
  })

  test.effect('keeps one entry a day of an action, though a correction makes two', () => {
    const box = boxOf({ goals: [done(1, 40, '2026-12-23'), skipped(1, TODAY)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(inside(ABSENCE, 'Modifier'))
      yield* play.type(day, '2026-12-23')
      yield* play.click(button('Valider la correction'))
      yield* play.click(button('Tout garder'))
      yield* play.expect(draft(ABSENCE)).toHaveText(/Un jour n’a qu’une saisie\./u)
      // Nor alone, once the other is kept
      yield* play.click(button('Garder'))
      expect(box.tracker.called).toStrictEqual([
        ['TickAction', { id: PIANO, action: PLAY, day: '2026-12-23', done: true, amount: 40 }],
      ])
    }).pipe(over(box.layer))
  })

  test.effect('keeps one number a day of a measure, and all else said of that day', () => {
    const box = boxOf(
      {
        goals: [done(2, null), skipped(3, TODAY)],
        values: [books(6, '2026-12-23'), books(7), { n: 5, day: TODAY, value: 3 }],
      },
      [...GOALS, { ...WALKING, measure: BOOKS.measure }]
    )
    const first = Locator.make('the first number', (root) =>
      Arr.take(Locator.all(root, draft(RESULT)), 1)
    )
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(Locator.inside(first, button('Modifier')))
      yield* play.type(day, TODAY)
      yield* play.click(button('Valider la correction'))
      yield* play.click(button('Tout garder'))
      yield* play.expect(draft(RESULT)).toHaveText(/Un jour n’a qu’une saisie\./u)
      yield* play.click(button('Garder'))
      expect(box.tracker.called).toMatchObject([
        ['TickAction', { action: READ }],
        ['TickAction', { action: PHONE }],
        ['NoteValue', { id: GOAL, value: 6 }],
        ['NoteValue', { id: WALK, value: 3 }],
      ])
    }).pipe(over(box.layer))
  })

  test.effect('leaves nothing on a day that had nothing, once what it kept is undone', () => {
    const box = boxOf({
      goals: [done(1, 40), skipped(3, '2026-12-23')],
      values: [books(7)],
    })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      const before = yield* box.tracker.calls.Goals()
      yield* play.click(button('Tout garder'))
      expect(yield* box.tracker.calls.Goals()).not.toStrictEqual(before)
      yield* play.click(button('Annuler'))
      expect(yield* box.tracker.calls.Goals()).toStrictEqual(before)
    }).pipe(over(box.layer))
  })

  test.effect('puts back what its days held, once what it kept is undone', () => {
    const box = boxOf({
      goals: [done(1, 40, '2026-12-22'), skipped(1, '2026-12-21'), done(2, null, '2026-12-23')],
      values: [books(6, '2026-12-20')],
    })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      const before = yield* box.tracker.calls.Goals()
      yield* play.click(button('Tout garder'))
      expect(yield* box.tracker.calls.Goals()).not.toStrictEqual(before)
      yield* play.click(button('Annuler'))
      expect(yield* box.tracker.calls.Goals()).toStrictEqual(before)
    }).pipe(over(box.layer))
  })

  test.effect('puts back the cause of a day it noted as done', () => {
    const box = boxOf({ goals: [done(1, 40)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      const why = { id: PIANO, action: PLAY, day: TODAY, done: false, why: 'tired' as const }
      yield* box.tracker.calls.TickAction(why)
      yield* play.click(button('Garder'))
      yield* play.click(button('Annuler'))
      expect(box.tracker.called.at(-1)).toStrictEqual(['TickAction', why])
    }).pipe(over(box.layer))
  })

  test.effect('counts what it kept of a goal over since as taken back', () => {
    const box = boxOf({ goals: [done(1, 40)], values: [books(7)] })
    return Effect.gen(function* () {
      const play = yield* box.sorted
      yield* play.click(button('Tout garder'))
      yield* play.expect(toast).toHaveText('C’est noté.Annuler')
      yield* box.tracker.calls.SetGoalState({ id: PIANO, to: 'dropped' })
      yield* box.tracker.calls.SetGoalState({ id: GOAL, to: 'dropped' })
      yield* play.click(button('Annuler'))
      // Both asked and both refused: nothing is left to try again
      expect(Arr.map(Arr.takeRight(box.tracker.called, 2), ([call]) => call)).toStrictEqual([
        'NoteValue',
        'TickAction',
      ])
      yield* play.expect(toast).toBeAbsent()
    }).pipe(over(box.layer))
  })
})
