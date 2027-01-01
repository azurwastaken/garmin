// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Effect } from 'effect'
import { HtmlLocator } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import { appOver, opened } from '../food/testing.ts'
import { eatenBefore, TODAY, weightOf } from '../nutrition/testing.ts'
import { drawn } from '../testing.ts'

// The proteins eaten over the 28 days before today, through the whole app

const PROTEINS = '/nutrition/proteines'
const paper = Locator.className('plate-paper')

// What makes a day count, then the way back: the same whatever the count
const COUNTS =
  'Une journée compte si les protéines sont indiquées pour chaque aliment et si le total atteint au moins 50 % des calories prévues hors séance.Retour au poids'

describe('the proteins', () => {
  test.effect('are the mean of the days noted, between the two days it says', () => {
    const { layer } = appOver(PROTEINS, weightOf({ food: eatenBefore(TODAY, 12, 96) }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(HtmlLocator.role('heading', { name: 'Protéines', level: 1 })).toExist()
      assert.strictEqual(play.root.head().title, 'Protéines · Health')
      // Today, not over yet, is left out
      assert.deepStrictEqual(drawn(play, Locator.tag('main')), [
        'Protéines',
        'Du 30 novembre au 27 décembre',
        '‹utensils› Les 28 derniers jours',
        'Moyenne des jours notés',
        'Moyenne par jour 96 g',
        '12 jours de repas notés. Les 16 autres jours ne comptent pas dans la moyenne.',
        'Une journée compte si les protéines sont indiquées pour chaque aliment et si le total atteint au moins 50 % des calories prévues hors séance.',
        '‹arrow-left› Retour au poids',
      ])
      yield* play
        .expect(HtmlLocator.role('link', { name: 'Retour au poids' }))
        .toHaveAttribute('href', '/nutrition')
    }).pipe(over(layer))
  })

  const MEAN = 'Moyenne des jours notésMoyenne par jour 96 g'
  const PLAN = 'Repère du planPrévu par le plan 100 g'
  const SOON = 'La moyenne sera disponible à partir de 7 jours.'
  test.effect.each([
    { days: 0, says: `${PLAN}Aucun jour de repas noté. ${SOON}` },
    { days: 1, says: `${PLAN}1 jour de repas noté. ${SOON}` },
    { days: 6, says: `${PLAN}6 jours de repas notés. ${SOON}` },
    {
      days: 7,
      says: `${MEAN}7 jours de repas notés. Les 21 autres jours ne comptent pas dans la moyenne.`,
    },
    {
      days: 27,
      says: `${MEAN}27 jours de repas notés. L’autre jour ne compte pas dans la moyenne.`,
    },
    { days: 28, says: `${MEAN}28 jours de repas notés.` },
  ])('are the plan’s until seven days are noted: $days', ({ days, says }) => {
    const { layer } = appOver(PROTEINS, weightOf({ food: eatenBefore(TODAY, days, 96) }))
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(paper).toHaveText(`Les 28 derniers jours${says}${COUNTS}`)
    }).pipe(over(layer))
  })

  test.effect('have their title over a weight that does not load', () => {
    const { layer, server } = appOver(PROTEINS, weightOf())
    server.down = true
    return Effect.gen(function* () {
      const play = yield* opened
      yield* play.expect(HtmlLocator.role('heading', { name: 'Protéines', level: 1 })).toExist()
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Les protéines ne se chargent pas.')
    }).pipe(over(layer))
  })
})
