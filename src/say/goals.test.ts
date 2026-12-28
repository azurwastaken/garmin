import { Array as Arr, Result, Struct } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  DOSE,
  goalView,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from '../goals/testing.ts'

import { goalDrafts, numberedLines, trackedOf } from './goals.ts'
import type { SaidGoals } from './goals.ts'

// The goals in « Dis-moi »: the list whose numbers are all Claude can answer, and each of its entries as
// a draft or why not, on Wednesday 2026-12-23

const TODAY = '2026-12-23'
const known = knownOn(TODAY)

const singing = playing({ id: SING, text: 'Chanter', cue: 'sous la douche', per_week: 3 })
const measure = {
  label: 'Morceaux sus',
  unit: 'morceaux',
  start: 0,
  target: 6,
  values: [
    { day: '2026-11-01', value: 1 },
    { day: '2026-12-22', value: 2 },
  ],
}

// « Jouer », 45 minutes, twenty of them on Tuesday and a whole time on Monday; « Chanter » without a
// dose, done on Tuesday; then the pieces known
const piano = goalView(
  pianoGoal({
    method: methodOf([playing(), Struct.omit(singing, ['dose'])]),
    measure,
    ticks: [
      ...ticksFrom('2026-12-21', 'kt'),
      { action: SING, day: '2026-12-22' },
      // Under the short version: it saves no day, and it is noted all the same
      { action: PLAY, day: '2026-12-20', amount: 4 },
    ],
  }),
  known
)
const tracked = trackedOf([piano])

const nothing: SaidGoals = { goals: [], values: [] }
const played = { n: 1, day: TODAY, done: true, amount: 40, why: null }
const sang = { n: 2, day: TODAY, done: true, amount: null, why: null }
const draftsOf = (answer: Partial<SaidGoals>) =>
  goalDrafts({ ...nothing, ...answer }, tracked, TODAY)
// The drafts alone, without the other days of what they are about
const draftOf = (answer: Partial<SaidGoals>) =>
  Arr.map(Arr.getSuccesses(draftsOf(answer)), (draft) =>
    draft.kind === 'goal_log'
      ? Struct.omit(draft, ['days', 'noted'])
      : Struct.omit(draft, ['noted'])
  )

describe('the list of what can be said of the goals', () => {
  test('numbers the actions ticked by hand and the measures of the open goals alone', () => {
    const read = playing({
      dose: null,
      check: { metric: 'bedtime', before: '23:30' },
    })
    const closed = pianoGoal({ state: { kind: 'reached', on: TODAY }, measure })
    const list = trackedOf([
      goalView(closed, known),
      goalView(pianoGoal({ title: 'Dormir', method: methodOf([read]) }), known),
      goalView(
        pianoGoal({ title: 'Lire', method: null, measure: { ...measure, unit: '' } }),
        known
      ),
      piano,
    ])
    expect(numberedLines(list)).toStrictEqual([
      '1. « Lire », mesure « Morceaux sus »',
      '2. « Apprendre le piano », action « Jouer », après le café, 45 min',
      '3. « Apprendre le piano », action « Chanter », sous la douche, sans quantité',
      '4. « Apprendre le piano », mesure « Morceaux sus », en morceaux',
    ])
    expect(trackedOf([])).toStrictEqual([])
  })

  test('gives the days the view gives, from the first of the present run', () => {
    const [play] = tracked
    expect(play).toMatchObject({ kind: 'goal_log', goal: PIANO, action: PLAY })
    const days = play?.kind === 'goal_log' ? play.days : []
    expect(days).toHaveLength(14)
    expect(Arr.takeRight(days, 2)).toStrictEqual([
      { day: '2026-12-22', dose: DOSE },
      { day: TODAY, dose: DOSE },
    ])
    const since = '2026-12-22'
    const [begun] = trackedOf([
      goalView(pianoGoal({ method: methodOf([playing({ from: since })]) }), known),
    ])
    expect(begun?.kind === 'goal_log' ? Arr.map(begun.days, ({ day }) => day) : []).toStrictEqual([
      since,
      TODAY,
    ])
  })
})

test('the days that hold something already go with each draft, whichever day it is about', () => {
  const noted = [
    [
      // Too small to save its day, and a new write would replace it all the same
      { day: '2026-12-20', amount: 4 },
      // Ticked without an amount: the whole of it
      { day: '2026-12-21', amount: 45 },
      { day: '2026-12-22', amount: 20 },
    ],
    [{ day: '2026-12-22', amount: null }],
    measure.values,
  ]
  expect(Arr.map(tracked, (one) => one.noted)).toStrictEqual(noted)
  const drafts = draftsOf({ goals: [played, sang], values: [{ n: 3, day: TODAY, value: 3 }] })
  expect(Arr.map(Arr.getSuccesses(drafts), (draft) => draft.noted)).toStrictEqual(noted)
})

describe('what is said of a goal, as a draft', () => {
  const play = { kind: 'goal_log', goal: PIANO, action: PLAY, title: 'Apprendre le piano' }

  test('takes a day done with its amount, the whole of it when none was said', () => {
    expect(draftOf({ goals: [played] })).toStrictEqual([
      {
        ...play,
        text: 'Jouer',
        cue: 'après le café',
        day: TODAY,
        dose: DOSE,
        said: { done: true, amount: 40 },
      },
    ])
    expect(draftOf({ goals: [{ ...played, amount: null }] })).toMatchObject([
      { said: { done: true, amount: 45 } },
    ])
  })

  test('takes an action without a dose, and a day skipped with its cause', () => {
    expect(
      draftOf({ goals: [sang, { ...played, done: false, amount: null, why: 'tired' }] })
    ).toMatchObject([
      { action: SING, dose: null, said: { done: true } },
      { action: PLAY, said: { done: false, why: 'tired' } },
    ])
  })

  test('takes a value, of today or of any day before', () => {
    expect(draftOf({ values: [{ n: 3, day: TODAY, value: 3 }] })).toStrictEqual([
      {
        kind: 'goal_value',
        goal: PIANO,
        title: 'Apprendre le piano',
        label: 'Morceaux sus',
        unit: 'morceaux',
        target: 6,
        day: TODAY,
        value: 3,
      },
    ])
    expect(draftOf({ values: [{ n: 3, day: '2026-11-01', value: 0 }] })).toMatchObject([
      { day: '2026-11-01', value: 0 },
    ])
  })

  test.for([
    // Out of the list, or of the other kind
    [{ goals: [{ ...played, n: 0 }] }, 'Une action qui n’est pas dans tes objectifs.'],
    [{ goals: [{ ...played, n: 4 }] }, 'Une action qui n’est pas dans tes objectifs.'],
    [{ goals: [{ ...played, n: 3 }] }, 'Une action qui n’est pas dans tes objectifs.'],
    [{ values: [{ n: 1, day: TODAY, value: 3 }] }, 'Un résultat qui n’est pas dans tes objectifs.'],
    // A day to come, or none at all
    [
      { goals: [{ ...played, day: '2026-12-24' }] },
      'Jouer : une action se note le jour même ou après.',
    ],
    [
      { goals: [{ ...played, day: '2026-02-30' }] },
      'Jouer : une action se note le jour même ou après.',
    ],
    [
      { values: [{ n: 3, day: '2026-12-24', value: 3 }] },
      'Morceaux sus : un résultat se note le jour même ou après.',
    ],
    [
      { values: [{ n: 3, day: '2026-02-30', value: 3 }] },
      'Morceaux sus : un résultat se note le jour même ou après.',
    ],
    // Before the fourteen days of the view
    [
      { goals: [{ ...played, day: '2026-12-09' }] },
      'Jouer : ses jours se notent depuis le jeudi 10 décembre.',
    ],
    // Amounts that cannot be
    [{ goals: [{ ...sang, amount: 20 }] }, 'Chanter : cette action se coche sans quantité.'],
    [{ goals: [{ ...played, amount: 0 }] }, 'Jouer : un nombre, 100\u202F000 au plus.'],
    [
      { goals: [{ ...played, done: false, amount: null }] },
      'Jouer : dis aussi pourquoi tu l’as sautée (oublié, pas le temps, fatigué, trop long, flou).',
    ],
  ] as const)('refuses %j', ([answer, reason]) => {
    expect(draftsOf(answer)).toStrictEqual([Result.fail(reason)])
  })

  // Kept one after the other, 40 minutes then 5 would leave 5
  test('refuses a second entry of one day, which would write over the first', () => {
    const more = { ...played, amount: 5 }
    const three = { n: 3, day: TODAY, value: 3 }
    const drafts = draftsOf({
      goals: [played, more, { ...more, day: '2026-12-22' }, sang],
      values: [three, { ...three, value: 4 }],
    })
    expect(Arr.getFailures(drafts)).toStrictEqual([
      'Jouer : un jour n’a qu’une saisie.',
      'Morceaux sus : un jour n’a qu’une saisie.',
    ])
    expect(Arr.getSuccesses(drafts)).toMatchObject([
      { action: PLAY, day: TODAY, said: { amount: 40 } },
      { action: PLAY, day: '2026-12-22', said: { amount: 5 } },
      { action: SING, day: TODAY },
      { kind: 'goal_value', value: 3 },
    ])
  })

  test('refuses a day before the present run of its action', () => {
    const list = trackedOf([
      goalView(pianoGoal({ method: methodOf([playing({ from: '2026-12-22' })]) }), known),
    ])
    expect(
      goalDrafts({ ...nothing, goals: [{ ...played, day: '2026-12-21' }] }, list, TODAY)
    ).toStrictEqual([Result.fail('Jouer : ses jours se notent depuis le mardi 22 décembre.')])
  })
})
