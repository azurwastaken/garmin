import { Array as Arr, Effect, Layer, Option, Result, String as Str } from 'effect'
import type { RpcClientError } from 'effect/rpc'
import { Router } from 'effect/ui'
import { TestHost } from 'effect/ui/testing'

import { Refused } from '../../api/rpcs.ts'
import { parisInstant } from '../../days.ts'
import { createdExperiment, decidedExperiment } from '../../experiments/experiment.ts'
import type { ExperimentList } from '../../experiments/experiment.ts'
import { viewOf } from '../../experiments/experiments.ts'
import type { ExperimentsView, ExperimentView } from '../../experiments/experiments.ts'
import type { Idea } from '../../experiments/ideas.ts'
import { offeredIn } from '../../experiments/linked.ts'
import type { Outcome, State } from '../../experiments/state.ts'
import { readsOn, rowsOf, trialOf } from '../../experiments/testing.ts'
import { changedGoal, openOf, withAction } from '../../goals/goal.ts'
import type { GoalList } from '../../goals/goal.ts'
import { knownOn, PIANO, pianoGoal, ticksFrom } from '../../goals/testing.ts'
import type { Changed } from '../../json-files.ts'
import { AppRoute } from '../routes.ts'
import { apiOf } from '../testing.ts'

// The made-up trial of experiments/testing.ts as the page gets it, wherever it is

export const trialView = (state: State, extra: Partial<ExperimentView> = {}): ExperimentView => {
  const { decision: _, ...trial } = trialOf()
  return { ...trial, to: '2026-11-29', state, goal_title: null, move: null, ...extra }
}

const NONE = { before: 0, during: 0 }

// Six nights of the ten it takes
export const TOO_FEW: Outcome = {
  kind: 'too_few',
  measured: { before: 28, during: 6 },
  ill: NONE,
}

export const underWay = (day: number, during: number, missing: number | null): State => ({
  kind: 'running',
  day,
  measured: { before: 28, during },
  missing,
})

export const decidedOn = (to: 'dropped' | 'kept', on: string): State => ({
  kind: 'decided',
  to,
  on,
  note: null,
  result: TOO_FEW,
})

// Three made-up ideas, the last for the piano
export const IDEAS: ReadonlyArray<Idea> = [
  {
    title: 'Lire le soir',
    intervention: 'Je lis dix minutes avant de dormir.',
    hypothesis: 'Mon score de sommeil sera-t-il plus élevé ?',
    measure: { metric: 'sleep_score' },
    days: 14,
  },
  {
    title: 'Cuisiner plus tôt',
    intervention: 'Je commence à cuisiner une heure plus tôt.',
    hypothesis: 'Est-ce que je dormirai plus longtemps ?',
    measure: { metric: 'sleep_h' },
    days: 28,
  },
  {
    title: 'Le piano après le déjeuner',
    intervention: 'Je joue après le déjeuner.',
    hypothesis: 'Est-ce que je jouerai plus souvent ?',
    measure: { metric: 'goal_adherence', goal: PIANO },
    days: 14,
  },
]

// The piano, played three of its five times a week, four since the trial's first day
export const pianoOn = (today: string) =>
  pianoGoal({
    ticks: Arr.filter(
      ticksFrom('2026-10-19', Str.repeat(4)('kkk....') + Str.repeat(2)('kkkk...')),
      ({ day }) => day <= today
    ),
  })

type Asked = 'AdaptAction' | 'DecideExperiment' | 'ProposeExperiments' | 'SaveExperiment'
type Wait = Effect.Effect<void, Refused | RpcClientError.RpcClientError>

// The app over a store of trials, at noon of a day in Paris: its calls answered by the core's own
// functions, as the server does. The nights score 72 until the made-up trial, then `score`
export const trialsAppOf = (given: {
  readonly today: string
  readonly trials?: ExperimentList
  readonly goals?: GoalList
  readonly score?: number
  // The days ill
  readonly ill?: ReadonlyArray<string>
  readonly view?: Partial<ExperimentsView>
  // What the first of these calls waits for, or is refused by, then the second
  readonly waits?: Partial<Record<Asked, ReadonlyArray<Wait>>>
  // What another page waits for
  readonly goalsWait?: Effect.Effect<void>
}) => {
  const { today, score = 78, view, waits } = given
  let trials = given.trials ?? []
  let goals = given.goals ?? []
  const called: Array<readonly [Asked, unknown]> = []
  const at = Option.getOrThrow(parisInstant(today, '12:00'))
  const daily = [
    ...rowsOf('2026-09-01', '2026-11-16', 'sleep_score', [72]),
    ...rowsOf('2026-11-17', today, 'sleep_score', [score]),
  ]
  const record = <A>(call: Asked, payload: unknown, answer: () => Effect.Effect<A, Refused>) => {
    const turn = Arr.filter(called, ([one]) => one === call).length
    called.push([call, payload])
    return Effect.andThen(waits?.[call]?.[turn] ?? Effect.void, Effect.suspend(answer))
  }
  const saved = <S, A>(changed: Result.Result<Changed<S, A>, string>, keep: (next: S) => void) =>
    Result.match(changed, {
      onFailure: (message) => Effect.fail(new Refused({ status: 400, message })),
      onSuccess: ({ next, answer }) => {
        keep(next)
        return Effect.succeed(answer)
      },
    })
  const keepTrials = (next: ExperimentList) => {
    trials = next
  }
  const keepGoals = (next: GoalList) => {
    goals = next
  }
  const calls: Parameters<typeof apiOf>[0] = {
    Settings: () =>
      Effect.succeed({ theme: 'classic', features: ['experiments', 'goals', 'sleep'] }),
    // Another page, to come back from
    Goals: () =>
      Effect.andThen(
        given.goalsWait ?? Effect.void,
        Effect.fail(new Refused({ status: 500, message: 'Not in this test.' }))
      ),
    Experiments: () =>
      Effect.sync(() => {
        const reads = readsOn(today, {
          daily,
          goals: Arr.map(goals, (goal) => ({ goal, known: knownOn(today) })),
          ill: new Set(given.ill),
        })
        return {
          ...viewOf(trials, {
            reads,
            offered: offeredIn(reads.goals),
            caffeine: false,
            assistant: true,
          }),
          ...view,
        }
      }),
    SaveExperiment: (input) =>
      record('SaveExperiment', input, () =>
        saved(createdExperiment(trials, input, at), keepTrials)
      ),
    DecideExperiment: ({ id, ...decision }) =>
      record('DecideExperiment', { id, ...decision }, () =>
        saved(decidedExperiment(trials, id, decision, at), keepTrials)
      ),
    ProposeExperiments: () => record('ProposeExperiments', {}, () => Effect.succeed(IDEAS)),
    AdaptAction: ({ id, action, to }) =>
      record('AdaptAction', { id, action, to }, () =>
        saved(
          changedGoal(goals, id, (goal) =>
            Result.flatMap(openOf(goal), (open) => withAction(open, action, to, at))
          ),
          keepGoals
        )
      ),
  }
  return {
    called,
    // What another device writes, seen here at the next reading
    phone: keepTrials,
    phoneGoals: keepGoals,
    // The same history given twice: the tab reloaded on another page (on this one, the server draws it)
    layer: (url: string, history = Router.memoryHistory(url)) =>
      Layer.mergeAll(Router.memory({ routes: AppRoute, history }), apiOf(calls)).pipe(
        Layer.provideMerge(TestHost.layer())
      ),
  }
}
