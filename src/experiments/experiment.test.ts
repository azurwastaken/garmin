import { Array as Arr, Result, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { PIANO } from '../goals/testing.ts'

import {
  createdExperiment,
  decidedExperiment,
  ExperimentInputJson,
  ExperimentsJson,
  experimentTyped,
} from './experiment.ts'
import type { Experiment, ExperimentInput, ExperimentList, TypedExperiment } from './experiment.ts'
import { COFFEE, trialOf } from './testing.ts'

// What is on file of the trials, and what the form refuses

const noon = (day: string) => Date.parse(`${day}T11:00:00.000Z`)
const inputOf = (extra: Partial<ExperimentInput> = {}): ExperimentInput => {
  const { id: _id, decision: _decision, ...input } = trialOf()
  return { ...input, ...extra }
}
const dropped = (on: string): Partial<Experiment> => ({
  decision: { to: 'dropped', on, note: null },
})

describe('a trial saved', () => {
  const saved = (current: ExperimentList | null, input: Partial<ExperimentInput>, day: string) =>
    Result.map(createdExperiment(current, inputOf(input), noon(day)), ({ next }) => next)
  const alone = (day: string, others: ExperimentList = [trialOf()]) =>
    Result.isSuccess(saved(others, { from: day }, '2026-11-02'))

  test('keeps what was written, under an id of its own, with no decision', () => {
    const first = Result.getOrThrow(createdExperiment(null, inputOf(), noon('2026-11-16')))
    const id = instantOf(noon('2026-11-16'))
    expect(first).toStrictEqual({ next: [{ ...trialOf(), id }], answer: { ...trialOf(), id } })
    // Two in the same instant
    const other = saved(first.next, { from: '2026-11-30' }, '2026-11-16')
    expect(Arr.map(Result.getOrThrow(other), (one) => one.id)).toStrictEqual([
      id,
      instantOf(noon('2026-11-16') + 1),
    ])
  })

  test('shares no day with another, but those left by one dropped on the way', () => {
    // Fourteen days, against those from the 16th to the 29th
    expect(alone('2026-11-02')).toBe(true)
    expect(alone('2026-11-03')).toBe(false)
    expect(alone('2026-11-29')).toBe(false)
    expect(alone('2026-11-30')).toBe(true)
    const stopped = [trialOf(dropped('2026-11-20'))]
    expect(alone('2026-11-19', stopped)).toBe(false)
    expect(alone('2026-11-20', stopped)).toBe(true)
    expect(saved([trialOf()], { from: '2026-11-29' }, '2026-11-20')).toStrictEqual(
      Result.fail(
        'Essaie un seul changement à la fois. «\u00A0Le dernier café avant 14 h\u00A0» dure jusqu’au 29 novembre.'
      )
    )
  })

  test('is not over already', () => {
    expect(Result.isSuccess(saved(null, {}, '2026-11-29'))).toBe(true)
    expect(saved(null, {}, '2026-11-30')).toStrictEqual(
      Result.fail('Cet essai serait déjà terminé. Choisis un premier jour plus récent.')
    )
  })
})

describe('a decision', () => {
  const other = trialOf({ id: PIANO, from: '2026-12-14' })
  const decided = (
    to: 'dropped' | 'kept',
    day: string,
    one: Experiment = trialOf(),
    note: string | null = null
  ) => decidedExperiment([one, other], one.id, { to, note }, noon(day))

  test('keeps a trial from the day after its last one', () => {
    expect(decided('kept', '2026-11-29')).toStrictEqual(
      Result.fail('Tu pourras décider à partir du 30 novembre.')
    )
    const kept = trialOf({ decision: { to: 'kept', on: '2026-11-30', note: 'Je garde.' } })
    expect(decided('kept', '2026-11-30', trialOf(), 'Je garde.')).toStrictEqual(
      Result.succeed({ next: [kept, other], answer: kept })
    )
  })

  test('drops it any day, without a trace the day it was saved or up to its first', () => {
    const left = (day: string, one: Experiment = trialOf()) =>
      Arr.map(Result.getOrThrow(decided('dropped', day, one)).next, (trial) => trial.id)
    expect(decided('dropped', '2026-11-17')).toStrictEqual(
      Result.succeed({
        next: [trialOf(dropped('2026-11-17')), other],
        answer: trialOf(dropped('2026-11-17')),
      })
    )
    const early = trialOf({ id: instantOf(noon('2026-11-10')) })
    expect(left('2026-11-12', early)).toStrictEqual([PIANO])
    expect(left('2026-11-16', early)).toStrictEqual([PIANO])
    expect(left('2026-11-17', early)).toStrictEqual([early.id, PIANO])
    // Its first day already past as it was saved
    const late = trialOf({ id: instantOf(noon('2026-11-20')) })
    expect(left('2026-11-20', late)).toStrictEqual([PIANO])
    expect(left('2026-11-21', late)).toStrictEqual([late.id, PIANO])
  })

  test('is taken once, of a trial that is there', () => {
    expect(decided('dropped', '2026-12-01', trialOf(dropped('2026-11-20')))).toStrictEqual(
      Result.fail('Une décision a déjà été prise pour cet essai.')
    )
    expect(
      decidedExperiment([other], COFFEE, { to: 'dropped', note: null }, noon('2026-11-20'))
    ).toStrictEqual(Result.fail('Cet essai n’existe plus.'))
  })
})

describe('the length of a trial', () => {
  const reads = (input: Partial<ExperimentInput>) => Schema.is(ExperimentInputJson)(inputOf(input))

  test('gives its measure as many days as it takes, 56 at most', () => {
    expect(reads({ days: 10 })).toBe(true)
    expect(reads({ days: 9 })).toBe(false)
    expect(reads({ days: 7, measure: { metric: 'steps' } })).toBe(true)
    expect(reads({ days: 9, measure: { metric: 'weight_slope' } })).toBe(false)
    expect(reads({ days: 6, measure: { metric: 'steps' } })).toBe(false)
    expect(reads({ days: 57 })).toBe(false)
    expect(reads({ baseline_days: 13 })).toBe(false)
    expect(reads({ baseline_days: 14 })).toBe(true)
  })

  test('is not asked again of what is on file', () => {
    expect(Schema.is(ExperimentsJson)([trialOf({ days: 9 })])).toBe(true)
  })
})

describe('the form', () => {
  const typed: TypedExperiment = {
    title: ' Le dernier café avant 14 h ',
    intervention: 'Je prends mon dernier café avant 14 h.',
    hypothesis: 'Mon score de sommeil sera-t-il plus élevé ?',
    metric: 'sleep_score',
    goal: '',
    from: '2026-11-16',
    days: '14',
    baseline_days: '28',
  }
  const lacks = (extra: Partial<TypedExperiment>) =>
    Result.match(experimentTyped({ ...typed, ...extra }), {
      onFailure: ({ field, message }) => [field, message],
      onSuccess: () => null,
    })

  test('gives what is written, trimmed', () => {
    expect(experimentTyped(typed)).toStrictEqual(Result.succeed(inputOf()))
    const goal = { metric: 'goal_volume', goal: PIANO } as const
    expect(experimentTyped({ ...typed, ...goal })).toStrictEqual(
      Result.succeed(inputOf({ measure: goal }))
    )
    // The goal once chosen, then another measure
    expect(experimentTyped({ ...typed, goal: PIANO })).toStrictEqual(Result.succeed(inputOf()))
  })

  test('refuses one thing at a time, in the order of its fields', () => {
    const none = { ...typed, title: ' ', intervention: '', hypothesis: '', from: '', days: '' }
    const goal = { metric: 'goal_adherence' } as const
    const all = { ...none, ...goal, baseline_days: '' }
    expect(lacks(all)).toStrictEqual(['title', 'Nomme ton essai.'])
    const named = { ...all, title: 'x' }
    expect(lacks(named)).toStrictEqual(['intervention', 'Indique ce que tu vas changer.'])
    const changed = { ...named, intervention: 'x' }
    expect(lacks(changed)).toStrictEqual(['hypothesis', 'Indique ce que tu souhaites vérifier.'])
    const asked = { ...changed, hypothesis: 'x' }
    expect(lacks(asked)).toStrictEqual(['goal', 'Choisis un objectif.'])
    const judged = { ...asked, goal: PIANO }
    expect(lacks(judged)).toStrictEqual(['from', 'Choisis une date.'])
    const dated = { ...judged, from: '2026-11-16' }
    expect(lacks(dated)).toStrictEqual(['days', 'Choisis entre 7 et 56 jours.'])
    expect(lacks({ ...dated, days: '7' })).toStrictEqual([
      'baseline_days',
      'Choisis entre 14 et 56 jours.',
    ])
    expect(lacks({ ...dated, days: '7', baseline_days: '14' })).toBeNull()
  })

  test('takes whole days, as many as its measure asks', () => {
    const days = ['days', 'Choisis entre 10 et 56 jours.']
    expect(Arr.map(['9', '57', '14,5', 'x'], (length) => lacks({ days: length }))).toStrictEqual(
      Arr.replicate(days, 4)
    )
    expect(lacks({ days: '56' })).toBeNull()
    const reference = ['baseline_days', 'Choisis entre 14 et 56 jours.']
    expect(Arr.map(['13', '57'], (length) => lacks({ baseline_days: length }))).toStrictEqual(
      Arr.replicate(reference, 2)
    )
    expect(lacks({ baseline_days: '56' })).toBeNull()
  })
})
