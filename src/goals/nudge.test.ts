import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'

import { judgedOf } from './adherence.ts'
import type { Known } from './adherence.ts'
import type { Challenge, Goal } from './goal.ts'
import type { Front } from './levers.ts'
import { leverNow, nudgeOf } from './nudge.ts'
import {
  goalView,
  knownOn,
  methodOf,
  PIANO,
  pianoGoal,
  PLAY,
  playing,
  SING,
  ticksFrom,
} from './testing.ts'

// The one thing a goal's card says to do next, worked out by hand as of Thursday the 24th of December
// 2026, five times a week

const TODAY = '2026-12-24'

const challenge = (from: string): Challenge => ({
  id: instantOf(Date.parse(`${from}T19:00:00.000Z`)),
  action: PLAY,
  lever: 'move_slot',
  idea: 'Essaie après le déjeuner.',
  from,
})

const nudge = (extra: Partial<Goal>, known: Partial<Known> = {}, front: Front | null = null) => {
  const judged = judgedOf(pianoGoal(extra), knownOn(TODAY, known))
  return judged && nudgeOf(judged, leverNow(judged, front))
}

describe('the one thing to do next', () => {
  // Nothing from Monday to Wednesday: four days left for five times. No cause asked for once let go by
  const LOST = ticksFrom('2026-11-26', 'kkkk... kkkk... kkkk...')
  const letGo = { skips: [{ action: PLAY, day: '2026-12-22', why: null }] }
  const ASK = { kind: 'ask', action: PLAY, day: '2026-12-23' }

  test('a challenge under way, whatever else there is to say', () => {
    const challenges = [challenge('2026-12-14'), challenge('2026-12-21')]
    expect(nudge({ ticks: LOST, challenges })).toMatchObject({
      kind: 'challenge',
      challenge: { from: '2026-12-21', state: 'active' },
    })
  })

  test('else why a lost week was missed, before the challenge just over', () => {
    const challenges = [challenge('2026-12-14')]
    expect(nudge({ ticks: LOST, challenges })).toStrictEqual(ASK)
    expect(nudge({ ticks: LOST, challenges, ...letGo })).toMatchObject({
      kind: 'challenge',
      challenge: { from: '2026-12-14', state: 'expired', over: '2026-12-20' },
    })
  })

  test('nothing of a challenge nobody can judge', () => {
    // Four days in bed of its seven, over since Sunday
    const resting = new Set(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
    const challenges = [challenge('2026-12-14')]
    expect(nudge({ ticks: LOST, challenges, ...letGo }, { resting })?.kind).not.toBe('challenge')
  })

  test('a challenge over is said for a week', () => {
    const over = (from: string) => nudge({ ticks: LOST, ...letGo, challenges: [challenge(from)] })
    // Its last day seven days before, then eight
    expect(over('2026-12-11')).toMatchObject({
      kind: 'challenge',
      challenge: { over: '2026-12-17' },
    })
    expect(over('2026-12-10')?.kind).not.toBe('challenge')
    // Won on its fifth day: the 16th, two days before its last, then the 17th
    const won = (from: string) =>
      nudge({ ticks: ticksFrom(from, 'kkkkk'), ...letGo, challenges: [challenge(from)] })
    expect(won('2026-12-12')?.kind).not.toBe('challenge')
    expect(won('2026-12-13')).toMatchObject({
      kind: 'challenge',
      challenge: { state: 'won', over: '2026-12-17' },
    })
  })

  test('else the rhythm found again, for a week too, as long as it holds', () => {
    // Nine of twenty, then four of five twice since another moment on the 10th of December
    const found = {
      method: methodOf([playing({ from: '2026-12-10', cue: 'le soir' })], {
        former: [{ ...playing(), until: '2026-12-09' }],
      }),
      ticks: ticksFrom('2026-11-12', 'kk..... kk.k... kk..... kk..... kkkk... .kk.kk.'),
      // No cause asked for of the week after either
      skips: [{ action: PLAY, day: '2026-12-29', why: null }],
    }
    const as = (today: string, extra: Partial<Goal> = {}, known: Partial<Known> = {}) => {
      const judged = judgedOf(pianoGoal({ ...found, ...extra }), knownOn(today, known))
      return judged && nudgeOf(judged, null)
    }
    expect(as(TODAY)).toMatchObject({
      kind: 'comeback',
      comeback: { since: '2026-12-10', on: '2026-12-23' },
    })
    // Four of five again in the week after
    const going = { ticks: [...found.ticks, ...ticksFrom(TODAY, 'kkkk...')] }
    expect(as('2026-12-30', going)?.kind).toBe('comeback')
    expect(as('2026-12-31', going)?.kind).not.toBe('comeback')
    // Nothing since: one of five in the last seven days
    expect(as('2026-12-29')?.kind).not.toBe('comeback')
    // Another method since, that counts the same nights: it takes over the rhythm from the second week's
    // first day, the 17th, not from the day after
    const night = { dose: null, check: { metric: 'sleep_h' as const, at_least: 7 } }
    const nights = Arr.makeBy(
      43,
      (index) => [addDays('2026-11-12', index), index < 28 ? 6 : 8] as const
    )
    const asleep = (from: string) =>
      as(
        TODAY,
        {
          challenges: [challenge('2026-12-10')],
          method: methodOf([playing({ ...night, id: SING, from })], { from }),
          past: [{ ...methodOf([playing(night)]), until: addDays(from, -1), ended: 'replaced' }],
        },
        { facts: new Map([['sleep_h' as const, new Map(nights)]]) }
      )?.kind
    expect(asleep('2026-12-17')).toBe('comeback')
    expect(asleep('2026-12-18')).not.toBe('comeback')
  })

  // cspell:disable
  test('the rhythm found again before what to try', () => {
    // Four of five twice since, at twenty minutes a time
    const written = 'kk..... kk.k... kk..... kk..... tttt... .tt.tt.'
    const method = methodOf([playing({ from: '2026-12-10', cue: 'le soir' })], {
      former: [{ ...playing(), until: '2026-12-09' }],
    })
    const found = { method, ticks: ticksFrom('2026-11-12', written) }
    const { followed } = goalView(pianoGoal(found), knownOn(TODAY))
    expect(followed).toMatchObject({ nudge: { kind: 'comeback' }, lever: { kind: 'lower_target' } })
    // Of a goal only kept going too
    expect(nudge({ ...found, priority: 'maintain' })?.kind).toBe('comeback')
    // But after the challenge begun with that moment, over a week before
    const challenges = [challenge('2026-12-10')]
    expect(nudge({ ...found, challenges }, { today: '2026-12-23' })).toMatchObject({
      kind: 'challenge',
      challenge: { over: '2026-12-16' },
    })
  })

  // Twenty minutes a time, eight times of ten: the times are held, not the minutes
  const SHORTENED = { ticks: ticksFrom('2026-12-10', 'tttt... .tt.tt.') }
  // cspell:enable

  test('else what to try, before the step of a dose it takes the place of', () => {
    expect(nudge(SHORTENED)).toMatchObject({
      kind: 'lever',
      lever: { kind: 'lower_target', action: PLAY },
    })
    expect(nudge({ ...SHORTENED, priority: 'maintain' })).toStrictEqual({
      kind: 'step',
      step: { action: PLAY, way: 'down', to: 40, whole: { done: 0, due: 10 } },
    })
    // Tried three weeks ago already
    const tried = [{ ...challenge('2026-12-01'), lever: 'lower_target' }]
    expect(nudge({ ...SHORTENED, challenges: tried })?.kind).toBe('step')
  })

  test('else a step up while the method holds, never of a goal only kept going', () => {
    const held = { ticks: ticksFrom('2026-11-26', 'kkkkk.. kkkkk.. kkkkk.. .kkkkk.') }
    const up = { action: PLAY, way: 'up', to: 50, whole: { done: 10, due: 10 } }
    expect(nudge(held)).toStrictEqual({ kind: 'step', step: up })
    expect(nudge({ ...held, priority: 'maintain' })).toBeNull()
  })

  test('asks nothing of a goal only kept going, and tries nothing on it', () => {
    const kept = { ticks: LOST, priority: 'maintain' } as const
    expect(nudge(kept)?.kind).not.toBe('ask')
    const front: Front = {
      on: PIANO,
      other: { id: SING, title: 'Lire vingt livres' },
      planned: 420,
      best: 300,
    }
    expect(nudge({ ticks: LOST, ...letGo }, {}, front)).toMatchObject({
      lever: { kind: 'narrow_focus' },
    })
    expect(nudge({ ...kept, ...letGo }, {}, front)).toBeNull()
    // What was begun before is said to its end
    for (const [from, state] of [
      [TODAY, 'active'],
      ['2026-12-14', 'expired'],
    ] as const) {
      const challenges = [challenge(from)]
      expect(nudge({ ...kept, challenges })).toMatchObject({
        kind: 'challenge',
        challenge: { state },
      })
    }
  })

  test('nothing on a day in bed, but the challenge under way', () => {
    const resting = new Set([TODAY])
    expect(nudge({ ticks: LOST }, { resting })).toBeNull()
    expect(nudge(SHORTENED, { resting })).toBeNull()
    const both = Arr.map(['2026-12-14', '2026-12-21'], challenge)
    expect(nudge({ challenges: both }, { resting })).toMatchObject({ kind: 'challenge' })
    expect(nudge({ challenges: Arr.take(both, 1) }, { resting })).toBeNull()
  })

  test('nothing of a goal closed, its challenge under way included', () => {
    const state = { kind: 'dropped', on: '2026-12-23' } as const
    expect(nudge({ state, challenges: [challenge('2026-12-21')] })).toBeNull()
  })
})
