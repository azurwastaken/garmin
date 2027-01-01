import { DEFAULT_PLAN } from './plan.ts'
import type { NutritionPlan, Phase } from './plan.ts'

// A made-up plan that turns, for the tests: a deficit to its 68 kg, a maintenance, a gain to 70 kg, the
// maintenance that holds them, nine days of nothing, then a deficit again

export const GAIN = {
  kind: 'surplus',
  from: '2026-12-20',
  to: '2027-04-30',
  base_kcal: 2390,
  gain_kg_per_week: { min: 0.15, max: 0.25 },
  target_kg: 70,
} as const satisfies Phase

export const TURNING: NutritionPlan = {
  ...DEFAULT_PLAN,
  agreed: '2026-12-20',
  protein_g: 100,
  target_kg: 68,
  phases: [
    { kind: 'deficit', from: '2026-09-01', to: '2026-10-31' },
    { kind: 'maintenance', from: '2026-11-01', to: '2026-12-19' },
    GAIN,
    { kind: 'maintenance', from: '2027-05-01', to: '2027-06-30' },
    { kind: 'deficit', from: '2027-07-10', to: '2027-08-31' },
  ],
}
