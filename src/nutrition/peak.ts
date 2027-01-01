import { Array as Arr } from 'effect'

import { addDays } from '../days.ts'
import { mean, round } from '../numbers.ts'

import { aimOf, targetOn } from './plan.ts'
import type { Aim, NutritionPlan, Phase } from './plan.ts'
import type { DailyWeighIns } from './trend.ts'

// The peak weight, without I/O: the lean mass of the last 14 days' weigh-ins (weight × (1 − fat %))
// carried to a runner's body-fat range, assuming the lean mass is kept, then how long it takes at
// the plan's pace; and the plan's own target the same way. The scale's fat % is bio-impedance:
// the range under its error is given too, never a single number.

export const LEAN_WINDOW_DAYS = 14
export const MIN_LEAN_WEIGH_INS = 3
// A male endurance runner's body fat (%): the upper part of ACE's "athletes" band for men (6–13 %),
// kept above its lower part for a recreational marathoner; its min is the health floor too
export const RUNNER_BODY_FAT_PCT = { min: 10, max: 13 }
// A foot-to-foot impedance scale's fat %, against MRI and DXA: 95 % limits of agreement of about
// ±5 points and more (Bosy-Westphal et al., Obes Facts 2008)
export const BIA_ERROR_POINTS = 5

interface Range {
  readonly min: number
  readonly max: number
}

// within: both dates before the deficit ends; fastest-only: only the fastest (or no slowest
// date at all); after: even the fastest comes after it
type DeficitFit = 'within' | 'fastest-only' | 'after'

export type Goal = { readonly kg: Range; readonly gap_kg: Range; readonly way: Aim['way'] } &
  // The weight is inside the range or past it
  (
    | { readonly kind: 'reached' }
    // Nothing under way goes there: no date at any pace
    | { readonly kind: 'no-pace' }
    | {
        readonly kind: 'dated'
        // The pace it was dated with, in kg a week
        readonly pace: Range
        // At the plan's fastest, to the range's near end
        readonly fastest: { readonly weeks: number; readonly by: string }
        // At its slowest, to the far end; null when its slowest is 0
        readonly slowest: { readonly weeks: number; readonly by: string } | null
        // Where the dates fall against the current deficit phase's end; null outside one
        readonly deficit: DeficitFit | null
      }
  )

// The window's weigh-ins: all of them, and those with a fat %
interface WeighInCount {
  readonly all: number
  readonly with_fat: number
}

// From the window's weigh-ins (from = today − 13, to = today): none; too few with a fat % for the
// peak; or the peak estimated. weight_kg is the mean of all of them, the base of both goals' gaps;
// target is the plan's own (kg.min = kg.max)
export type PeakWeight = { readonly from: string; readonly to: string } & (
  | { readonly kind: 'no-weigh-in' }
  | {
      readonly kind: 'too-few'
      readonly weight_kg: number
      readonly target: Goal
      readonly weigh_ins: WeighInCount
    }
  | {
      readonly kind: 'estimated'
      readonly weight_kg: number
      readonly target: Goal
      readonly weigh_ins: WeighInCount
      // The means of the weigh-ins with a fat %
      readonly body_fat_pct: number
      readonly lean_kg: number
      // The peak range if the scale's fat % is off by BIA_ERROR_POINTS either way
      readonly bia_kg: Range
      // The long-term range, at RUNNER_BODY_FAT_PCT
      readonly peak: Goal
    }
)

// Whole days to cover `weeks`, rounded up: a goal takes at least that long (a float's last digit
// never adds a day)
const daysFor = (weeks: number) => Math.ceil(Number((weeks * 7).toFixed(6)))

// Where a goal's fastest and slowest dates fall against the deficit's last day
const deficitFit = (fastest: string, slowest: string | null, end: string): DeficitFit => {
  if (fastest > end) {
    return 'after'
  }
  return slowest !== null && slowest <= end ? 'within' : 'fastest-only'
}

// How far `weight` is from a range and when what is under way gets there, from today: a loss is never
// dated by a gain, nor a gain by a loss
const goalOf = (
  { kg, way }: Pick<Goal, 'kg' | 'way'>,
  weight: number,
  aim: Aim,
  phase: Pick<Phase, 'kind' | 'to'> | null,
  today: string
): Goal => {
  const [near, far] =
    way === 'up' ? [kg.min - weight, kg.max - weight] : [weight - kg.max, weight - kg.min]
  const gap = {
    min: round(Math.max(0, near), 2) ?? 0,
    max: round(Math.max(0, far), 2) ?? 0,
  }
  const goal = { kg, gap_kg: gap, way }
  if (gap.min === 0) {
    return { kind: 'reached', ...goal }
  }
  const { pace } = aim
  if (aim.way !== way || pace.max === 0) {
    return { kind: 'no-pace', ...goal }
  }
  const at = (gapKg: number, kgPerWeek: number) => {
    const weeks = gapKg / kgPerWeek
    return { weeks: round(weeks, 1) ?? 0, by: addDays(today, daysFor(weeks)) }
  }
  const fastest = at(gap.min, pace.max)
  const slowest = pace.min === 0 ? null : at(gap.max, pace.min)
  return {
    kind: 'dated',
    ...goal,
    pace,
    fastest,
    slowest,
    deficit:
      phase?.kind === 'deficit' ? deficitFit(fastest.by, slowest?.by ?? null, phase.to) : null,
  }
}

// The weight a body-fat percentage gives with this lean mass
const atFat = (leanKg: number, fatPct: number) => leanKg / (1 - fatPct / 100)

// The peak weight from the last 14 days' weigh-ins, and the plan's target, each with its gap and
// the dates the plan's pace gives
export const peakWeight = (input: {
  readonly plan: Pick<NutritionPlan, 'loss_kg_per_week' | 'phases' | 'target_kg'>
  // Today's phase
  readonly phase: Phase | null
  readonly weighIns: DailyWeighIns
  readonly today: string
}): PeakWeight => {
  const { plan, phase, weighIns, today } = input
  const from = addDays(today, -(LEAN_WINDOW_DAYS - 1))
  const window = Arr.filter(weighIns, (weighIn) => weighIn.day >= from && weighIn.day <= today)
  const weight = round(mean(Arr.map(window, (weighIn) => weighIn.weight_kg)), 2)
  if (weight === null) {
    return { kind: 'no-weigh-in', from, to: today }
  }
  const withFat = Arr.flatMap(window, ({ weight_kg, body_fat_pct }) =>
    body_fat_pct === null ? [] : [{ weight_kg, fat: body_fat_pct }]
  )
  // Out of a gain the plan's loss dates them, in a maintenance too
  const aim = aimOf(plan, phase) ?? { way: 'down', pace: plan.loss_kg_per_week }
  const { kg, way } = targetOn(plan, today)
  const known = {
    from,
    to: today,
    weight_kg: weight,
    target: goalOf({ kg: { min: kg, max: kg }, way }, weight, aim, phase, today),
    weigh_ins: { all: window.length, with_fat: withFat.length },
  }
  if (withFat.length < MIN_LEAN_WEIGH_INS) {
    return { kind: 'too-few', ...known }
  }
  const lean = mean(Arr.map(withFat, (weighIn) => weighIn.weight_kg * (1 - weighIn.fat / 100))) ?? 0
  // The lean mass if the true fat % were BIA_ERROR_POINTS higher or lower
  const leanShift =
    ((mean(Arr.map(withFat, (weighIn) => weighIn.weight_kg)) ?? 0) * BIA_ERROR_POINTS) / 100
  const peakKg = {
    min: round(atFat(lean, RUNNER_BODY_FAT_PCT.min), 2) ?? 0,
    max: round(atFat(lean, RUNNER_BODY_FAT_PCT.max), 2) ?? 0,
  }
  return {
    kind: 'estimated',
    ...known,
    body_fat_pct: round(mean(Arr.map(withFat, (weighIn) => weighIn.fat)), 2) ?? 0,
    lean_kg: round(lean, 2) ?? 0,
    bia_kg: {
      min: round(atFat(lean - leanShift, RUNNER_BODY_FAT_PCT.min), 2) ?? 0,
      max: round(atFat(lean + leanShift, RUNNER_BODY_FAT_PCT.max), 2) ?? 0,
    },
    peak: goalOf({ kg: peakKg, way: 'down' }, weight, aim, phase, today),
  }
}
