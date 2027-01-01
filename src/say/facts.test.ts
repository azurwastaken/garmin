import { Array as Arr, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../caffeine/intake.ts'
import { dayInput } from '../day/testing.ts'
import { goalView, knownOn, methodOf, pianoGoal, playing, ticksFrom } from '../goals/testing.ts'
import type { Thing } from '../memory/thing.ts'
import { todayOf } from '../nutrition/nutrition.ts'
import { GAIN } from '../nutrition/testing.ts'
import { WEIGHT } from '../ui/day/testing.ts'

import { factsOf, MAX_BYTES } from './facts.ts'

// The facts a question carries: the figures, cut short, under MAX_BYTES however long the lists are

const now = { day: '2026-12-23', clock: '10:00' }
const long = (n: number) => `${Str.repeat(40)('rappeler quelqu’un pour une chose longue ')}${n}`
const thing = (n: number, day: string): Thing => ({
  id: instantOf(n),
  text: long(n),
  due: { day, clock: '09:00' },
  done: null,
})
// Four of the five times of the last seven days
const known = knownOn('2026-12-23')
const PLAYED = { next_step: 'Apprendre la main gauche', ticks: ticksFrom('2026-12-16', 'kk.k..s') }
const piano = goalView(pianoGoal(PLAYED), known)

const nothing = {
  now,
  morning: null,
  nutrition: null,
  planned: [],
  load: null,
  goals: null,
  board: null,
}
const load = {
  today: '2026-12-23',
  acute_7d: 420,
  chronic_weekly_28d: 380,
  acwr: 1.11,
  weeks: [
    { week: '2026-12-21', activities: 3, distance_km: 31.2, moving_h: 3.1 },
    { week: '2026-12-14', activities: 5, distance_km: 48, moving_h: 4.9 },
    { week: '2026-12-07', activities: 4, distance_km: 40, moving_h: 4 },
  ],
}

describe('the facts of the day', () => {
  test('keeps the figures, and the less telling out when they would pass the bound', () => {
    const board = {
      late: Arr.map(Arr.range(1, 20), (n) => thing(n, '2026-12-20')),
      today: Arr.map(Arr.range(21, 40), (n) => thing(n, '2026-12-23')),
      later: Arr.map(Arr.range(41, 60), (n) => thing(n, '2026-12-30')),
      undated: [],
      done: [],
    }
    const planned = Arr.map(Arr.range(1, 30), (n) => ({
      day: '2026-12-24',
      name: long(n),
      sport: 'running',
      estimated_duration_s: 3600,
      steps: long(n),
    }))
    const facts = factsOf({ ...nothing, planned, load, goals: [piano], board })
    expect(new TextEncoder().encode(facts).length).toBeLessThanOrEqual(MAX_BYTES)
    expect(facts).toContain('"acwr":1.11')
    expect(facts).toContain('"minutes":60')
    expect(facts).toContain('"title":"Apprendre le piano"')
    expect(facts).not.toContain('2026-12-07')

    // Little to say: all of it
    expect(factsOf(nothing)).toBe(
      '{"now":{"day":"2026-12-23","clock":"10:00"},"morning":null,"nutrition":null,"planned_7_days":[],"load":null,"goals":null,"memory":null}'
    )
  })

  test('says how the open goals go and what comes next, those over left out', () => {
    const over = goalView(pianoGoal({ state: { kind: 'reached', on: '2026-12-20' } }), known)
    const bare = goalView(pianoGoal({ title: 'Lire', method: null }), known)
    const five = Arr.map(['un', 'deux', 'trois', 'quatre', 'cinq'], (title) => ({ ...bare, title }))
    const said = factsOf({ ...nothing, goals: five })
    expect(said).toContain('"title":"quatre"')
    expect(said).not.toContain('cinq')
    expect(factsOf({ ...nothing, goals: [over, piano, bare] })).toContain(
      '"goals":[{"title":"Apprendre le piano","actions":[{"action":"Jouer, 45 min","last_7_days":{"done":4,"due":5}}],"next_step":"Apprendre la main gauche"},{"title":"Lire","actions":[],"next_step":null}]'
    )
  })

  // A pace and a status alone would read as a loss's
  test('says which phase the weight is in, and when it is in none', () => {
    const weighed = todayOf({ ...WEIGHT, status: 'on-track' })
    const factsIn = (phase: typeof weighed.phase) =>
      factsOf({ ...nothing, nutrition: { ...weighed, phase } })
    expect(factsIn(GAIN)).toContain('"phase":"surplus","trend":"on-track"')
    expect(factsIn(null)).toContain('"phase":null,"trend":"on-track"')
  })

  test('leaves the goals out before the morning and the load, never past the bound', () => {
    const words = Str.repeat(200)('é')
    const wordy = goalView(
      pianoGoal({
        title: words,
        next_step: words,
        method: methodOf(Arr.makeBy(3, () => playing({ text: words }))),
      }),
      known
    )
    const { morning } = dayInput({ clock: '10:00' })
    const facts = factsOf({ ...nothing, morning, load, goals: Arr.replicate(wordy, 20) })
    expect(new TextEncoder().encode(facts).length).toBeLessThanOrEqual(MAX_BYTES)
    expect(facts).toContain(`"decision":"${morning.decision.text}"`)
    expect(facts).toContain('"acwr":1.11')
    expect(facts).toContain('"goals":null')
    // One alone is cut and stays
    expect(factsOf({ ...nothing, load, goals: [wordy] })).toContain(
      `"title":"${Str.repeat(59)('é')}…"`
    )
  })
})
