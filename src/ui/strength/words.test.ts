import { assert, describe, test } from '@effect/vitest'

import type { LoggedSet } from '../../strength/log.ts'
import type { Step } from '../../strength/steps.ts'
import type { RunExercise } from '../../strength/strength.ts'

import {
  firstTempoSaid,
  holdWords,
  listed,
  loadChanges,
  planWords,
  summaryWords,
  tempoWords,
  whereLabel,
} from './words.ts'

const step = (key: string, block: Step['block'], exercise: string): Step => ({
  key,
  block,
  exercise,
  name: exercise,
  cue: '',
  set: 1,
  sets: 2,
  round: null,
  side: null,
  reps: 10,
  seconds: null,
  tempo: null,
  rest_s: 60,
  logged: block === 'main',
  demo: null,
})

describe('whereLabel', () => {
  const steps = [
    step('w', 'warmup', 'march'),
    step('a1', 'main', 'squat'),
    step('a2', 'main', 'squat'),
    step('b1', 'main', 'lunge'),
    step('c', 'cooldown', 'calf'),
  ]

  test('counts the session’s own exercises, and names a drill’s block', () => {
    assert.strictEqual(whereLabel(steps, 0), 'Échauffement')
    assert.strictEqual(whereLabel(steps, 2), 'Exercice 1 sur 2')
    assert.strictEqual(whereLabel(steps, 3), 'Exercice 2 sur 2')
    assert.strictEqual(whereLabel(steps, 4), 'Étirements')
    assert.strictEqual(whereLabel(steps, 9), '')
  })
})

describe('planWords', () => {
  test('says the exercises and the minutes, the guided drills with them', () => {
    assert.strictEqual(
      planWords(6, 9, 69),
      '6 exercices, environ 69 minutes, échauffement et étirements guidés compris.'
    )
    assert.strictEqual(planWords(1, 0, 1), '1 exercice, environ 1 minute.')
    assert.strictEqual(planWords(0, 8, 11), '8 postures guidées, environ 11 minutes.')
  })
})

describe('the end', () => {
  const exercise = (id: string, kg: number | null, basis: RunExercise['advice']['basis']) =>
    ({
      id,
      name: id === 'a' ? 'Fente bulgare' : 'Soulevé de terre',
      advice: { kg, basis },
    }) as RunExercise
  const set = (id: string, weight: number | null) =>
    ({ exercise: id, weight_kg: weight }) as LoggedSet
  const exercises = { a: exercise('a', 12, 'hold'), b: exercise('b', 50, 'up') }

  test('finds the exercises done heavier, and those done lighter than planned', () => {
    assert.deepStrictEqual(loadChanges([set('a', 12), set('a', 14), set('b', 50)], exercises), {
      loaded: true,
      heavier: ['Fente bulgare', 'Soulevé de terre'],
      lighter: [],
    })
    assert.deepStrictEqual(loadChanges([set('a', 12), set('b', 47.5)], exercises), {
      loaded: true,
      heavier: [],
      lighter: ['Soulevé de terre'],
    })
    assert.deepStrictEqual(loadChanges([set('a', 12), set('a', 10)], exercises), {
      loaded: true,
      heavier: [],
      lighter: ['Fente bulgare'],
    })
    assert.deepStrictEqual(loadChanges([set('a', null), set('c', 20)], exercises), {
      loaded: false,
      heavier: [],
      lighter: [],
    })
  })

  test('says what was done and how the loads changed', () => {
    const none = { loaded: true, heavier: [], lighter: [] }
    assert.strictEqual(summaryWords(0, none), 'Aucune série notée, rien à enregistrer.')
    assert.strictEqual(summaryWords(1, none), '1 série notée. Mêmes charges que prévu.')
    assert.strictEqual(
      summaryWords(22, {
        loaded: true,
        heavier: ['Fente bulgare', 'Soulevé de terre'],
        lighter: [],
      }),
      '22 séries notées. Plus lourd en fente bulgare et soulevé de terre.'
    )
  })

  // Lighter sets were « Mêmes charges que prévu. »
  test('never says the loads were as planned after lighter sets', () => {
    assert.strictEqual(
      summaryWords(4, loadChanges([set('a', 14), set('b', 40)], exercises)),
      '4 séries notées. Plus lourd en fente bulgare. Plus léger en soulevé de terre.'
    )
  })

  // A session without a load was « Mêmes charges que prévu. »
  test('says nothing of the loads after a session without one', () => {
    const bodyweight = loadChanges([set('a', null), set('b', null)], exercises)
    assert.isFalse(bodyweight.loaded)
    assert.strictEqual(summaryWords(2, bodyweight), '2 séries notées.')
  })

  // A first time on an exercise, its load to test, was « Mêmes charges que prévu. »
  test('says nothing of the loads after loads nothing was planned for', () => {
    const first = loadChanges([set('t', 20), set('t', 20)], { t: exercise('t', null, 'test') })
    assert.isFalse(first.loaded)
    assert.strictEqual(summaryWords(2, first), '2 séries notées.')
  })

  test('lists names inside a sentence', () => {
    assert.strictEqual(listed([]), '')
    assert.strictEqual(listed(['Pont']), 'pont')
    assert.strictEqual(listed(['A', 'B', 'C']), 'a, b et c')
  })
})

describe('holdWords', () => {
  test('says whole minutes as such, else the seconds', () => {
    assert.strictEqual(holdWords(30), '30 s')
    assert.strictEqual(holdWords(90), '90 s')
    assert.strictEqual(holdWords(300), '5 min')
  })
})

describe('tempoWords', () => {
  test('says the three figures of a tempo, and nothing of another shape', () => {
    assert.strictEqual(
      tempoWords('3-0-3'),
      '3\u00A0s pour descendre, 0\u00A0s en bas, 3\u00A0s pour remonter'
    )
    assert.isNull(tempoWords(null))
    assert.isNull(tempoWords('lent'))
    assert.isNull(tempoWords('3-0'))
  })

  test('the first tempo of a session, said once', () => {
    assert.strictEqual(
      firstTempoSaid([null, '4-0-1', '3-0-3']),
      'Tempo 4-0-1, 4\u00A0s pour descendre, 0\u00A0s en bas, 1\u00A0s pour remonter.'
    )
    assert.isNull(firstTempoSaid([null]))
  })
})
