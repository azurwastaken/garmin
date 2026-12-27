import { Array as Arr, Option, Order, Result, Schema, String as Str, pipe } from 'effect'

import { ClockSchema, freeInstants, instantOf, InstantSchema } from '../caffeine/intake.ts'
import type { Instant } from '../caffeine/intake.ts'
import { addDays, isDay, minuteOf, parisWall } from '../days.ts'
import { FEATURE_LABELS } from '../features.ts'
import { fmt } from '../format.ts'
import type { Changed } from '../json-files.ts'
import { StatusDay } from '../morning/status.ts'
import { typedNumber } from '../numbers.ts'
import { Between, Text } from '../nutrition/plan.ts'

// A life goal, without I/O: its method (one to three actions, each with its cue, its times a week
// and a check when the app's data can tell), the methods already tried, the days ticked by hand
// and the values of its measure. Data/goals.json holds them all (see goals.ts); every change here
// is a pure function of the goal, a refusal a French sentence for the page.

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

// The checks of these metrics only (what Claude may propose while some parts are off)
export const checkOf = (metrics: ReadonlyArray<Metric>) =>
  Schema.Union(Arr.filter(CHECKS, (check) => metrics.includes(check.fields.metric.literal)))

const CheckJson = Schema.Union(CHECKS)
export type Check = typeof CheckJson.Type
export type Metric = Check['metric']

// Every metric, in the order the page offers them
export const METRICS: ReadonlyArray<Metric> = Arr.map(
  CHECKS,
  (check) => check.fields.metric.literal
)

// A clock on the noon axis, as a bedtime is counted: 00:30 is after 23:00
const fromNoon = (clock: string) => (minuteOf(clock) + 720) % 1440

const PART_OFF = `Cette action se lit dans tes repas, et la partie ${FEATURE_LABELS.nutrition.name} est éteinte.`

// Actions read only from the metrics of the parts on: the meals' are off with nutrition
export const readable = (
  metrics: ReadonlyArray<Metric>,
  actions: ReadonlyArray<ActionInput>
): Result.Result<void, string> =>
  Arr.every(actions, (action) => action.check === null || metrics.includes(action.check.metric))
    ? Result.void
    : Result.fail(PART_OFF)

// A day's value against the check; a bedtime on the clock itself is on time
export const meets = (check: Check, value: number) =>
  check.metric === 'bedtime' ? value <= fromNoon(check.before) : value >= check.at_least

const actionInputOf = <C extends Schema.Top>(check: C) =>
  Schema.Struct({
    text: Text(200),
    // When it is done: « après le déjeuner »
    cue: Text(200),
    per_week: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 7 })),
    check: Schema.NullOr(check),
  })

// What Claude proposes, what is written by hand, what start_method takes
export const planOf = <C extends Schema.Top>(check: C) =>
  Schema.Struct({
    name: Text(120),
    why: Schema.NullOr(Text(1000)),
    actions: Schema.Array(actionInputOf(check)).check(Schema.isBetweenLength(1, 3)),
  })

export const ActionInputJson = actionInputOf(CheckJson)
export type ActionInput = typeof ActionInputJson.Type
export const PlanJson = planOf(CheckJson)
export type Plan = typeof PlanJson.Type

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

// Said by the person: an injury excuses the goal's days, or not (see needsBody)
const NeedsBodyJson = Schema.optionalKey(Schema.Boolean)

const GoalJson = Schema.Struct({
  id: InstantSchema,
  title: Text(200),
  why: Schema.NullOr(Text(1000)),
  // Absent from the goals written before it was asked
  obstacle: Schema.optionalKey(ObstacleJson),
  needs_body: NeedsBodyJson,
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
  // The days an action checked by hand was done
  ticks: Schema.Array(Schema.Struct({ action: InstantSchema, day: StatusDay })),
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
  needs_body: NeedsBodyJson,
  by: Schema.NullOr(StatusDay),
  measure: Schema.NullOr(MeasureInputJson),
})
export type GoalInput = typeof GoalInputJson.Type
// What changes in a goal, the rest left as it is
export type GoalEdit = Partial<Omit<GoalInput, 'measure'>>

const CLOSED = 'Cet objectif est terminé. Rouvre-le d’abord.'
const GONE = 'Cet objectif n’existe plus.'
const PAST = 'Cette date est déjà passée.'
const NO_ACTION = 'Cette action n’est plus dans la méthode suivie.'

const todayOf = (at: number) => parisWall(at).day

const isOpen = (goal: Goal): goal is OpenGoal => goal.state.kind === 'open'

// The one guard: a closed goal is opened again before anything else changes in it
export const openOf = (goal: Goal): Result.Result<OpenGoal, string> =>
  isOpen(goal) ? Result.succeed(goal) : Result.fail(CLOSED)

// One id no other in `taken` holds
const freeInstant = (taken: ReadonlySet<string>, at: number): Instant =>
  pipe(
    freeInstants(taken, at, 1),
    Arr.head,
    Option.getOrElse(() => instantOf(at))
  )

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
  return Result.succeed({ next: [...goals, goal], answer: goal })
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
  return Result.flatMap(goalOf(goals, id), (goal) =>
    Result.map(change(goal), (next) => ({
      next: Arr.map(goals, (other) => (other.id === id ? next : other)),
      answer: next,
    }))
  )
}

// The method followed, then the ones tried
export const methodsOf = (goal: Goal): ReadonlyArray<Method> => [
  ...(goal.method === null ? [] : [goal.method]),
  ...goal.past,
]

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

const planOfMethod = (method: Method): Plan => ({
  name: method.name,
  why: method.why,
  actions: Arr.map(method.actions, ({ id: _id, from: _from, ...action }) => action),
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

// The one followed goes to the ones tried, until yesterday; one that began today leaves no trace,
// its ticks with it: nobody tried it
export const withMethod = (goal: OpenGoal, plan: Plan, at: number): Goal => {
  const followed = goal.method
  const next = methodFrom(goal, plan, at)
  if (followed === null) {
    return { ...goal, method: next }
  }
  if (followed.from === next.from) {
    const gone = new Set(Arr.map(followed.actions, (action) => action.id))
    return {
      ...goal,
      method: next,
      ticks: Arr.filter(goal.ticks, (tick) => !gone.has(tick.action)),
    }
  }
  return {
    ...goal,
    method: next,
    past: [...goal.past, { ...followed, until: addDays(next.from, -1), ended: 'replaced' }],
  }
}

// An action of the method followed, and that method
const followedAction = (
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
// The form it had stays with its last day, yesterday; a form begun today leaves no trace
export const withAction = (
  goal: OpenGoal,
  id: Instant,
  to: ActionInput,
  at: number
): Result.Result<Goal, string> =>
  Result.map(followedAction(goal, id), ({ method, action }) => {
    const today = todayOf(at)
    return {
      ...goal,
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

// A tick is for today or one of the 28 days before, from the action's first day, by hand only
export const withTick = (
  goal: OpenGoal,
  tick: { readonly action: Instant; readonly day: string; readonly done: boolean },
  at: number
): Result.Result<Goal, string> =>
  Result.flatMap(followedAction(goal, tick.action), ({ action }) => {
    const today = todayOf(at)
    if (action.check !== null) {
      return Result.fail('Cette action se lit dans tes données : elle ne se coche pas.')
    }
    if (tick.day > today) {
      return Result.fail('Un jour à venir ne se coche pas.')
    }
    if (tick.day < addDays(today, -28)) {
      return Result.fail('Un jour se coche jusqu’à 28 jours en arrière.')
    }
    if (tick.day < action.from) {
      return Result.fail('Ce jour est avant le début de cette action.')
    }
    const others = Arr.filter(
      goal.ticks,
      (other) => other.action !== tick.action || other.day !== tick.day
    )
    return Result.succeed({
      ...goal,
      ticks: tick.done ? [...others, { action: tick.action, day: tick.day }] : others,
    })
  })

// Values by their day, the earliest first
export const byDay = Order.mapInput(Order.String, (value: { readonly day: string }) => value.day)

// The measure's value of a day, the one noted before replaced
export const withValue = (
  goal: OpenGoal,
  noted: { readonly day: string; readonly value: number },
  at: number
): Result.Result<Goal, string> => {
  const { measure } = goal
  if (measure === null) {
    return Result.fail('Cet objectif n’a pas de mesure.')
  }
  if (noted.day > todayOf(at)) {
    return Result.fail('Un jour à venir ne se note pas.')
  }
  const values = Arr.sort(
    Arr.append(
      Arr.filter(measure.values, (value) => value.day !== noted.day),
      { day: noted.day, value: noted.value }
    ),
    byDay
  )
  return Result.succeed({ ...goal, measure: { ...measure, values } })
}

// The forms, their fields as typed

export const TypedActionJson = Schema.Struct({
  text: Schema.String,
  cue: Schema.String,
  per_week: Schema.String,
  // null: ticked by hand
  metric: Schema.NullOr(Schema.Literals(METRICS)),
  // The metric's number, or the bedtime's clock
  than: Schema.String,
})
export type TypedAction = typeof TypedActionJson.Type

const thanOf = (check: Check | null) => {
  if (check === null) {
    return ''
  }
  return check.metric === 'bedtime' ? check.before : String(check.at_least)
}

// An action as its form shows it
export const typedAction = (action: ActionInput): TypedAction => ({
  text: action.text,
  cue: action.cue,
  per_week: String(action.per_week),
  metric: action.check?.metric ?? null,
  than: thanOf(action.check),
})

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

export const actionTyped = (typed: TypedAction): Result.Result<ActionInput, string> =>
  Result.gen(function* () {
    const text = yield* written(typed.text, 200, 'Écris l’action.')
    const cue = yield* written(typed.cue, 200, 'Écris quand tu la fais : « après … ».')
    const perWeek = typedNumber(typed.per_week)
    if (perWeek === null || !Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) {
      return yield* Result.fail('Fois par semaine : de 1 à 7.')
    }
    return { text, cue, per_week: perWeek, check: yield* checkTyped(typed.metric, typed.than) }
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
