// @vitest-environment happy-dom
import { assert, describe, it as test } from '@effect/vitest'
import { Array as Arr, Effect, Layer } from 'effect'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { over } from '../../../test/over.ts'
import type { WeekSets } from '../../strength/week-sets.ts'
import { NO_SETS, viewOf } from '../strength/testing.ts'
import { apiOf } from '../testing.ts'

import { StrengthMusclesPage } from './strength-muscles-page.ts'

// A week's sets by muscle, made up

const GROUPS: WeekSets['groups'] = [
  { group: 'back', label: 'Dos', sets: 9 },
  { group: 'biceps', label: 'Biceps', sets: 4.5 },
  { group: 'triceps', label: 'Triceps', sets: 1 },
]

const shown = (sets: Partial<WeekSets>) => {
  const view = viewOf('gym')
  const history = { ...view.history, sets: { ...NO_SETS, ...sets } }
  return HtmlPlay.make(StrengthMusclesPage, {}).pipe(
    over(
      apiOf({ Strength: () => Effect.succeed({ ...view, history }) }).pipe(
        Layer.provideMerge(TestHost.layer())
      )
    )
  )
}

const rows = Locator.inside(Locator.className('muscles'), Locator.tag('li'))

describe('the week’s sets by muscle', () => {
  test.effect('a row a muscle, its bar against the one worked most', () =>
    Effect.gen(function* () {
      const play = yield* shown({ groups: GROUPS })
      yield* play
        .expect(HtmlLocator.role('heading', { name: 'Séries de la semaine', level: 1 }))
        .toExist()
      yield* play.expect(Locator.className('lead')).toHaveText('Du 7 au 13 décembre')
      assert.deepStrictEqual(
        Arr.map(play.root.all(rows), (row) => Locator.textOf(row)),
        ['Dos, 9 séries', 'Biceps, 4,5 séries', 'Triceps, 1 série']
      )
      assert.deepStrictEqual(
        Arr.map(
          play.root.all(Locator.inside(rows, Locator.tag('i'))),
          ({ attrs }) => attrs?.['style']
        ),
        ['--share:100%', '--share:50%', `--share:${100 / 9}%`]
      )
      yield* play.expect(Locator.className('gym-note')).toBeAbsent()
    })
  )

  test.effect.each([
    {
      name: 'some are of exercises the app does not know',
      sets: { groups: GROUPS, unknown: 2 },
      says: '2 séries ne figurent pas dans le graphique. L’app ne reconnaît pas les exercices concernés.',
    },
    {
      name: 'the only one is',
      sets: { unknown: 1 },
      says: '1\u00A0série ne figure pas dans le graphique. L’app ne reconnaît pas l’exercice concerné.',
    },
    { name: 'there is none yet', sets: {}, says: 'Pas encore de série cette semaine.' },
  ])('says what the bars do not: $name', ({ sets, says }) =>
    Effect.gen(function* () {
      const play = yield* shown(sets)
      const [card] = play.root.all(Locator.className('gym-card'))
      const words = card === undefined ? '' : Locator.textOf(card)
      // Under the bars, or alone
      if (sets.groups === undefined) {
        assert.strictEqual(words, `Séries par muscle${says}`)
      } else {
        assert.include(words, `Triceps, 1 série${says}Séries de travail hors séries faciles.`)
      }
    })
  )
})
