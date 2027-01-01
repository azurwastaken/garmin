import { Array as Arr, Option, Result, Schema, String as Str, pipe } from 'effect'

import { InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { addDays, earlierDay, isDay, parisWall } from '../days.ts'
import { quoted, shortDate, withYear } from '../format.ts'
import { freeInstant } from '../goals/goal.ts'
import type { Changed } from '../json-files.ts'
import { StatusDay } from '../morning/status.ts'
import { typedNumber } from '../numbers.ts'
import { Text } from '../nutrition/plan.ts'

// One change tried on oneself over some days, without I/O: what changes, the measure it is judged by, its
// days and those before it, and what was decided. All of it is fixed as it is written, before anything is
// known of it; how it goes is worked out from the days at each read (see state.ts). Data/experiments.json
// holds them all.

export const BODY_METRICS = [
  'sleep_score',
  'sleep_h',
  'hrv',
  'resting_hr',
  'steps',
  'weight_slope',
] as const
export const GOAL_METRICS = ['goal_adherence', 'goal_volume'] as const
export type Metric = (typeof BODY_METRICS)[number] | (typeof GOAL_METRICS)[number]

const MeasureJson = Schema.Union([
  Schema.Struct({ metric: Schema.Literals(BODY_METRICS) }),
  Schema.Struct({ metric: Schema.Literals(GOAL_METRICS), goal: InstantSchema }),
])
export type Measure = typeof MeasureJson.Type

export interface Sides<A> {
  readonly before: A
  readonly during: A
}

// The least measures each side takes
const NIGHTLY: Sides<number> = { before: 10, during: 10 }
const DAILY: Sides<number> = { before: 10, during: 7 }
export const LEAST: Record<Metric, Sides<number>> = {
  sleep_score: NIGHTLY,
  sleep_h: NIGHTLY,
  hrv: NIGHTLY,
  resting_hr: DAILY,
  steps: DAILY,
  weight_slope: NIGHTLY,
  goal_adherence: DAILY,
  goal_volume: DAILY,
}

const Days = (minimum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum: 56 }))

const daysWords = (from: number) => `Choisis entre ${from} et 56 jours.`

const inputFields = {
  title: Text(160),
  // What changes during its days
  intervention: Text(300),
  // What it is to say
  hypothesis: Text(500),
  measure: MeasureJson,
  from: StatusDay,
  days: Days(7),
  // The days just before it, which it is compared to
  baseline_days: Days(14),
}
const isLongEnough = Schema.makeFilter(
  ({ measure, days }: { readonly measure: Measure; readonly days: number }) =>
    days >= LEAST[measure.metric].during || daysWords(LEAST[measure.metric].during)
)
export const ExperimentInputJson = Schema.Struct(inputFields).check(isLongEnough)
export type ExperimentInput = typeof ExperimentInputJson.Type

export const DecidedJson = Schema.Literals(['kept', 'dropped'])
export const NoteJson = Schema.NullOr(Text(500))
const DecisionJson = Schema.Struct({ to: DecidedJson, on: StatusDay, note: NoteJson })
export type Decision = typeof DecisionJson.Type

const ExperimentJson = Schema.Struct({
  id: InstantSchema,
  ...inputFields,
  decision: Schema.NullOr(DecisionJson),
})
export type Experiment = typeof ExperimentJson.Type
export const ExperimentsJson = Schema.Array(ExperimentJson)
export type ExperimentList = ReadonlyArray<Experiment>

export const lastDayOf = ({ from, days }: Pick<Experiment, 'days' | 'from'>) =>
  addDays(from, days - 1)

// The last day it was tried: dropped on the way, the day before
export const endOf = (one: Pick<Experiment, 'days' | 'decision' | 'from'>) =>
  one.decision === null ? lastDayOf(one) : earlierDay(lastDayOf(one), addDays(one.decision.on, -1))

// Dropped that day, nothing is left of it: the day it was saved, or up to its first
export const leavesNoTrace = ({ from, id }: Pick<Experiment, 'from' | 'id'>, day: string) =>
  day <= from || day === parisWall(Date.parse(id)).day

export const createdExperiment = (
  current: ExperimentList | null,
  input: ExperimentInput,
  at: number
): Result.Result<Changed<ExperimentList, Experiment>, string> => {
  const experiments = current ?? []
  const today = parisWall(at).day
  if (lastDayOf(input) < today) {
    return Result.fail('Cet essai serait déjà terminé. Choisis un premier jour plus récent.')
  }
  const other = Arr.findFirst(
    experiments,
    (one) => one.from <= lastDayOf(input) && input.from <= endOf(one)
  )
  if (Option.isSome(other)) {
    const until = withYear(shortDate, endOf(other.value), today)
    return Result.fail(
      `Essaie un seul changement à la fois. ${quoted(other.value.title)} dure jusqu’au ${until}.`
    )
  }
  const id = freeInstant(new Set(Arr.map(experiments, (one) => one.id)), at)
  const experiment: Experiment = { id, ...input, decision: null }
  return Result.succeed({ next: [...experiments, experiment], answer: experiment })
}

// What refuses a second decision, and what the page says of one taken here after it
export const TOO_LATE = 'Une décision a déjà été prise pour cet essai.'

// Kept once its last day is over; dropped at any time, and out of the file when that leaves no trace
export const decidedExperiment = (
  current: ExperimentList | null,
  id: Instant,
  { to, note }: Omit<Decision, 'on'>,
  at: number
): Result.Result<Changed<ExperimentList, Experiment>, string> => {
  const experiments = current ?? []
  const on = parisWall(at).day
  return pipe(
    Arr.findFirst(experiments, (one) => one.id === id),
    Result.fromOption(() => 'Cet essai n’existe plus.'),
    Result.flatMap((one) => {
      if (one.decision !== null) {
        return Result.fail(TOO_LATE)
      }
      if (to === 'kept' && on <= lastDayOf(one)) {
        const from = withYear(shortDate, addDays(lastDayOf(one), 1), on)
        return Result.fail(`Tu pourras décider à partir du ${from}.`)
      }
      const decided: Experiment = { ...one, decision: { to, on, note } }
      return Result.succeed({
        next:
          to === 'dropped' && leavesNoTrace(one, on)
            ? Arr.filter(experiments, (other) => other.id !== id)
            : Arr.map(experiments, (other) => (other.id === id ? decided : other)),
        answer: decided,
      })
    })
  )
}

// The form, its fields as typed

export const TypedExperimentJson = Schema.Struct({
  title: Schema.String,
  intervention: Schema.String,
  hypothesis: Schema.String,
  metric: Schema.Literals([...BODY_METRICS, ...GOAL_METRICS]),
  goal: Schema.String,
  from: Schema.String,
  days: Schema.String,
  baseline_days: Schema.String,
})
export type TypedExperiment = typeof TypedExperimentJson.Type

export interface Lacking {
  readonly field: keyof TypedExperiment
  readonly message: string
}
const lacking = (field: Lacking['field'], message: string) => Result.fail({ field, message })

const written = (
  typed: TypedExperiment,
  field: 'hypothesis' | 'intervention' | 'title',
  empty: string
): Result.Result<string, Lacking> => {
  const trimmed = Str.trim(typed[field])
  return trimmed === '' ? lacking(field, empty) : Result.succeed(trimmed)
}

const isBodyMetric = Schema.is(Schema.Literals(BODY_METRICS))
const isGoal = Schema.is(InstantSchema)

const measureTyped = ({ metric, goal }: TypedExperiment): Result.Result<Measure, Lacking> => {
  if (isBodyMetric(metric)) {
    return Result.succeed({ metric })
  }
  return isGoal(goal) ? Result.succeed({ metric, goal }) : lacking('goal', 'Choisis un objectif.')
}

const daysTyped = (
  typed: TypedExperiment,
  field: 'baseline_days' | 'days',
  from: number
): Result.Result<number, Lacking> => {
  const days = typedNumber(typed[field])
  return days !== null && Number.isInteger(days) && days >= from && days <= 56
    ? Result.succeed(days)
    : lacking(field, daysWords(from))
}

// Its days alone, which the form says as they are typed
export const daysOfTyped = (
  typed: TypedExperiment
): Result.Result<Pick<ExperimentInput, 'baseline_days' | 'days' | 'from'>, Lacking> =>
  Result.gen(function* () {
    const { from, metric } = typed
    if (!isDay(from)) {
      return yield* lacking('from', 'Choisis une date.')
    }
    const days = yield* daysTyped(typed, 'days', LEAST[metric].during)
    const baseline_days = yield* daysTyped(typed, 'baseline_days', 14)
    return { from, days, baseline_days }
  })

// The first field that lacks something, in the order of the form
export const experimentTyped = (typed: TypedExperiment): Result.Result<ExperimentInput, Lacking> =>
  Result.gen(function* () {
    const title = yield* written(typed, 'title', 'Nomme ton essai.')
    const intervention = yield* written(typed, 'intervention', 'Indique ce que tu vas changer.')
    const hypothesis = yield* written(typed, 'hypothesis', 'Indique ce que tu souhaites vérifier.')
    const measure = yield* measureTyped(typed)
    return { title, intervention, hypothesis, measure, ...(yield* daysOfTyped(typed)) }
  })
