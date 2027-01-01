import { Array as Arr, Clock, Context, Effect, Layer, Option, Result } from 'effect'
import type { SqlError } from 'effect/sql'

import { askClaude, Assistant } from '../assistant/assistant.ts'
import type { AssistantError } from '../assistant/claude-code.ts'
import type { Instant } from '../caffeine/intake.ts'
import { parisWall } from '../days.ts'
import { ChangeRefused, jsonFiles } from '../json-files.ts'
import type { Unreadable } from '../json-files.ts'

import { goalOf, needsBody, openOf } from './goal.ts'
import type { GoalList, OpenGoal } from './goal.ts'
import { Goals } from './goals.ts'
import type { Seen } from './goals.ts'
import { numbersOf } from './numbers.ts'
import type { Numbers } from './numbers.ts'
import {
  answered,
  arranged,
  ideasOf,
  lineDone,
  MAX_SHOWN,
  OF_THE_BODY,
  screenOf,
  screenQuestion,
  ScreensJson,
  standing,
} from './screen.ts'
import type {
  Answer,
  Answering,
  Arrangement,
  Blocks,
  Idea,
  LineTick,
  Screens as OnFile,
} from './screen.ts'

// The goals' own screens (data/screens.json, the source of truth, never in SQLite), a file apart from the
// goals: a version of the app that does not know them leaves them whole. Each change a pure function of
// the file under its lock; what is asked of Claude is never saved.

const FILE = 'screens.json'

type Refusal = ChangeRefused | Unreadable

export interface ScreenView {
  readonly goal: Instant
  // Whether it takes the place of the app's own card
  readonly shown: boolean
  // Null: never arranged
  readonly blocks: Blocks | null
  readonly done: ReadonlyArray<Instant>
  // The latest first
  readonly answers: ReadonlyArray<Answer>
  readonly numbers: Numbers
}

// lost: the file does not read, and why
export type ScreensRead =
  | { readonly kind: 'read'; readonly screens: ReadonlyArray<ScreenView> }
  | { readonly kind: 'lost'; readonly reason: string }

const latestOf = (answers: ReadonlyArray<Answer>, blocks: Blocks): ReadonlyArray<Answer> =>
  Arr.flatMap(blocks, ({ id }) =>
    Arr.take(Arr.reverse(Arr.filter(answers, (one) => one.question === id)), MAX_SHOWN)
  )

// Of the open goals, but those of the body that never had one
const viewsOf = ({ goals }: Seen, onFile: OnFile | null): ReadonlyArray<ScreenView> =>
  Arr.flatMap(goals, ({ view: { followed }, read }) => {
    const { goal } = read
    const screen = Option.getOrNull(screenOf(onFile, goal.id))
    if (goal.state.kind !== 'open' || (screen === null && needsBody(goal))) {
      return []
    }
    const blocks = screen && standing(goal, screen.blocks)
    return [
      {
        goal: goal.id,
        shown: screen?.shown ?? false,
        blocks,
        done: screen?.done ?? [],
        answers: latestOf(screen?.answers ?? [], blocks ?? []),
        numbers: numbersOf(read, followed?.adherence ?? null),
      },
    ]
  })

const arrangeable = (goals: GoalList, id: Instant): Result.Result<OpenGoal, string> =>
  Result.flatMap(goalOf(goals, id), (goal) =>
    needsBody(goal) ? Result.fail(OF_THE_BODY) : openOf(goal)
  )

export class Screens extends Context.Service<
  Screens,
  {
    // Of goals already read, so that a screen and its card never say two things
    readonly views: (seen: Seen) => Effect.Effect<ScreensRead>
    // Null: done. Blocks: they came since the ones it began from, and nothing is written
    readonly arrange: (
      goal: Instant,
      to: Arrangement
    ) => Effect.Effect<Blocks | null, Refusal | SqlError.SqlError>
    readonly tick: (goal: Instant, tick: LineTick) => Effect.Effect<null, Refusal>
    readonly answer: (goal: Instant, given: Answering) => Effect.Effect<null, Refusal>
    // What the screen of an open goal could hold, nothing saved; empty: nothing it can
    readonly propose: (
      goal: Instant
    ) => Effect.Effect<ReadonlyArray<Idea>, AssistantError | Refusal | SqlError.SqlError>
  }
>()('health/Screens') {
  static readonly layer = Layer.effect(
    Screens,
    Effect.gen(function* () {
      const files = yield* jsonFiles(ScreensJson)
      const goals = yield* Goals
      const assistant = yield* Assistant

      const open = (id: Instant) =>
        Effect.flatMap(goals.reads, (reads) =>
          Effect.mapError(
            Effect.fromResult(
              arrangeable(
                Arr.map(reads, ({ goal }) => goal),
                id
              )
            ),
            (message) => new ChangeRefused({ message })
          )
        )

      return {
        views: (seen) =>
          files.read(FILE).pipe(
            Effect.map((onFile): ScreensRead => ({
              kind: 'read',
              screens: viewsOf(seen, onFile),
            })),
            Effect.catch(({ message }) =>
              Effect.succeed<ScreensRead>({ kind: 'lost', reason: message })
            )
          ),
        arrange: (id, to) =>
          Effect.flatMap(open(id), (goal) =>
            files.update(FILE, (current) => Result.succeed(arranged(current, goal, to)))
          ),
        tick: (goal, tick) => files.update(FILE, (current) => lineDone(current, goal, tick)),
        answer: (goal, given) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            files.update(FILE, (current) => answered(current, goal, given, parisWall(at).day))
          ),
        propose: (id) =>
          Effect.flatMap(open(id), (goal) =>
            askClaude(screenQuestion(goal)).pipe(
              Effect.provideService(Assistant, assistant),
              Effect.map((said) => ideasOf(goal, said))
            )
          ),
      }
    })
  )
}
