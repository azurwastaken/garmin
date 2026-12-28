import { Schema, SchemaGetter, Array as Arr, Number as Num, Option, Struct } from 'effect'

// The nutrition plan agreed with the coach, without I/O: data/nutrition/plan.json (the source of
// truth, as every file of data/), read on each request and never copied into SQLite, as the races.
// Without the file, the plan agreed on 2026-12-27.

// Its own helpers, as races/race.ts and journal/note.ts: this module must not load the API's
// (supplements.ts shares them)
export const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))
export const Text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max))
export const Between = (min: number, max: number) =>
  Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max))
const Kcal = Schema.Int.check(Schema.isBetween({ minimum: 500, maximum: 6000 }))
const Range = (min: number, max: number) =>
  Schema.Struct({ min: Between(min, max), max: Between(min, max) }).check(
    Schema.makeFilter((range) => range.min <= range.max || 'min ≤ max')
  )

export const DAY_TYPES = ['rest', 'easy', 'quality', 'long'] as const
export type DayType = (typeof DAY_TYPES)[number]

export const PLAN_PATH = 'nutrition/plan.json'

const PhaseJson = Schema.Struct({
  kind: Schema.Literals(['deficit', 'maintenance']),
  from: Day,
  // Its last day, included
  to: Day,
  // What ends it (a race)
  label: Schema.optionalKey(Text(120)),
}).check(Schema.makeFilter((phase) => phase.from <= phase.to || 'phase : from ≤ to'))

export const NutritionPlanJson = Schema.Struct({
  agreed: Day.annotate({ description: 'The day it was agreed, YYYY-MM-DD' }),
  base_kcal: Schema.Struct({ deficit: Kcal, maintenance: Kcal }).annotate({
    description:
      'kcal to eat on a day without a session, in each kind of phase (maintenance outside every phase): what the day’s sessions burn beyond rest is added to it',
  }),
  long_run_carbs_g_per_h: Range(0, 150).annotate({
    description: 'Carbs per hour during the run, on a long day (g)',
  }),
  protein_g: Between(0, 400).annotate({ description: 'Protein a day, whatever the day (g)' }),
  loss_kg_per_week: Range(0, 2).annotate({
    description: 'The loss aimed for in a deficit phase (kg a week): above max, too fast',
  }),
  stall_kg_per_week: Between(0, 2).annotate({
    description: 'Below this loss (kg a week), stalled once the phase is stall_after_days old',
  }),
  stall_after_days: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 365 })),
  target_kg: Between(30, 250),
  phases: Schema.Array(PhaseJson).annotate({
    description: 'deficit or maintenance, from and to (included), in date order, never overlapping',
  }),
}).check(
  Schema.makeFilter(
    (plan) =>
      Arr.every(plan.phases, (phase, index) => (plan.phases[index - 1]?.to ?? '') < phase.from) ||
      'phases : dans l’ordre des dates, sans chevauchement'
  )
)
export type NutritionPlan = typeof NutritionPlanJson.Type
export type Phase = NutritionPlan['phases'][number]

export const DEFAULT_PLAN: NutritionPlan = {
  agreed: '2026-12-27',
  base_kcal: { deficit: 1900, maintenance: 2170 },
  long_run_carbs_g_per_h: { min: 40, max: 60 },
  protein_g: 130,
  loss_kg_per_week: { min: 0.3, max: 0.5 },
  stall_kg_per_week: 0.1,
  stall_after_days: 21,
  target_kg: 68,
  phases: [
    { kind: 'deficit', from: '2026-11-19', to: '2027-01-31' },
    // shortcut: the Paris Marathon's date is assumed (no race file for it), set_nutrition_plan
    // fixes it
    { kind: 'maintenance', from: '2027-02-01', to: '2027-04-11', label: 'Marathon de Paris' },
  ],
}

// A plan.json written with kcal by type of day, read as today's plan: its rest day is the deficit's
// base. It told no other for maintenance: the default's, never under its own rest day
export const FormerPlanJson = Schema.Struct({
  ...Struct.omit(NutritionPlanJson.fields, ['base_kcal']),
  kcal: Schema.Struct({ rest: Kcal }),
}).pipe(
  Schema.decodeTo(Schema.toType(NutritionPlanJson), {
    decode: SchemaGetter.transform(({ kcal, ...plan }) => ({
      ...plan,
      base_kcal: {
        deficit: kcal.rest,
        maintenance: Math.max(kcal.rest, DEFAULT_PLAN.base_kcal.maintenance),
      },
    })),
    encode: SchemaGetter.forbiddenEncoding,
  })
)

// The phase `day` falls in, null outside every phase
export const phaseOn = (phases: ReadonlyArray<Phase>, day: string): Phase | null =>
  Option.getOrUndefined(Arr.findFirst(phases, (phase) => phase.from <= day && day <= phase.to)) ??
  null

// kcal a day without a session asks in a phase: the maintenance's outside every phase, where no
// deficit was agreed
export const baseOn = (
  plan: Pick<NutritionPlan, 'base_kcal'>,
  phase: Pick<Phase, 'kind'> | null
): number => plan.base_kcal[phase?.kind ?? 'maintenance']

export interface SessionKcal {
  // Null for a planned session that does not say
  readonly sport: string | null
  // What it burns beyond rest, to the ten
  readonly kcal: number
  // Not the watch's figure: the session is still to do, or the watch gave none
  readonly estimated: boolean
}

export interface DayTarget {
  // base_kcal and the sessions'
  readonly kcal: number
  readonly base_kcal: number
  readonly sessions: ReadonlyArray<SessionKcal>
  readonly protein_g: number
  // Only on a long day
  readonly run_carbs_g_per_h: { readonly min: number; readonly max: number } | null
}

// The protein lags behind the kcal: more of its target is left than of theirs. The food page and
// the home's afternoon then say it apart
export const proteinLags = (
  left: { readonly kcal: number; readonly protein_g: number },
  target: Pick<DayTarget, 'kcal' | 'protein_g'>
) => left.protein_g / target.protein_g > left.kcal / target.kcal

// What the plan asks of a day: its base and what its sessions burn, the protein, carbs during a long
// day's run
export const targetFor = (
  plan: Pick<NutritionPlan, 'protein_g' | 'long_run_carbs_g_per_h'>,
  day: {
    readonly base_kcal: number
    readonly type: DayType
    readonly sessions: ReadonlyArray<SessionKcal>
  }
): DayTarget => ({
  kcal: day.base_kcal + Num.sumAll(Arr.map(day.sessions, (session) => session.kcal)),
  base_kcal: day.base_kcal,
  sessions: day.sessions,
  protein_g: plan.protein_g,
  run_carbs_g_per_h: day.type === 'long' ? plan.long_run_carbs_g_per_h : null,
})
