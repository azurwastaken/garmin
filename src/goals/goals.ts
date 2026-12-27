import { Array as Arr, Clock, Context, Effect, Layer, Result } from 'effect'
import type { SqlError } from 'effect/sql'

import { askClaude, Assistant } from '../assistant/assistant.ts'
import type { AssistantError } from '../assistant/claude-code.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'
import { Database } from '../db.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import { Statuses } from '../morning/statuses.ts'
import { Settings } from '../settings.ts'

import { awayDays, factsBetween, metricsOf, restingDays } from './facts.ts'
import {
  changedGoal,
  createdGoal,
  editedGoal,
  followable,
  goalOf,
  GoalsJson,
  needsBody,
  openOf,
  withAction,
  withMethod,
  withState,
  withTick,
  withValue,
} from './goal.ts'
import type {
  ActionInput,
  Goal,
  GoalEdit,
  GoalInput,
  GoalList,
  OpenGoal,
  Plan,
  Tick,
} from './goal.ts'
import { factsSpan, goalView, planQuestion } from './plans.ts'
import type { GoalView } from './plans.ts'

// The goals' store (data/goals.json, the source of truth, never in SQLite): each change a pure
// function of goal.ts under the file's lock, each view the goal as the app's data and the status
// periods say it holds today, and the plans asked of Claude, never saved.

const FILE = 'goals.json'

type Refusal = ChangeRefused | Unreadable

export class Goals extends Context.Service<
  Goals,
  {
    // Every goal as of today, as created
    readonly views: Effect.Effect<ReadonlyArray<GoalView>, Unreadable | SqlError.SqlError>
    readonly create: (input: GoalInput) => Effect.Effect<Goal, Refusal>
    readonly edit: (id: Instant, edit: GoalEdit) => Effect.Effect<Goal, Refusal>
    readonly setState: (id: Instant, to: Goal['state']['kind']) => Effect.Effect<Goal, Refusal>
    readonly start: (id: Instant, plan: Plan) => Effect.Effect<Goal, Refusal>
    readonly adapt: (id: Instant, action: Instant, to: ActionInput) => Effect.Effect<Goal, Refusal>
    readonly tick: (id: Instant, tick: Tick) => Effect.Effect<Goal, Refusal>
    readonly note: (
      id: Instant,
      noted: { readonly day: string; readonly value: number }
    ) => Effect.Effect<Goal, Refusal>
    // Three plans for an open goal, nothing saved
    readonly propose: (
      id: Instant
    ) => Effect.Effect<ReadonlyArray<Plan>, AssistantError | Refusal | SqlError.SqlError>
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

      // The metrics of the parts on: the meals' are off with nutrition
      const metricsOn = Effect.map(settings.get, (now) => metricsOf(now.features))

      // The goals and what the app knows of their days, from the oldest method's first one
      const known = Effect.gen(function* () {
        const goals = (yield* files.read(FILE)) ?? []
        const today = parisWall(yield* Clock.currentTimeMillis).day
        const span = factsSpan(goals, today)
        const metrics = yield* metricsOn
        const facts = yield* factsBetween(span, metrics).pipe(
          Effect.provideService(Database, database)
        )
        const periods = yield* statuses.list
        const away = awayDays(periods, span)
        const view = (goal: Goal) =>
          goalView(goal, {
            today,
            facts,
            resting: restingDays(periods, span, needsBody(goal)),
            away,
          })
        return { goals, metrics, view }
      })

      const findOpen = (goals: GoalList, id: Instant) =>
        Effect.mapError(
          Effect.fromResult(Result.flatMap(goalOf(goals, id), openOf)),
          (message) => new ChangeRefused({ message })
        )

      return {
        views: Effect.map(known, ({ goals, view }) => Arr.map(goals, view)),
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
          change(
            id,
            ofOpen((goal, at) => withTick(goal, tick, at))
          ),
        note: (id, noted) =>
          change(
            id,
            ofOpen((goal, at) => withValue(goal, noted, at))
          ),
        propose: (id) =>
          Effect.gen(function* () {
            const { goals, metrics, view } = yield* known
            const goal = yield* findOpen(goals, id)
            const { id: _id, state: _state, ...asked } = view(goal)
            const answer = yield* askClaude(planQuestion(asked, metrics)).pipe(
              Effect.provideService(Assistant, assistant)
            )
            return answer.plans
          }),
      }
    })
  )
}
