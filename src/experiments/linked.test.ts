import { describe, expect, test } from 'vitest'

import { readOf } from '../goals/adherence.ts'
import type { Action, Goal } from '../goals/goal.ts'
import { DOSE, knownOn, methodOf, PIANO, pianoGoal, playing, SING } from '../goals/testing.ts'

import { moveOf, offeredIn } from './linked.ts'

// What a change kept would put in its goal, the piano played after the coffee

const reads = (extra: Partial<Goal> = {}) => [readOf(pianoGoal(extra), knownOn('2026-11-30'))]
const JUDGED = { metric: 'goal_adherence', goal: PIANO } as const
const cueOf = (intervention: string, ...actions: ReadonlyArray<Action>) =>
  moveOf({ intervention, measure: JUDGED }, reads({ method: methodOf(actions) }))?.to.cue ?? null

const NOON = 'Je joue après le déjeuner.'

describe('the goals a trial can be judged by', () => {
  test('are those open, with a method', () => {
    const offers = (extra: Partial<Goal>) => offeredIn(reads(extra)).length
    expect(offers({})).toBe(1)
    expect(offers({ state: { kind: 'reached', on: '2026-11-15' } })).toBe(0)
    expect(offers({ method: null })).toBe(0)
  })
})

describe('a change kept', () => {
  test('moves the action of its goal to the moment it names, the rest of it as it was', () => {
    expect(moveOf({ intervention: NOON, measure: JUDGED }, reads())).toStrictEqual({
      goal: PIANO,
      action: playing(),
      to: { text: 'Jouer', cue: 'après le déjeuner', per_week: 5, check: null, dose: DOSE },
    })
    expect(cueOf(NOON, playing({ dose: null }))).toBe('après le déjeuner')
    expect(cueOf('Je joue APRÈS LE DINER, au calme', playing())).toBe('après le dîner')
    for (const said of ['Après le petit-déjeuner, je joue', 'Je joue après  le petit déjeuner.']) {
      expect(cueOf(said, playing({ cue: 'à 20:00' }))).toBe('après le petit-déjeuner')
    }
  })

  test('moves nothing when it names no moment, or two', () => {
    expect(cueOf('Je joue vingt minutes.', playing())).toBeNull()
    expect(cueOf('Je joue le midi.', playing())).toBeNull()
    expect(cueOf('Je joue après le dîner et non après le déjeuner.', playing())).toBeNull()
  })

  test('moves nothing already there, nor at no moment', () => {
    expect(cueOf(NOON, playing({ cue: 'après le déjeuner' }))).toBeNull()
    expect(cueOf('Je joue après le petit-déjeuner.', playing())).toBeNull()
    expect(cueOf(NOON, playing({ cue: 'quand je pose mes clés' }))).toBeNull()
  })

  test('moves none of two actions, one there already or not', () => {
    const sing = playing({ id: SING, text: 'Chanter' })
    expect(cueOf(NOON, playing(), sing)).toBeNull()
    expect(cueOf(NOON, playing({ cue: 'après le déjeuner' }), sing)).toBeNull()
    expect(cueOf(NOON, playing({ cue: 'quand je pose mes clés' }), sing)).toBeNull()
  })

  test('moves nothing of a goal it is not judged by, or that is not offered', () => {
    expect(moveOf({ intervention: NOON, measure: { metric: 'sleep_h' } }, reads())).toBeNull()
    expect(moveOf({ intervention: NOON, measure: { ...JUDGED, goal: SING } }, reads())).toBeNull()
    expect(moveOf({ intervention: NOON, measure: JUDGED }, [])).toBeNull()
  })
})
