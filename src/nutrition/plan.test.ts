import { Array as Arr, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  baseOn,
  DEFAULT_PLAN,
  FormerPlanJson,
  NutritionPlanJson,
  phaseOn,
  targetFor,
} from './plan.ts'

const decode = Schema.decodeUnknownResult(NutritionPlanJson)
const refused = (plan: unknown) => decode(plan)._tag === 'Failure'

describe('the nutrition plan', () => {
  test('decodes the plan agreed on 2026-12-27', () => {
    expect(decode(structuredClone(DEFAULT_PLAN))).toMatchObject({
      _tag: 'Success',
      success: DEFAULT_PLAN,
    })
  })

  test('refuses ranges upside down and phases out of order or overlapping', () => {
    expect(refused({ ...DEFAULT_PLAN, loss_kg_per_week: { min: 0.5, max: 0.3 } })).toBe(true)
    expect(
      refused({ ...DEFAULT_PLAN, base_kcal: { ...DEFAULT_PLAN.base_kcal, deficit: 100 } })
    ).toBe(true)
    const [deficit, maintenance] = DEFAULT_PLAN.phases
    expect(refused({ ...DEFAULT_PLAN, phases: [maintenance, deficit] })).toBe(true)
    expect(
      refused({ ...DEFAULT_PLAN, phases: [deficit, { ...maintenance, from: '2027-01-31' }] })
    ).toBe(true)
    expect(refused({ ...DEFAULT_PLAN, phases: [{ ...deficit, to: '2026-11-01' }] })).toBe(true)
    expect(refused({ ...DEFAULT_PLAN, phases: [] })).toBe(false)
  })

  test('finds the phase a day falls in, its first and last days included', () => {
    expect(phaseOn(DEFAULT_PLAN.phases, '2026-11-18')).toBeNull()
    expect(phaseOn(DEFAULT_PLAN.phases, '2026-11-19')?.kind).toBe('deficit')
    expect(phaseOn(DEFAULT_PLAN.phases, '2027-01-31')?.kind).toBe('deficit')
    expect(phaseOn(DEFAULT_PLAN.phases, '2027-02-01')?.kind).toBe('maintenance')
    expect(phaseOn(DEFAULT_PLAN.phases, '2027-04-12')).toBeNull()
  })

  test('takes the base of the phase, the maintenance’s outside every phase', () => {
    expect(baseOn(DEFAULT_PLAN, { kind: 'deficit' })).toBe(1900)
    expect(baseOn(DEFAULT_PLAN, { kind: 'maintenance' })).toBe(2170)
    expect(baseOn(DEFAULT_PLAN, null)).toBe(2170)
  })

  test('adds what the sessions burn to the base, and carbs during the run on a long day only', () => {
    const run = { sport: 'running', kcal: 310, estimated: false }
    const weights = { sport: 'strength_training', kcal: 150, estimated: true }
    expect(
      targetFor(DEFAULT_PLAN, { base_kcal: 1900, type: 'easy', sessions: [run, weights] })
    ).toStrictEqual({
      kcal: 2360,
      base_kcal: 1900,
      sessions: [run, weights],
      protein_g: 130,
      run_carbs_g_per_h: null,
    })
    expect(targetFor(DEFAULT_PLAN, { base_kcal: 2170, type: 'long', sessions: [] })).toMatchObject({
      kcal: 2170,
      run_carbs_g_per_h: { min: 40, max: 60 },
    })
  })
})

describe('a plan.json with kcal by type of day', () => {
  const { base_kcal: _, ...rest } = DEFAULT_PLAN
  const former = (kcal: number) => ({
    ...rest,
    agreed: '2026-11-16',
    kcal: { rest: kcal, easy: 2500, quality: 2700, long: 3200 },
  })
  const read = Schema.decodeUnknownResult(FormerPlanJson)

  test.for([
    [1800, { deficit: 1800, maintenance: 2170 }],
    // Never less to eat in maintenance than in the deficit
    [2400, { deficit: 2400, maintenance: 2400 }],
  ] as const)('takes its rest day, %i kcal, as the deficit’s base', ([kcal, base_kcal]) => {
    expect(read(former(kcal))).toMatchObject({
      _tag: 'Success',
      success: { ...rest, agreed: '2026-11-16', base_kcal },
    })
  })

  test('is held to what every plan is', () => {
    expect(read({ ...former(1800), phases: Arr.reverse(DEFAULT_PLAN.phases) })._tag).toBe('Failure')
  })
})
