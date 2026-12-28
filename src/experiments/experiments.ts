import { Array as Arr, Clock, Context, Effect, Layer, Option } from 'effect'

import { INSIGHT_MIN_DAYS } from '../api/periods.ts'
import { askClaude, Assistant } from '../assistant/assistant.ts'
import { Caffeine } from '../caffeine/caffeine.ts'
import type { Instant } from '../caffeine/intake.ts'
import { addDays, earlierDay, laterDay, parisToday } from '../days.ts'
import { Database } from '../db.ts'
import { restingDays } from '../goals/facts.ts'
import { Goals } from '../goals/goals.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'
import { Statuses } from '../morning/statuses.ts'
import { dailyWeighIns } from '../nutrition/trend.ts'
import type { BodyRow } from '../nutrition/trend.ts'
import { Settings } from '../settings.ts'
import { Stats } from '../stats.ts'

import {
  createdExperiment,
  decidedExperiment,
  endOf,
  ExperimentsJson,
  lastDayOf,
} from './experiment.ts'
import type {
  Decision,
  Experiment,
  ExperimentInput,
  ExperimentList,
  Measure,
} from './experiment.ts'
import { choicesOf, ideasIn, ideasQuestion, leavingOf, REFERENCE } from './ideas.ts'
import { moveOf, offeredIn } from './linked.ts'
import type { Move } from './linked.ts'
import type { NightRow, Reads } from './reading.ts'
import { stateOf } from './state.ts'
import type { State } from './state.ts'

// The trials' store (data/experiments.json, the source of truth, never in SQLite), each change a pure
// function under the file's lock; what the /essais page and the MCP read of them, worked out again from
// the days; and three ideas asked of Claude, never saved.

const FILE = 'experiments.json'
type Refusal = ChangeRefused | Unreadable

export class Experiments extends Context.Service<
  Experiments,
  {
    readonly list: Effect.Effect<ExperimentList, Unreadable>
    readonly create: (input: ExperimentInput) => Effect.Effect<Experiment, Refusal>
    readonly decide: (
      id: Instant,
      decision: Omit<Decision, 'on'>
    ) => Effect.Effect<Experiment, Refusal>
  }
>()('health/Experiments') {
  static readonly layer = Layer.effect(
    Experiments,
    Effect.gen(function* () {
      const files = yield* jsonFiles(ExperimentsJson)
      return {
        list: Effect.map(files.read(FILE), (experiments) => experiments ?? []),
        create: (input) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            files.update(FILE, (current) => createdExperiment(current, input, at))
          ),
        decide: (id, decision) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            files.update(FILE, (current) => decidedExperiment(current, id, decision, at))
          ),
      }
    })
  )
}

// What the trials are read from, from the first day one is compared to
const readsFor = Effect.fnUntraced(function* (experiments: ExperimentList) {
  const { sql } = yield* Database
  const today = yield* parisToday
  const from = Arr.reduce(experiments, addDays(today, -REFERENCE), (first, one) =>
    earlierDay(first, addDays(one.from, -one.baseline_days))
  )
  const daily = yield* sql<NightRow>`
    SELECT day, sleep_score, sleep_s, hrv, resting_hr, steps FROM daily
    WHERE day BETWEEN ${from} AND ${today}`
  const weighed = yield* sql<BodyRow>`
    SELECT time, day, weight_kg, body_fat_pct, muscle_mass_kg FROM body
    WHERE weight_kg IS NOT NULL AND day BETWEEN ${from} AND ${today}`
  const reads: Reads = {
    today,
    daily,
    weighIns: dailyWeighIns(weighed),
    goals: yield* Goals.use((goals) => goals.reads),
    ill: restingDays(yield* Statuses.use((statuses) => statuses.list), { from, to: today }, false),
  }
  const { features } = yield* Settings.use((settings) => settings.get)
  // The goals a trial can be judged by: none while their part is off
  const offered = features.includes('goals') ? offeredIn(reads.goals) : []
  return { reads, offered, caffeine: features.includes('caffeine') }
})

export type ExperimentView = Omit<Experiment, 'decision'> & {
  // Its last day
  readonly to: string
  readonly state: State
  // The goal it is judged by, open or not; null: none, or gone from its file
  readonly goal_title: string | null
  // Kept today: what adapting its goal would change
  readonly move: Move | null
}

export interface ExperimentsView {
  readonly today: string
  // The day after them all
  readonly next_day: string
  readonly experiments: ReadonlyArray<ExperimentView>
  readonly goals: ReadonlyArray<{ readonly id: Instant; readonly title: string }>
  // What asking Claude would send, in words
  readonly leaves: ReadonlyArray<string>
  readonly assistant: boolean
}

const titleIn = (goals: Reads['goals'], measure: Measure) =>
  Option.getOrNull(
    Option.map(
      Arr.findFirst(goals, ({ goal }) => 'goal' in measure && goal.id === measure.goal),
      ({ goal }) => goal.title
    )
  )

// What the page and the MCP say of the trials, from what was read
export const viewOf = (
  list: ExperimentList,
  read: Effect.Success<ReturnType<typeof readsFor>> & { readonly assistant: boolean }
): ExperimentsView => {
  const { reads, offered, caffeine, assistant } = read
  const { today } = reads
  return {
    today,
    next_day: Arr.reduce(list, today, (day, one) => laterDay(day, addDays(endOf(one), 1))),
    experiments: Arr.map(list, ({ decision, ...one }) => ({
      ...one,
      to: lastDayOf(one),
      state: stateOf({ ...one, decision }, reads),
      goal_title: titleIn(reads.goals, one.measure),
      move: decision?.to === 'kept' && decision.on === today ? moveOf(one, offered) : null,
    })),
    goals: Arr.map(offered, ({ goal: { id, title } }) => ({ id, title })),
    leaves: leavingOf({ goals: offered, caffeine, tried: list }),
    assistant,
  }
}

export const experimentsView = Effect.gen(function* () {
  const list = yield* Experiments.use((service) => service.list)
  const assistant = Option.isSome(yield* Assistant)
  return viewOf(list, { ...(yield* readsFor(list)), assistant })
})

const refused = (message: string) => new ChangeRefused({ message })

export const saveExperiment = Effect.fnUntraced(function* (input: ExperimentInput) {
  const { measure } = input
  const { offered } = yield* readsFor([])
  if ('goal' in measure && !Arr.some(offered, ({ goal }) => goal.id === measure.goal)) {
    return yield* refused('Choisis un objectif ouvert, avec une méthode en cours.')
  }
  return yield* Experiments.use((service) => service.create(input))
})

export const proposeExperiments = Effect.gen(function* () {
  const tried = yield* Experiments.use((service) => service.list)
  const { reads, offered: goals, caffeine } = yield* readsFor([])
  const choices = choicesOf(reads, goals)
  if (choices.length === 0) {
    return yield* refused('Il manque des mesures pour comparer les deux périodes.')
  }
  const asked = {
    choices,
    goals,
    tried,
    sleep: yield* Stats.use((stats) => stats.sleepInsights(INSIGHT_MIN_DAYS)),
    caffeine: caffeine ? (yield* Caffeine.use((service) => service.sleep)).comparison : null,
  }
  return ideasIn(choices)(yield* askClaude(ideasQuestion(asked)))
})
