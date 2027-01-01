import {
  Array as Arr,
  Equal,
  Option,
  Order,
  Result,
  Schema,
  SchemaTransformation,
  String as Str,
  Struct,
  pipe,
} from 'effect'

import { ClockSchema, freeInstants, instantOf, InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { addDays, isDay, minuteOf, parisWall } from '../days.ts'
import { FEATURE_LABELS } from '../features.ts'
import { fmt } from '../format.ts'
import type { Changed } from '../json-files.ts'
import { StatusDay } from '../morning/status.ts'
import { fieldNumber, typedNumber } from '../numbers.ts'
import { Between, Text } from '../nutrition/plan.ts'

// A life goal, without I/O: its method (one to three actions, each with its cue, its times a week
// and a check when the app's data can tell), the methods already tried, the days ticked by hand or
// skipped, the challenges taken up, its milestones and the values of its measure. Data/goals.json
// holds them all (see goals.ts); every change here is a pure function of the goal, a refusal a French
// sentence for the page.

// What a metric must be at least, a night's sleep in hours and the meals of a day among four
const AT_LEAST = {
  steps: { min: 1, max: 100_000, whole: true },
  sleep_h: { min: 1, max: 16, whole: false },
  active_min: { min: 1, max: 1440, whole: true },
  meals_logged: { min: 1, max: 4, whole: true },
  protein_g: { min: 1, max: 500, whole: false },
} as const
type Counted = keyof typeof AT_LEAST

const atLeast = <M extends Counted>(metric: M) => {
  const { min, max, whole } = AT_LEAST[metric]
  return Schema.Struct({
    metric: Schema.Literal(metric),
    at_least: whole
      ? Schema.Int.check(Schema.isBetween({ minimum: min, maximum: max }))
      : Between(min, max),
  })
}

// The checks, one a metric: each « at least » its number, the bedtime before its clock. There is
// no « at most »: a day nobody noted would keep it, and a ceiling is met from midnight
const CHECKS = [
  atLeast('steps'),
  atLeast('sleep_h'),
  Schema.Struct({ metric: Schema.Literal('bedtime'), before: ClockSchema }),
  atLeast('active_min'),
  atLeast('meals_logged'),
  atLeast('protein_g'),
] as const

const CheckJson = Schema.Union(CHECKS)
export type Check = typeof CheckJson.Type
export type Metric = Check['metric']

// Every metric, in the order the page offers them
export const METRICS: ReadonlyArray<Metric> = Arr.map(
  CHECKS,
  (check) => check.fields.metric.literal
)

// A clock on the noon axis, as a bedtime is counted: 00:30 is after 23:00
export const fromNoon = (clock: string) => (minuteOf(clock) + 720) % 1440

const PART_OFF = `Cette action se lit dans tes repas, et la partie ${FEATURE_LABELS.nutrition.name} est éteinte.`
const DOSE_READ = 'La mesure valide cette action : elle n’a pas de durée à noter.'

// Actions read only from the metrics of the parts on (the meals' are off with nutrition), a dose only
// for one ticked by hand: the data already say how much of the others was done
export const followable = (
  metrics: ReadonlyArray<Metric>,
  actions: ReadonlyArray<ActionInput>
): Result.Result<void, string> => {
  const checks = Arr.filter(actions, ({ check }) => check !== null)
  if (Arr.some(checks, (action) => doseOf(action) !== null)) {
    return Result.fail(DOSE_READ)
  }
  return Arr.every(checks, ({ check }) => check === null || metrics.includes(check.metric))
    ? Result.void
    : Result.fail(PART_OFF)
}

// A day's value against the check; a bedtime on the clock itself is on time
export const meets = (check: Check, value: number) =>
  check.metric === 'bedtime' ? value <= fromNoon(check.before) : value >= check.at_least

const MAX_AMOUNT = 100_000

// So much of an action, in its dose's unit
export const AmountJson = Schema.Finite.check(
  Schema.isGreaterThan(0),
  Schema.isLessThanOrEqualTo(MAX_AMOUNT)
)
const isAmount = Schema.is(AmountJson)

const SHORT_OVER = 'La version courte doit rester sous la cible.'

// Minutes have one spelling, whoever wrote them: a session is guided for them alone, and two units
// would start the action again
const MINUTES = /^(?:min|mins|mn|minutes?)\.?$/iu
const UnitJson = Text(20).pipe(
  Schema.decodeTo(
    Text(20),
    SchemaTransformation.transform({
      decode: (unit) => (MINUTES.test(unit) ? 'min' : unit),
      encode: (unit) => unit,
    })
  )
)

// How much a time of an action is
const DoseJson = Schema.Struct({
  unit: UnitJson,
  target: AmountJson,
  short: AmountJson.annotate({
    description: 'The version of a bad day, under the target: it still saves the day',
  }),
  step: AmountJson.annotate({ description: 'What the target goes up or down by' }),
}).check(Schema.makeFilter((dose) => dose.short < dose.target || SHORT_OVER))
export type Dose = typeof DoseJson.Type

// The times a week an action is due
const PerWeekJson = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 7 }))

const actionOf = <C extends Schema.Top, D extends Schema.Top>(check: C, dose: D) =>
  Schema.Struct({
    text: Text(200),
    // When it is done: « après le déjeuner »
    cue: Text(200),
    per_week: PerWeekJson,
    check,
    dose,
  })

const planOf = <A extends Schema.Top>(action: A) =>
  Schema.Struct({
    name: Text(120),
    why: Schema.NullOr(Text(1000)),
    actions: Schema.Array(action).check(Schema.isBetweenLength(1, 3)),
  })

// The dose is absent from the actions written before it was asked
export const ActionInputJson = actionOf(
  Schema.NullOr(CheckJson),
  Schema.optionalKey(Schema.NullOr(DoseJson))
)
export type ActionInput = typeof ActionInputJson.Type
// An action adapted takes every field: a dose left out would be lost without a word
export const AdaptedActionJson = actionOf(Schema.NullOr(CheckJson), Schema.NullOr(DoseJson))
type AdaptedAction = typeof AdaptedActionJson.Type
export const PlanJson = planOf(ActionInputJson)
export type Plan = typeof PlanJson.Type

// An action Claude may propose while some parts are off, as `followable` takes it: read from one of
// these metrics, or ticked by hand. Two shapes, so that the JSON Schema it is held to says it
export const proposedActionOf = (metrics: ReadonlyArray<Metric>) => {
  const checks = Arr.filter(CHECKS, (check) => metrics.includes(check.fields.metric.literal))
  return Schema.Union([
    actionOf(Schema.Union(checks), Schema.Null),
    actionOf(Schema.Null, Schema.NullOr(DoseJson)),
  ])
}
export const proposedPlanOf = (metrics: ReadonlyArray<Metric>) => planOf(proposedActionOf(metrics))

export const doseOf = (action: Pick<ActionInput, 'dose'>): Dose | null => action.dose ?? null

// « 45 min », « 2,5 pages »
export const amountWords = (amount: number, unit: string) => `${fmt(amount, 2)} ${unit}`

// An action as it is named: « Étudier, 45 min »
export const actionWords = (text: string, dose: Dose | null) =>
  dose === null ? text : `${text}, ${amountWords(dose.target, dose.unit)}`

// An action of a method: its id, and the day its present form began
const ActionJson = Schema.Struct({ id: InstantSchema, from: StatusDay, ...ActionInputJson.fields })
export type Action = typeof ActionJson.Type

const methodFields = {
  name: Text(120),
  why: Schema.NullOr(Text(1000)),
  from: StatusDay,
  actions: Schema.Array(ActionJson).check(Schema.isBetweenLength(1, 3)),
  // The forms its actions had before they were adapted, each with its last day
  former: Schema.Array(Schema.Struct({ ...ActionJson.fields, until: StatusDay })),
}
const MethodJson = Schema.Struct(methodFields)
export type Method = typeof MethodJson.Type

const SAME_MEASURE = 'Pour garder ce que tu as déjà, laisse la mesure vide.'

const measureFields = {
  label: Text(60),
  unit: Schema.String.check(Schema.isMaxLength(20)),
  start: Schema.Finite,
  target: Schema.Finite,
}
const ValueJson = Schema.Struct({ day: StatusDay, value: Schema.Finite })

// What is measured, from where to where; the start is never the target
const MeasureInputJson = Schema.Struct(measureFields).check(
  Schema.makeFilter((measure) => measure.start !== measure.target || SAME_MEASURE)
)
const MeasureJson = Schema.Struct({
  ...measureFields,
  // One a day, the oldest first
  values: Schema.Array(ValueJson).check(
    Schema.makeFilter(
      (values) =>
        new Set(Arr.map(values, (value) => value.day)).size === values.length || 'one value a day'
    )
  ),
}).check(Schema.makeFilter((measure) => measure.start !== measure.target || SAME_MEASURE))
export type Measure = typeof MeasureJson.Type

const GoalStateJson = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('open') }),
  Schema.Struct({ kind: Schema.Literals(['reached', 'dropped']), on: StatusDay }),
])

// What a goal's state is asked to become
export const StateKindJson = Schema.Literals(['open', 'reached', 'dropped'])

// What has stopped the person so far: the methods must get around it
export const ObstacleJson = Schema.NullOr(Text(1000))

// In front, two goals at most, or only kept going
export const PriorityJson = Schema.Literals(['focus', 'maintain'])
// After how many days of a method its measure should have moved
export const ResultAfterJson = Schema.Int.check(Schema.isBetween({ minimum: 7, maximum: 365 }))
const isResultAfter = Schema.is(ResultAfterJson)

// The one thing to do next
export const NextStepJson = Schema.NullOr(Text(200))

// What the person may say of a goal besides, absent until then
const saidFields = {
  // An injury excuses the goal's days, or not (see needsBody)
  needs_body: Schema.optionalKey(Schema.Boolean),
  priority: Schema.optionalKey(PriorityJson),
  result_after_days: Schema.optionalKey(ResultAfterJson),
  next_step: Schema.optionalKey(NextStepJson),
}

// A first result on the way: by when, and the day it was reached; null: no date, not yet
const milestoneFields = {
  text: Text(200),
  by: Schema.NullOr(StatusDay),
  done: Schema.NullOr(StatusDay),
}
const MilestoneJson = Schema.Struct({ id: InstantSchema, ...milestoneFields })
export type Milestone = typeof MilestoneJson.Type

// One milestone at a time, so that a page left open never drops those added since: without an id it is
// added; with its id what is given of it changes, the rest left as another device put it, or it is taken
// away (to null)
const MilestoneInputJson = Schema.Struct(milestoneFields)
export const MilestoneEditJson = MilestoneInputJson.mapFields(Struct.map(Schema.optionalKey))
export const MilestoneChangeJson = Schema.Union([
  Schema.Struct({ milestone: Schema.Null, to: MilestoneInputJson }),
  Schema.Struct({ milestone: InstantSchema, to: Schema.NullOr(MilestoneEditJson) }),
])
export type MilestoneChange = typeof MilestoneChangeJson.Type

// Why an action was skipped, one of five
export const SkipReasonJson = Schema.Literals(['forgot', 'no_time', 'tired', 'too_long', 'unclear'])
export type SkipReason = typeof SkipReasonJson.Type
export const SKIP_WORDS: Readonly<Record<SkipReason, string>> = {
  forgot: 'Oublié',
  no_time: 'Pas le temps',
  tired: 'Fatigué',
  too_long: 'Trop long',
  unclear: 'Flou',
}

// A day an action went by undone; why null: the question was let go by, and is not asked again
const SkipJson = Schema.Struct({
  action: InstantSchema,
  day: StatusDay,
  why: Schema.NullOr(SkipReasonJson),
})

// Seven days of trying something on an action, in the words accepted; how it went is worked out from
// the days (see challenges.ts). The lever is any text, not one of a list: an older version of the app
// must still read the file
const ChallengeJson = Schema.Struct({
  id: InstantSchema,
  action: InstantSchema,
  lever: Text(40),
  idea: Text(300),
  from: StatusDay,
})
export type Challenge = typeof ChallengeJson.Type

const GoalJson = Schema.Struct({
  id: InstantSchema,
  title: Text(200),
  why: Schema.NullOr(Text(1000)),
  // Absent from the goals written before it was asked
  obstacle: Schema.optionalKey(ObstacleJson),
  ...saidFields,
  by: Schema.NullOr(StatusDay),
  state: GoalStateJson,
  measure: Schema.NullOr(MeasureJson),
  // The one followed, and the ones before it with their last day: two are never followed at once.
  // Replaced, that day was a whole one; closed with its goal, it was not
  method: Schema.NullOr(MethodJson),
  past: Schema.Array(
    Schema.Struct({
      ...methodFields,
      until: StatusDay,
      ended: Schema.Literals(['replaced', 'closed']),
    })
  ),
  // The days an action checked by hand was done, and how much of it that day in all; without an
  // amount, the whole of what it asked
  ticks: Schema.Array(
    Schema.Struct({
      action: InstantSchema,
      day: StatusDay,
      amount: Schema.optionalKey(AmountJson),
    })
  ),
  // Absent from the goals written before they were
  milestones: Schema.optionalKey(Schema.Array(MilestoneJson)),
  skips: Schema.optionalKey(Schema.Array(SkipJson)),
  challenges: Schema.optionalKey(Schema.Array(ChallengeJson)),
})
export type Goal = typeof GoalJson.Type
export type OpenGoal = Goal & { readonly state: { readonly kind: 'open' } }

// The file: every goal, open or closed, as created
export const GoalsJson = Schema.Array(GoalJson)
export type GoalList = ReadonlyArray<Goal>

export const GoalInputJson = Schema.Struct({
  title: Text(200),
  why: Schema.NullOr(Text(1000)),
  obstacle: Schema.optionalKey(ObstacleJson),
  ...saidFields,
  by: Schema.NullOr(StatusDay),
  measure: Schema.NullOr(MeasureInputJson),
})
export type GoalInput = typeof GoalInputJson.Type
// What changes in a goal, the rest left as it is
export type GoalEdit = Partial<Omit<GoalInput, 'measure'>>

export const CLOSED = 'Cet objectif est terminé. Rouvre-le d’abord.'
export const GONE = 'Cet objectif n’existe plus.'
const PAST = 'Cette date est déjà passée.'
const NO_ACTION = 'Cette action n’est plus dans la méthode suivie.'
const CROWDED = 'Deux objectifs sont déjà en avant. Passe-en un en entretien d’abord.'

const todayOf = (at: number) => parisWall(at).day

const isOpen = (goal: Goal): goal is OpenGoal => goal.state.kind === 'open'

// The one guard: a closed goal is opened again before anything else changes in it
export const openOf = (goal: Goal): Result.Result<OpenGoal, string> =>
  isOpen(goal) ? Result.succeed(goal) : Result.fail(CLOSED)

// One id no other in `taken` holds
export const freeInstant = (taken: ReadonlySet<string>, at: number): Instant =>
  pipe(
    freeInstants(taken, at, 1),
    Arr.head,
    Option.getOrElse(() => instantOf(at))
  )

const inFront = (goals: GoalList) =>
  Arr.filter(goals, (goal) => isOpen(goal) && goal.priority === 'focus').length

// Two open goals in front at most, whatever put one there; a file that holds more may keep them
const roomy =
  (before: GoalList) =>
  (changed: Changed<GoalList, Goal>): Result.Result<Changed<GoalList, Goal>, string> =>
    inFront(changed.next) > Math.max(2, inFront(before))
      ? Result.fail(CROWDED)
      : Result.succeed(changed)

export const createdGoal = (
  current: GoalList | null,
  input: GoalInput,
  at: number
): Result.Result<Changed<GoalList, Goal>, string> => {
  const goals = current ?? []
  if (input.by !== null && input.by < todayOf(at)) {
    return Result.fail(PAST)
  }
  const goal: Goal = {
    id: freeInstant(new Set(Arr.map(goals, (other) => other.id)), at),
    ...input,
    state: { kind: 'open' },
    measure: input.measure === null ? null : { ...input.measure, values: [] },
    method: null,
    past: [],
    ticks: [],
  }
  return roomy(goals)({ next: [...goals, goal], answer: goal })
}

export const goalOf = (goals: GoalList, id: Instant): Result.Result<Goal, string> =>
  Option.match(
    Arr.findFirst(goals, (goal) => goal.id === id),
    { onNone: () => Result.fail(GONE), onSome: Result.succeed }
  )

// The look-up and the put-back of every change to one goal
export const changedGoal = (
  current: GoalList | null,
  id: Instant,
  change: (goal: Goal) => Result.Result<Goal, string>
): Result.Result<Changed<GoalList, Goal>, string> => {
  const goals = current ?? []
  return pipe(
    goalOf(goals, id),
    Result.flatMap(change),
    Result.map((next) => ({
      next: Arr.map(goals, (other) => (other.id === id ? next : other)),
      answer: next,
    })),
    Result.flatMap(roomy(goals))
  )
}

// The method followed, then the ones tried
export const methodsOf = (goal: Goal): ReadonlyArray<Method> => [
  ...(goal.method === null ? [] : [goal.method]),
  ...goal.past,
]

// The methods a goal had, the oldest first, each with its last day, null for the one followed
export const spansOf = ({
  method,
  past,
}: Goal): ReadonlyArray<{ readonly method: Method; readonly until: string | null }> => [
  ...Arr.map(past, (one) => ({ method: one, until: one.until })),
  ...(method === null ? [] : [{ method, until: null }]),
]

// The one it followed on a day; none: it had none then, or was closed
export const methodOn = (goal: Goal, day: string): Option.Option<Method> => {
  const { state } = goal
  return state.kind !== 'open' && state.on < day
    ? Option.none()
    : Option.map(
        Arr.findFirst(
          spansOf(goal),
          ({ method, until }) => method.from <= day && (until === null || day <= until)
        ),
        ({ method }) => method
      )
}

const actionIdsOf = (goal: Goal) =>
  new Set(Arr.flatMap(methodsOf(goal), (method) => Arr.map(method.actions, (action) => action.id)))

const PHYSICAL: ReadonlySet<Metric> = new Set(['steps', 'active_min'])

// Whether an injury excuses the goal's days: what the person said, else whether an action of its
// methods was ever read from the steps or the active minutes
export const needsBody = (goal: Goal): boolean =>
  goal.needs_body ??
  Arr.some(methodsOf(goal), (method) =>
    Arr.some(
      [...method.actions, ...method.former],
      (action) => action.check !== null && PHYSICAL.has(action.check.metric)
    )
  )

// The plan followed from today, its actions with ids no action of the goal has
const methodFrom = (goal: Goal, plan: Plan, at: number): Method => {
  const today = todayOf(at)
  return {
    name: plan.name,
    why: plan.why,
    from: today,
    actions: Arr.zipWith(
      plan.actions,
      freeInstants(actionIdsOf(goal), at, plan.actions.length),
      (action, id) => ({ id, from: today, ...action })
    ),
    former: [],
  }
}

// An action as it was asked for
export const inputOf = ({ id: _id, from: _from, ...input }: Action): ActionInput => input

const planOfMethod = (method: Method): Plan => ({
  name: method.name,
  why: method.why,
  actions: Arr.map(method.actions, inputOf),
})

// Opened again: the same day nothing is lost; on a later one its method goes to the ones tried,
// until the day it was closed, and the same one starts today. The days it was closed are no one's
const reopened = (goal: Goal, on: string, at: number): Goal => {
  const open: Goal = { ...goal, state: { kind: 'open' } }
  if (goal.method === null || on === todayOf(at)) {
    return open
  }
  return {
    ...open,
    method: methodFrom(goal, planOfMethod(goal.method), at),
    past: [...goal.past, { ...goal.method, until: on, ended: 'closed' }],
  }
}

// The one transition: open ⇄ reached, open ⇄ dropped; reached ⇄ dropped goes through open
export const withState = (
  goal: Goal,
  to: Goal['state']['kind'],
  at: number
): Result.Result<Goal, string> => {
  const { state } = goal
  if (to === 'open') {
    return Result.succeed(state.kind === 'open' ? goal : reopened(goal, state.on, at))
  }
  if (state.kind === 'open') {
    return Result.succeed({ ...goal, state: { kind: to, on: todayOf(at) } })
  }
  return state.kind === to ? Result.succeed(goal) : Result.fail(CLOSED)
}

export const editedGoal = (
  goal: OpenGoal,
  edit: GoalEdit,
  at: number
): Result.Result<Goal, string> =>
  // A date that passed while the goal was open stays as it is
  edit.by !== undefined && edit.by !== null && edit.by !== goal.by && edit.by < todayOf(at)
    ? Result.fail(PAST)
    : Result.succeed({ ...goal, ...edit })

const MAX_MILESTONES = 20

// Those without a date after every other, then as they were added
const byDate = Order.combine(
  Order.mapInput(Order.String, ({ by }: Milestone) => by ?? '9999-12-31'),
  Order.mapInput(Order.String, ({ id }: Milestone) => id)
)

// A goal's milestones by their date, one of them added, changed or taken away
export const withMilestone = (
  goal: OpenGoal,
  { milestone: id, to }: MilestoneChange,
  at: number
): Result.Result<Goal, string> => {
  const milestones = goal.milestones ?? []
  const withOne = (others: ReadonlyArray<Milestone>, one: Milestone): Result.Result<Goal, string> =>
    one.done !== null && one.done > todayOf(at)
      ? Result.fail('Un jalon ne s’atteint pas un jour à venir.')
      : Result.succeed({ ...goal, milestones: Arr.sort([...others, one], byDate) })
  if (id === null) {
    const taken = new Set(Arr.map(milestones, (one) => one.id))
    return milestones.length >= MAX_MILESTONES
      ? Result.fail('Vingt jalons au plus : retire-en un d’abord.')
      : withOne(milestones, { id: freeInstant(taken, at), ...to })
  }
  const others = Arr.filter(milestones, (one) => one.id !== id)
  return Option.match(
    Arr.findFirst(milestones, (one) => one.id === id),
    {
      onNone: () => Result.fail('Ce jalon n’existe plus.'),
      onSome: (held) =>
        to === null
          ? Result.succeed({ ...goal, milestones: others })
          : withOne(others, { ...held, ...to }),
    }
  )
}

// The one followed goes to the ones tried, until yesterday; one that began today leaves no trace, all
// that was said of its actions with it: nobody tried it
export const withMethod = (goal: OpenGoal, plan: Plan, at: number): Goal => {
  const followed = goal.method
  const next = methodFrom(goal, plan, at)
  if (followed === null) {
    return { ...goal, method: next }
  }
  if (followed.from === next.from) {
    const gone = new Set(Arr.map(followed.actions, (action) => action.id))
    const isLeft = ({ action }: { readonly action: Instant }) => !gone.has(action)
    return {
      ...goal,
      method: next,
      ticks: Arr.filter(goal.ticks, isLeft),
      ...(goal.skips && { skips: Arr.filter(goal.skips, isLeft) }),
      ...(goal.challenges && { challenges: Arr.filter(goal.challenges, isLeft) }),
    }
  }
  return {
    ...goal,
    method: next,
    past: [...goal.past, { ...followed, until: addDays(next.from, -1), ended: 'replaced' }],
  }
}

// An action of the method followed, and that method
export const followedAction = (
  goal: Goal,
  id: Instant
): Result.Result<{ readonly method: Method; readonly action: Action }, string> => {
  const { method } = goal
  return pipe(
    Arr.findFirst(method?.actions ?? [], (action) => action.id === id),
    Option.match({
      onNone: () => Result.fail(NO_ACTION),
      onSome: (action) =>
        method === null ? Result.fail(NO_ACTION) : Result.succeed({ method, action }),
    })
  )
}

// One action changed in place: the same method, its history kept, this action counted from today.
// The form it had stays with its last day, yesterday; a form begun today leaves no trace, nor does the
// challenge begun with it. What was noted today goes when the action is no longer counted in its unit;
// its dose given up, a day already done is still ticked
export const withAction = (
  goal: OpenGoal,
  id: Instant,
  to: ActionInput,
  at: number
): Result.Result<Goal, string> =>
  Result.map(followedAction(goal, id), ({ method, action }) => {
    const today = todayOf(at)
    const [had, has] = [doseOf(action), doseOf(to)]
    const stillTicked = (tick: Goal['ticks'][number]): Goal['ticks'] => {
      const { amount, ...ticked } = tick
      if (tick.action !== id || tick.day !== today || amount === undefined || had === null) {
        return [tick]
      }
      if (has !== null) {
        return has.unit === had.unit ? [tick] : []
      }
      return amount >= had.short ? [ticked] : []
    }
    const isOlder = ({ action: on, from }: Challenge) => on !== id || from !== today
    return {
      ...goal,
      ticks: Arr.flatMap(goal.ticks, stillTicked),
      ...(goal.challenges && { challenges: Arr.filter(goal.challenges, isOlder) }),
      method: {
        ...method,
        actions: Arr.map(method.actions, (one) =>
          one.id === id ? { id, from: today, ...to } : one
        ),
        former:
          action.from === today
            ? method.former
            : [...method.former, { ...action, until: addDays(today, -1) }],
      },
    }
  })

// Seven days of trying something on one of its actions, from today
export const withChallenge = (
  goal: OpenGoal,
  tried: Pick<Challenge, 'action' | 'idea' | 'lever'>,
  at: number
): Goal => {
  const challenges = goal.challenges ?? []
  const id = freeInstant(new Set(Arr.map(challenges, (one) => one.id)), at)
  return { ...goal, challenges: [...challenges, { id, ...tried, from: todayOf(at) }] }
}

// A form of an action: the first day of the forms it goes on with, its last day (null: in force)
export interface Form {
  readonly action: Action
  readonly since: string
  readonly until: string | null
}

// A form, and the last unit the forms it goes on with were counted in
interface InRun extends Form {
  readonly unit: string | null
}

// A form goes on with the one before when its dose alone was changed, in the unit they are counted in:
// minutes and pages do not add up. Any other change starts the action again, even one that changes
// nothing: two forms without a dose are two runs, as they were before the doses
const goesOn = (before: InRun, after: Action): boolean => {
  const [had, has] = [doseOf(before.action), doseOf(after)]
  return (
    before.action.text === after.text &&
    before.action.cue === after.cue &&
    before.action.per_week === after.per_week &&
    Equal.equals(before.action.check, after.check) &&
    (had !== null || has !== null) &&
    (has === null || before.unit === null || has.unit === before.unit)
  )
}

const nextForm = (before: InRun | null, action: Action, until: string | null): InRun => {
  const run = before !== null && goesOn(before, action) ? before : null
  return {
    action,
    since: run?.since ?? action.from,
    until,
    unit: doseOf(action)?.unit ?? run?.unit ?? null,
  }
}

// Every form an action of a method had, the oldest first, the present one last
export const formsOf = (method: Method, action: Action): Arr.NonEmptyReadonlyArray<Form> => {
  const former = Arr.reduce(
    Arr.filter(method.former, (form) => form.id === action.id),
    Arr.empty<InRun>(),
    (forms, form) =>
      Arr.append(forms, nextForm(Option.getOrNull(Arr.last(forms)), form, form.until))
  )
  return Arr.append(former, nextForm(Option.getOrNull(Arr.last(former)), action, null))
}

// The present one with those it goes on with: its run
export const runOf = (forms: Arr.NonEmptyReadonlyArray<Form>): Arr.NonEmptyReadonlyArray<Form> => {
  const now = Arr.lastNonEmpty(forms)
  return Arr.append(
    Arr.filter(Arr.initNonEmpty(forms), (form) => form.since === now.since),
    now
  )
}

// The one in force on a day, none before the first
export const formOn = (forms: ReadonlyArray<Form>, day: string): Option.Option<Form> =>
  Arr.findLast(forms, (form) => form.action.from <= day)

// What is said by hand of a day of an action: done, amount its total in its dose's unit; or not done,
// and why (null: the question was let go by); not done and no why, nothing is said of it any more
export interface Tick {
  readonly action: Instant
  readonly day: string
  readonly done: boolean
  readonly amount?: number
  readonly why?: SkipReason | null
}

interface HandDay {
  readonly action: Instant
  readonly day: string
}

const isSameDay = (one: HandDay) => (other: HandDay) =>
  other.action === one.action && other.day === one.day

// The forms of an action of which something is said by hand of a day: today or one of the 28 days
// before, from its first day; what is read from the data says itself
const handForms = (
  goal: OpenGoal,
  { action: id, day }: HandDay,
  at: number
): Result.Result<Arr.NonEmptyReadonlyArray<Form>, string> =>
  Result.flatMap(followedAction(goal, id), ({ method, action }) => {
    const today = todayOf(at)
    if (action.check !== null) {
      return Result.fail('Cette action se lit dans tes données : elle ne se coche pas.')
    }
    if (day > today) {
      return Result.fail('Un jour à venir ne se coche pas.')
    }
    if (day < addDays(today, -28)) {
      return Result.fail('Un jour se coche jusqu’à 28 jours en arrière.')
    }
    const forms = formsOf(method, action)
    return day < Arr.lastNonEmpty(forms).since
      ? Result.fail('Ce jour est avant le début de cette action.')
      : Result.succeed(forms)
  })

// The amount of a tick is for a day the action had a dose. A day done keeps the cause it was given
// before, which says nothing while it is done (see levers.ts); one skipped is no longer done
export const withTick = (goal: OpenGoal, tick: Tick, at: number): Result.Result<Goal, string> =>
  Result.flatMap(handForms(goal, tick, at), (forms) => {
    const { action, day, done, why, ...noted } = tick
    const dosed = Option.exists(formOn(forms, day), (form) => doseOf(form.action) !== null)
    if (noted.amount !== undefined && !dosed) {
      return Result.fail('Ce jour-là, cette action n’avait pas de durée : coche-la sans durée.')
    }
    if (done && why !== undefined) {
      return Result.fail('Une séance faite n’a pas été sautée.')
    }
    const isOther = (other: HandDay) => !isSameDay(tick)(other)
    const ticks = Arr.filter(goal.ticks, isOther)
    if (done) {
      return Result.succeed({ ...goal, ticks: [...ticks, { action, day, ...noted }] })
    }
    const skips = goal.skips && Arr.filter(goal.skips, isOther)
    return Result.succeed({
      ...goal,
      ticks,
      ...(skips && { skips }),
      ...(why !== undefined && { skips: [...(skips ?? []), { action, day, why }] }),
    })
  })

// What a day of an action holds, said by hand: sent again as a tick, it puts the day back
export type DayNote =
  | { readonly done: true; readonly amount?: number }
  | { readonly done: false; readonly why: SkipReason | null }

export const dayNoteOf = (goal: Goal, hand: HandDay): DayNote | null =>
  pipe(
    Arr.findFirst(goal.ticks, isSameDay(hand)),
    Option.map(({ action: _action, day: _day, ...noted }): DayNote => ({ done: true, ...noted })),
    Option.orElse(() =>
      Option.map(Arr.findFirst(goal.skips ?? [], isSameDay(hand)), ({ why }): DayNote => ({
        done: false,
        why,
      }))
    ),
    Option.getOrNull
  )

// Values by their day, the earliest first
export const byDay = Order.mapInput(Order.String, (value: { readonly day: string }) => value.day)

// The measure's value of a day, null when none was noted
export const notedOn = ({ measure }: Goal, day: string): number | null =>
  pipe(
    Arr.findFirst(measure?.values ?? [], (noted) => noted.day === day),
    Option.map(({ value }) => value),
    Option.getOrNull
  )

// The measure's value of a day, the one noted before replaced, or taken away (null)
export const withValue = (
  goal: OpenGoal,
  { day, value }: { readonly day: string; readonly value: number | null },
  at: number
): Result.Result<Goal, string> => {
  const { measure } = goal
  if (measure === null) {
    return Result.fail('Cet objectif n’a pas de mesure.')
  }
  if (day > todayOf(at)) {
    return Result.fail('Un jour à venir ne se note pas.')
  }
  const others = Arr.filter(measure.values, (other) => other.day !== day)
  const values = value === null ? others : Arr.sort([...others, { day, value }], byDay)
  return Result.succeed({ ...goal, measure: { ...measure, values } })
}

// The forms, their fields as typed

const TypedDoseJson = Schema.Struct({
  unit: Schema.String,
  target: Schema.String,
  short: Schema.String,
  step: Schema.String,
})
type TypedDose = typeof TypedDoseJson.Type

export const TypedActionJson = Schema.Struct({
  text: Schema.String,
  cue: Schema.String,
  per_week: Schema.String,
  // null: ticked by hand
  metric: Schema.NullOr(Schema.Literals(METRICS)),
  // The metric's number, or the bedtime's clock
  than: Schema.String,
  dose: Schema.NullOr(TypedDoseJson),
})
export type TypedAction = typeof TypedActionJson.Type

const thanOf = (check: Check | null) => {
  if (check === null) {
    return ''
  }
  return check.metric === 'bedtime' ? check.before : String(check.at_least)
}

const typedDose = (dose: Dose): TypedDose => ({
  unit: dose.unit,
  target: fieldNumber(dose.target),
  short: fieldNumber(dose.short),
  step: fieldNumber(dose.step),
})

// An action as its form shows it
export const typedAction = (action: ActionInput): TypedAction => {
  const dose = doseOf(action)
  return {
    text: action.text,
    cue: action.cue,
    per_week: String(action.per_week),
    metric: action.check?.metric ?? null,
    than: thanOf(action.check),
    dose: dose === null ? null : typedDose(dose),
  }
}

// A text filled in, within its length
const written = (value: string, max: number, empty: string): Result.Result<string, string> => {
  const trimmed = Str.trim(value)
  if (trimmed === '') {
    return Result.fail(empty)
  }
  return Str.length(trimmed) > max ? Result.fail(`${max} signes au plus.`) : Result.succeed(trimmed)
}

// A text that may stay empty: null
const optional = (value: string, max: number): Result.Result<string | null, string> => {
  const trimmed = Str.trim(value)
  if (trimmed === '') {
    return Result.succeed(null)
  }
  return Str.length(trimmed) > max ? Result.fail(`${max} signes au plus.`) : Result.succeed(trimmed)
}

const isClock = Schema.is(ClockSchema)

const checkTyped = (metric: Metric | null, than: string): Result.Result<Check | null, string> => {
  if (metric === null) {
    return Result.succeed(null)
  }
  if (metric === 'bedtime') {
    const before = Str.trim(than)
    return isClock(before)
      ? Result.succeed({ metric, before })
      : Result.fail('Écris l’heure : 23:30.')
  }
  const { min, max, whole } = AT_LEAST[metric]
  const value = typedNumber(than)
  return value !== null && value >= min && value <= max && (!whole || Number.isInteger(value))
    ? Result.succeed({ metric, at_least: value })
    : Result.fail(`Au moins : de ${fmt(min)} à ${fmt(max)}${whole ? '' : ', virgule permise'}.`)
}

export const amountTyped = (typed: string, label: string): Result.Result<number, string> => {
  const value = typedNumber(typed)
  return value !== null && isAmount(value)
    ? Result.succeed(value)
    : Result.fail(`${label} : un nombre, ${fmt(MAX_AMOUNT)} au plus.`)
}

const doseTyped = (typed: TypedDose): Result.Result<Dose, string> =>
  Result.gen(function* () {
    const unit = yield* written(typed.unit, 20, 'Écris l’unité : min, pages.')
    const target = yield* amountTyped(typed.target, 'Cible')
    const short = yield* amountTyped(typed.short, 'Version courte')
    const step = yield* amountTyped(typed.step, 'Pas')
    return short < target ? { unit, target, short, step } : yield* Result.fail(SHORT_OVER)
  })

// The dose typed is read only for an action ticked by hand
export const actionTyped = (typed: TypedAction): Result.Result<AdaptedAction, string> =>
  Result.gen(function* () {
    const text = yield* written(typed.text, 200, 'Écris l’action.')
    const cue = yield* written(typed.cue, 200, 'Écris quand tu la fais : « après … ».')
    const perWeek = typedNumber(typed.per_week)
    if (perWeek === null || !Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) {
      return yield* Result.fail('Fois par semaine : de 1 à 7.')
    }
    const check = yield* checkTyped(typed.metric, typed.than)
    const dose = typed.dose === null || check !== null ? null : yield* doseTyped(typed.dose)
    return { text, cue, per_week: perWeek, check, dose }
  })

const isEmpty = (typed: TypedAction) => Str.trim(typed.text) === '' && Str.trim(typed.cue) === ''

// An empty action is left out, none at all refused
export const planTyped = (typed: {
  readonly name: string
  readonly actions: ReadonlyArray<TypedAction>
}): Result.Result<Plan, string> =>
  Result.gen(function* () {
    const name = yield* written(typed.name, 120, 'Donne un nom à ta méthode.')
    const filled = Arr.filter(
      Arr.map(typed.actions, (action, index) => ({ action, number: index + 1 })),
      ({ action }) => !isEmpty(action)
    )
    if (filled.length === 0) {
      return yield* Result.fail('Écris au moins une action.')
    }
    if (filled.length > 3) {
      return yield* Result.fail('Trois actions au plus.')
    }
    const actions = yield* Result.all(
      Arr.map(filled, ({ action, number }) =>
        Result.mapError(actionTyped(action), (why) => `Action ${number} : ${why}`)
      )
    )
    return { name, why: null, actions }
  })

export const resultAfterTyped = (typed: string): Result.Result<number, string> => {
  const days = typedNumber(typed)
  return days !== null && isResultAfter(days)
    ? Result.succeed(days)
    : Result.fail('Résultat attendu : de 7 à 365 jours.')
}

const isEveryEmpty = (values: ReadonlyArray<string>) =>
  Arr.every(values, (value) => Str.trim(value) === '')

const measureTyped = (typed: {
  readonly label: string
  readonly unit: string
  readonly start: string
  readonly target: string
}): Result.Result<GoalInput['measure'], string> =>
  Result.gen(function* () {
    if (isEveryEmpty([typed.label, typed.unit, typed.start, typed.target])) {
      return null
    }
    const label = yield* written(typed.label, 60, 'Dis ce que tu mesures.')
    const unit = (yield* optional(typed.unit, 20)) ?? ''
    const start = typedNumber(typed.start)
    if (start === null) {
      return yield* Result.fail('Le départ est un nombre.')
    }
    const target = typedNumber(typed.target)
    if (target === null) {
      return yield* Result.fail('La cible est un nombre.')
    }
    return start === target ? yield* Result.fail(SAME_MEASURE) : { label, unit, start, target }
  })

export const goalTyped = (typed: {
  readonly title: string
  readonly why: string
  readonly obstacle: string
  readonly by: string
  readonly label: string
  readonly unit: string
  readonly start: string
  readonly target: string
}): Result.Result<GoalInput & { readonly obstacle: string | null }, string> =>
  Result.gen(function* () {
    const title = yield* written(typed.title, 200, 'Écris ce que tu veux.')
    const why = yield* optional(typed.why, 1000)
    const obstacle = yield* optional(typed.obstacle, 1000)
    const by = Str.trim(typed.by)
    if (by !== '' && !isDay(by)) {
      return yield* Result.fail('La date s’écrit AAAA-MM-JJ.')
    }
    return { title, why, obstacle, by: by === '' ? null : by, measure: yield* measureTyped(typed) }
  })
