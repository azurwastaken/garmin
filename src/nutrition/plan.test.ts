import { Array as Arr, Result, Schema, Struct } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  aimOf,
  baseOn,
  DEFAULT_PLAN,
  FormerPlanJson,
  NutritionPlanJson,
  phaseOn,
  targetFor,
  targetOn,
  withGain,
} from './plan.ts'
import { GAIN, TURNING } from './testing.ts'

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

  test.for([
    ['2026-10-31', 1900],
    // The eve of the gain, its first day and its last
    ['2026-12-19', 2170],
    ['2026-12-20', 2390],
    ['2027-04-30', 2390],
    ['2027-05-01', 2170],
    // Outside every phase
    ['2027-07-05', 2170],
  ] as const)('on %s the base is %i kcal: the phase’s, a gain’s its own', ([day, kcal]) => {
    expect(baseOn(TURNING, phaseOn(TURNING.phases, day))).toBe(kcal)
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

describe('a gain in the plan', () => {
  const planned = (gain: object) => ({ ...TURNING, phases: [gain] })

  test('reads with its own kcal, pace and target, beside the other phases', () => {
    expect(decode(structuredClone(TURNING))).toMatchObject({ _tag: 'Success', success: TURNING })
    expect(refused(planned({ ...GAIN, label: 'Une course' }))).toBe(false)
  })

  test.for(['base_kcal', 'gain_kg_per_week', 'target_kg'] as const)(
    'is refused without its %s',
    (key) => {
      expect(refused(planned(Struct.omit(GAIN, [key])))).toBe(true)
    }
  )

  test.for([
    [0.01, 0.99, false],
    [0, 0.25, true],
    [0.25, 0.15, true],
    // 0,2, 0,15 and 0,25 without their comma
    [0.15, 2, true],
    [0.15, 15, true],
    [0.15, 25, true],
  ] as const)('of %d to %d kg a week is refused: %s', ([min, max, isRefused]) => {
    expect(refused(planned({ ...GAIN, gain_kg_per_week: { min, max } }))).toBe(isRefused)
  })

  test('is in order and on its days as any phase', () => {
    expect(refused(planned({ ...GAIN, to: '2026-12-19' }))).toBe(true)
    expect(refused({ ...TURNING, phases: [GAIN, { ...GAIN, from: GAIN.to }] })).toBe(true)
  })

  test.for([
    // Before every phase, then the deficit, the maintenance after it, up to the eve of the gain
    ['2026-08-31', 68, 'down'],
    ['2026-09-01', 68, 'down'],
    ['2026-12-19', 68, 'down'],
    // The gain, the maintenance that holds it, the days of nothing after
    ['2026-12-20', 70, 'up'],
    ['2027-04-30', 70, 'up'],
    ['2027-05-01', 70, 'up'],
    ['2027-07-09', 70, 'up'],
    // Until a deficit begins
    ['2027-07-10', 68, 'down'],
  ] as const)('on %s the weight aimed at is %i kg, %s', ([day, kg, way]) => {
    expect(targetOn(TURNING, day)).toStrictEqual({ kg, way })
  })

  test('a plan without one aims at its own target every day', () => {
    expect(targetOn(DEFAULT_PLAN, '2026-12-28')).toStrictEqual({ kg: 68, way: 'down' })
    expect(targetOn(DEFAULT_PLAN, '2027-03-01')).toStrictEqual({ kg: 68, way: 'down' })
  })

  test('each phase goes its way at its pace; to hold, or nothing agreed, is none', () => {
    const aimAt = (day: string) => aimOf(TURNING, phaseOn(TURNING.phases, day))
    expect(aimAt('2026-10-01')).toStrictEqual({ way: 'down', pace: { min: 0.3, max: 0.5 } })
    expect(aimAt('2026-12-28')).toStrictEqual({ way: 'up', pace: { min: 0.15, max: 0.25 } })
    expect(aimAt('2026-12-01')).toBeNull()
    expect(aimAt('2027-07-05')).toBeNull()
  })

  test('has its bounds alone changed, while it is under way', () => {
    const gain_kg_per_week = { min: 0.1, max: 0.2 }
    const next = { ...GAIN, from: '2027-10-01', to: '2028-03-31' }
    const plan = { ...TURNING, phases: [...TURNING.phases, next] }
    expect(withGain(plan, gain_kg_per_week, GAIN.from)).toStrictEqual(
      Result.succeed({
        ...plan,
        phases: Arr.map(plan.phases, (phase) =>
          phase === GAIN ? { ...GAIN, gain_kg_per_week } : phase
        ),
      })
    )
    for (const day of ['2026-12-19', '2027-05-01']) {
      expect(withGain(TURNING, gain_kg_per_week, day)).toStrictEqual(
        Result.fail('Aucune prise de poids n’est en cours. Elle se convient avec le coach.')
      )
    }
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
