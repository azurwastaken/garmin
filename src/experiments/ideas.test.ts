import { Array as Arr, Option, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { readOf } from '../goals/adherence.ts'
import type { Read } from '../goals/adherence.ts'
import type { Goal } from '../goals/goal.ts'
import { knownOn, PIANO, pianoGoal, PLAY, SING, ticksFrom } from '../goals/testing.ts'
import type { Measured, Recovery } from '../sleep-insights.ts'

import { choicesOf, ideasIn, ideasQuestion, leavingOf } from './ideas.ts'
import type { Asked, Choice } from './ideas.ts'
import { offeredIn } from './linked.ts'
import type { Reads } from './reading.ts'
import { readsOn, rowsOf, trialOf } from './testing.ts'

// What Claude is asked, on Sunday the 22nd of November 2026, and what is made of its answer

const TODAY = '2026-11-22'
const reads = (extra: Partial<Goal> = {}): Read => readOf(pianoGoal(extra), knownOn(TODAY))

describe('the measures it may choose', () => {
  const names = (choices: ReadonlyArray<Choice>) =>
    Arr.map(choices, ({ measure, goal }) => [measure.metric, goal])

  test('are those with ten days measured among the last 28', () => {
    const offered = (extra: Partial<Reads>) => names(choicesOf(readsOn(TODAY, extra), []))
    // A night is read on the morning after its day: the first of the 28 days on the 26th of October
    const nights = (from: string, to: string) =>
      offered({ daily: rowsOf(from, to, 'sleep_score', [70]) })
    expect(nights('2026-10-26', '2026-11-04')).toStrictEqual([['sleep_score', null]])
    expect(nights('2026-10-25', '2026-11-03')).toStrictEqual([])
    // Steps on their own day, today's not over
    const steps = (from: string, to: string) =>
      offered({ daily: rowsOf(from, to, 'steps', [8000]) })
    expect(steps('2026-11-12', '2026-11-21')).toStrictEqual([['steps', null]])
    expect(steps('2026-11-13', '2026-11-22')).toStrictEqual([])
  })

  test('are two for each goal a trial can be judged by, not for one closed since', () => {
    const closed = reads({
      id: SING,
      title: 'Chanter',
      state: { kind: 'reached', on: '2026-11-15' },
    })
    const goals = [closed, reads()]
    expect(names(choicesOf(readsOn(TODAY, { goals }), offeredIn(goals)))).toStrictEqual([
      ['goal_adherence', 'Apprendre le piano'],
      ['goal_volume', 'Apprendre le piano'],
    ])
  })
})

const measured = (n: number, mean: number): Measured => ({ kind: 'measured', n, mean, ci95: 2 })
const FEW: Measured = { kind: 'few', n: 0 }
// Its score, and what must not leave: the heart's
const recovery = (score: Measured): Recovery => ({
  score,
  hrv: measured(20, 51),
  resting_hr: measured(20, 49),
  body_battery: FEW,
  readiness: FEW,
})
const REGULARITY = {
  bed_sd: { kind: 'measured', nights: 60, minutes: 48 },
  wake_sd: { kind: 'measured', nights: 60, minutes: 35 },
  social_jetlag: { kind: 'few', weekend: 2, weekday: 40 },
  weekdays: [{ evening: 0, label: 'lundi', nights: 9, bed_min: 690, score: measured(9, 71) }],
} as const
const SLEEP: Asked['sleep'] = {
  nights: 60,
  bedtime: [
    {
      label: 'avant 23:30',
      nights: 20,
      median_s: 27_000,
      recovery: recovery(measured(20, 78)),
      from_min: null,
      to_min: 690,
    },
  ],
  duration: [
    {
      label: '7 h à 7 h 30',
      nights: 25,
      median_s: 26_000,
      recovery: recovery(measured(25, 76)),
      from_s: 25_200,
      to_s: 27_000,
    },
  ],
  regularity: REGULARITY,
}
const SCORE_GAP = {
  kind: 'compared',
  key: 'sleep_score',
  high: { n: 12, mean: 68 },
  low: { n: 30, mean: 74 },
  diff: -6,
} as const
const CAFFEINE: Asked['caffeine'] = {
  kind: 'compared',
  high: 12,
  low: 30,
  metrics: [SCORE_GAP, { ...SCORE_GAP, key: 'hrv' }, { ...SCORE_GAP, key: 'resting_hr' }],
}
// Skipped on three days of the last 28, once without a reason, and once long before
const SKIPS = [
  { action: PLAY, day: '2026-10-07', why: 'tired' as const },
  { action: PLAY, day: '2026-11-17', why: 'no_time' as const },
  { action: PLAY, day: '2026-11-18', why: 'no_time' as const },
  { action: PLAY, day: '2026-11-19', why: null },
]
const CHOICES: ReadonlyArray<Choice> = [
  { measure: { metric: 'sleep_score' }, goal: null },
  { measure: { metric: 'goal_volume', goal: PIANO }, goal: 'Apprendre le piano' },
]
const TRIED = trialOf({ decision: { to: 'kept', on: '2026-11-30', note: 'Je dors mieux.' } })

const asked = (extra: Partial<Asked> = {}): Asked => ({
  choices: CHOICES,
  goals: [reads({ ticks: ticksFrom('2026-11-16', 'k'), skips: SKIPS })],
  sleep: SLEEP,
  caffeine: CAFFEINE,
  tried: [TRIED],
  ...extra,
})

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown))

describe('the question', () => {
  const sent = (extra: Partial<Asked> = {}) =>
    Option.getOrThrow(decodeJson(ideasQuestion(asked(extra)).text))

  test('sends counts, scores and habits, never a night, a heart, a note nor a result', () => {
    expect(sent()).toStrictEqual({
      measures: [
        { number: 1, metric: 'sleep_score', goal: null },
        { number: 2, metric: 'goal_volume', goal: 'Apprendre le piano' },
      ],
      sleep: {
        nights: 60,
        by_bedtime: [{ label: 'avant 23:30', nights: 20, score: measured(20, 78) }],
        by_duration: [{ label: '7 h à 7 h 30', nights: 25, score: measured(25, 76) }],
        regularity: REGULARITY,
      },
      caffeine_left_at_bedtime: {
        nights_with_much: 12,
        nights_with_little: 30,
        score: [SCORE_GAP],
      },
      goals: [
        {
          title: 'Apprendre le piano',
          actions: [
            {
              text: 'Jouer',
              cue: 'après le café',
              per_week: 5,
              skipped_28_days: [{ why: 'no_time', times: 2 }],
            },
          ],
        },
      ],
      tried: [
        {
          title: 'Le dernier café avant 14 h',
          intervention: 'Je prends mon dernier café avant 14 h.',
          metric: 'sleep_score',
          decision: 'kept',
        },
      ],
    })
  })

  test('says how few nights had caffeine left, and nothing of it while its part is off', () => {
    const few = { kind: 'too-few', high: 2, low: 40, needed: 5 } as const
    expect(sent({ caffeine: few })).toMatchObject({
      caffeine_left_at_bedtime: { nights_with_much: 2, nights_with_little: 40, score: [] },
    })
    expect(sent({ caffeine: null, goals: [], tried: [] })).toMatchObject({
      caffeine_left_at_bedtime: null,
      goals: [],
      tried: [],
    })
  })

  test('takes three ideas, each by one of the measures listed, over 14 or 28 days', () => {
    const idea = {
      title: 'Jouer après le déjeuner',
      intervention: 'Je joue après le déjeuner.',
      hypothesis: 'Est-ce que je jouerai plus souvent ?',
      measure: 2,
      days: 14,
    }
    const takes = (...ideas: ReadonlyArray<object>) =>
      Schema.is(ideasQuestion(asked()).answer)({ ideas })
    expect(takes(idea, { ...idea, measure: 1, days: 28 }, idea)).toBe(true)
    expect(takes(idea, idea)).toBe(false)
    expect(takes(idea, idea, idea, idea)).toBe(false)
    expect(takes(idea, idea, { ...idea, measure: 3 })).toBe(false)
    expect(takes(idea, idea, { ...idea, measure: 0 })).toBe(false)
    expect(takes(idea, idea, { ...idea, days: 21 })).toBe(false)
    expect(takes(idea, idea, { ...idea, title: '' })).toBe(false)
  })
})

describe('what leaves', () => {
  test('is named, each part of it that is not empty', () => {
    const { goals, tried } = asked()
    expect(leavingOf({ goals, tried, caffeine: true })).toStrictEqual([
      'tes données de sommeil et de caféine',
      'tes objectifs et leurs actions',
      'les raisons de tes séances manquées',
      'tes essais',
    ])
    expect(leavingOf({ goals: [reads()], tried: [], caffeine: false })).toStrictEqual([
      'tes données de sommeil',
      'tes objectifs et leurs actions',
    ])
    expect(leavingOf({ goals: [], tried: [], caffeine: false })).toStrictEqual([
      'tes données de sommeil',
    ])
  })
})

describe('an idea', () => {
  test('has the measure of its number', () => {
    const idea = {
      title: 'Jouer',
      intervention: 'Je joue.',
      hypothesis: 'Plus ?',
      days: 14,
    } as const
    const ideas = [
      { ...idea, measure: 2 },
      { ...idea, measure: 1 },
    ]
    expect(ideasIn(CHOICES)({ ideas })).toStrictEqual([
      { ...idea, measure: { metric: 'goal_volume', goal: PIANO } },
      { ...idea, measure: { metric: 'sleep_score' } },
    ])
  })
})
