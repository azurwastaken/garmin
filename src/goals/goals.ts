import { Array as Arr, Clock, Context, Effect, Layer, Result } from 'effect'
import type { SqlError } from 'effect/sql'

import { askClaude, Assistant } from '../assistant/assistant.ts'
import type { AssistantError } from '../assistant/claude-code.ts'
import type { Instant } from '../caffeine/intake.ts'
import { addDays, parisWall } from '../days.ts'
import { Database } from '../db.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import { Statuses } from '../morning/statuses.ts'
import { sessionsBetween } from '../nutrition/nutrition.ts'
import { withAbout } from '../profile/about.ts'
import type { KeptFact } from '../profile/fact.ts'
import { Settings } from '../settings.ts'

import { DAYS_AHEAD } from './adherence.ts'
import type { Known, Read } from './adherence.ts'
import { startedChallenge } from './challenges.ts'
import { awayDays, factsBetween, hardDays, metricsOf, restingDays } from './facts.ts'
import {
  changedGoal,
  createdGoal,
  dayNoteOf,
  editedGoal,
  followable,
  goalOf,
  METRICS,
  GoalsJson,
  needsBody,
  notedOn,
  openOf,
  withAction,
  withMethod,
  withMilestone,
  withState,
  withTick,
  withValue,
} from './goal.ts'
import type {
  ActionInput,
  DayNote,
  Goal,
  GoalEdit,
  GoalInput,
  GoalList,
  Metric,
  MilestoneChange,
  OpenGoal,
  Plan,
  Tick,
} from './goal.ts'
import {
  acceptedLever,
  adaptQuestion,
  factsSpan,
  goalViews,
  planQuestion,
  plansAsked,
  variantAsked,
} from './plans.ts'
import type { ActionVariant, GoalView, LeverAsked } from './plans.ts'

// The goals' store (data/goals.json, the source of truth, never in SQLite): each change a pure
// function of the goals under the file's lock, each view the goals as the app's data and the status
// periods say they hold today, and what is asked of Claude, never saved.

const FILE = 'goals.json'

type Refusal = ChangeRefused | Unreadable

// A goal as saved, and what the change took the place of: sent back, it undoes it
export interface Replaced<A> {
  readonly saved: Goal
  readonly replaced: A | null
}

const readsOf = (goals: GoalList, knownOf: (goal: Goal) => Known): ReadonlyArray<Read> =>
  Arr.map(goals, (goal) => ({ goal, known: knownOf(goal) }))

// One read of every goal, and when: each as it is seen that day, with what its days are judged by
export interface Seen {
  readonly at: number
  readonly goals: ReadonlyArray<{ readonly view: GoalView; readonly read: Read }>
}

export class Goals extends Context.Service<
  Goals,
  {
    // Every goal as of today, as created
    readonly views: Effect.Effect<ReadonlyArray<GoalView>, Unreadable | SqlError.SqlError>
    // The same as of a day gone by: at 00:30, the evening before is not over
    readonly viewsOn: (
      day: string
    ) => Effect.Effect<ReadonlyArray<GoalView>, Unreadable | SqlError.SqlError>
    // The same, with what the app knows of their days alone, whatever parts are on
    readonly reads: Effect.Effect<ReadonlyArray<Read>, Unreadable | SqlError.SqlError>
    // The views with the reads they are made of, for what counts both
    readonly seen: Effect.Effect<Seen, Unreadable | SqlError.SqlError>
    readonly create: (input: GoalInput) => Effect.Effect<Goal, Refusal>
    readonly edit: (id: Instant, edit: GoalEdit) => Effect.Effect<Goal, Refusal>
    readonly setState: (id: Instant, to: Goal['state']['kind']) => Effect.Effect<Goal, Refusal>
    readonly start: (id: Instant, plan: Plan) => Effect.Effect<Goal, Refusal>
    readonly adapt: (id: Instant, action: Instant, to: ActionInput) => Effect.Effect<Goal, Refusal>
    readonly tick: (id: Instant, tick: Tick) => Effect.Effect<Replaced<DayNote>, Refusal>
    // The measure's value of a day; null takes it away
    readonly note: (
      id: Instant,
      noted: { readonly day: string; readonly value: number | null }
    ) => Effect.Effect<Replaced<number>, Refusal>
    readonly setMilestone: (id: Instant, change: MilestoneChange) => Effect.Effect<Goal, Refusal>
    // The proposal of a goal's card taken up: what it changes, then its seven days from today
    readonly challenge: (
      id: Instant,
      asked: LeverAsked
    ) => Effect.Effect<Goal, Refusal | SqlError.SqlError>
    // Three plans for an open goal, nothing saved; told: what goes of its owner with the question
    readonly propose: (
      id: Instant,
      told: ReadonlyArray<KeptFact>
    ) => Effect.Effect<ReadonlyArray<Plan>, AssistantError | Refusal | SqlError.SqlError>
    // Three variants of one of its actions, nothing saved
    readonly vary: (
      id: Instant,
      action: Instant,
      told: ReadonlyArray<KeptFact>
    ) => Effect.Effect<ReadonlyArray<ActionVariant>, AssistantError | Refusal | SqlError.SqlError>
  }
>()('health/Goals') {
  static readonly layer = Layer.effect(
    Goals,
    Effect.gen(function* () {
      const files = yield* jsonFiles(GoalsJson)
      const database = yield* Database
      const statuses = yield* Statuses
      const settings = yield* Settings
      const assistant = yield* Assistant

      // A change of one goal, as of the clock's day
      const change = (
        id: Instant,
        apply: (goal: Goal, at: number) => Result.Result<Goal, string>
      ) =>
        Effect.flatMap(Clock.currentTimeMillis, (at) =>
          files.update(FILE, (current) => changedGoal(current, id, (goal) => apply(goal, at)))
        )
      // A change only an open goal takes
      const ofOpen =
        (apply: (goal: OpenGoal, at: number) => Result.Result<Goal, string>) =>
        (goal: Goal, at: number) =>
          Result.flatMap(openOf(goal), (open) => apply(open, at))
      // The same, with what `heldIn` finds in the goal before it
      const replacing = <A>(
        id: Instant,
        heldIn: (goal: Goal) => A | null,
        apply: (goal: OpenGoal, at: number) => Result.Result<Goal, string>
      ) =>
        Effect.flatMap(Clock.currentTimeMillis, (at) =>
          files.update(FILE, (current) =>
            Result.gen(function* () {
              const replaced = heldIn(yield* goalOf(current ?? [], id))
              const { next, answer } = yield* changedGoal(current, id, (goal) =>
                ofOpen(apply)(goal, at)
              )
              return { next, answer: { saved: answer, replaced } }
            })
          )
        )

      // The metrics of the parts on: the meals' are off with nutrition
      const metricsOn = Effect.map(settings.get, (now) => metricsOf(now.features))

      // The goals and what the app knows of the days of each, from the oldest method's first one:
      // as of the day given, else of today
      const seenWith = Effect.fnUntraced(function* (metrics: ReadonlyArray<Metric>, day?: string) {
        const goals = (yield* files.read(FILE)) ?? []
        const at = yield* Clock.currentTimeMillis
        const today = day ?? parisWall(at).day
        const span = factsSpan(goals, today)
        const [facts, sessions] = yield* Effect.all([
          factsBetween(span, metrics),
          sessionsBetween(span.from, span.to),
        ]).pipe(Effect.provideService(Database, database))
        const hard = hardDays(facts.get('sleep_h') ?? new Map(), sessions, span)
        const periods = yield* statuses.list
        const away = awayDays(periods, { ...span, to: addDays(today, DAYS_AHEAD) })
        const knownOf = (goal: Goal): Known => ({
          today,
          facts,
          resting: restingDays(periods, span, needsBody(goal)),
          away,
          hard,
        })
        return { at, goals, metrics, knownOf }
      })
      const seenOn = (day?: string) =>
        Effect.flatMap(metricsOn, (metrics) => seenWith(metrics, day))
      const seen = seenOn()
      const viewsOn = (day?: string) =>
        Effect.map(seenOn(day), ({ goals, knownOf }) => goalViews(goals, knownOf))

      const orRefused = <A>(result: Result.Result<A, string>) =>
        Effect.mapError(Effect.fromResult(result), (message) => new ChangeRefused({ message }))

      return {
        views: viewsOn(),
        viewsOn,
        reads: Effect.map(seenWith(METRICS), ({ goals, knownOf }) => readsOf(goals, knownOf)),
        seen: Effect.map(seen, ({ at, goals, knownOf }) => ({
          at,
          goals: Arr.zipWith(goalViews(goals, knownOf), readsOf(goals, knownOf), (view, read) => ({
            view,
            read,
          })),
        })),
        create: (input) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            files.update(FILE, (current) => createdGoal(current, input, at))
          ),
        edit: (id, edit) =>
          change(
            id,
            ofOpen((goal, at) => editedGoal(goal, edit, at))
          ),
        setState: (id, to) => change(id, (goal, at) => withState(goal, to, at)),
        start: (id, plan) =>
          Effect.flatMap(metricsOn, (metrics) =>
            change(
              id,
              ofOpen((goal, at) =>
                Result.map(followable(metrics, plan.actions), () => withMethod(goal, plan, at))
              )
            )
          ),
        adapt: (id, action, to) =>
          Effect.flatMap(metricsOn, (metrics) =>
            change(
              id,
              ofOpen((goal, at) =>
                Result.flatMap(followable(metrics, [to]), () => withAction(goal, action, to, at))
              )
            )
          ),
        tick: (id, tick) =>
          replacing(
            id,
            (goal) => dayNoteOf(goal, tick),
            (goal, at) => withTick(goal, tick, at)
          ),
        note: (id, noted) =>
          replacing(
            id,
            (goal) => notedOn(goal, noted.day),
            (goal, at) => withValue(goal, noted, at)
          ),
        setMilestone: (id, to) =>
          change(
            id,
            ofOpen((goal, at) => withMilestone(goal, to, at))
          ),
        challenge: (id, asked) =>
          Effect.gen(function* () {
            const { at, knownOf } = yield* seen
            return yield* files.update(FILE, (current) => {
              const goals = current ?? []
              return Result.flatMap(acceptedLever(goals, knownOf, id, asked), (lever) =>
                startedChallenge(goals, id, lever, at)
              )
            })
          }),
        propose: (id, told) =>
          Effect.gen(function* () {
            const { goals, metrics, knownOf } = yield* seen
            const asked = yield* orRefused(plansAsked(goals, knownOf, id))
            const answer = yield* askClaude(withAbout(planQuestion(asked, metrics), told)).pipe(
              Effect.provideService(Assistant, assistant)
            )
            return answer.plans
          }),
        vary: (id, action, told) =>
          Effect.gen(function* () {
            const { goals, metrics, knownOf } = yield* seen
            const asked = yield* orRefused(variantAsked(goals, knownOf, id, action))
            const answer = yield* askClaude(withAbout(adaptQuestion(asked, metrics), told)).pipe(
              Effect.provideService(Assistant, assistant)
            )
            return answer.variants
          }),
      }
    })
  )
}
