import { Array as Arr, Number as Num, Option, Schema, String as Str, pipe } from 'effect'

import { actionWords, doseOf } from '../goals/goal.ts'
import type { GoalView } from '../goals/plans.ts'
import type { Board } from '../memory/thing.ts'
import type { Morning, MorningSession } from '../morning/morning.ts'
import type { NutritionToday } from '../nutrition/nutrition.ts'

// The facts of the day a question to Claude carries, without I/O: what the morning check, the
// nutrition of the day, the sessions planned for the week, the weekly load, the goals and the memory
// already say, cut to the figures a short answer rests on, as compact JSON under MAX_BYTES. Only a
// question sends them.

export const MAX_BYTES = 3000

export interface FactParts {
  readonly now: { readonly day: string; readonly clock: string }
  readonly morning: Morning | null
  readonly nutrition: NutritionToday | null
  // planned_workouts' and weekly_load's rows, as the tools give them
  readonly planned: ReadonlyArray<unknown> | null
  readonly load: unknown
  readonly goals: ReadonlyArray<GoalView> | null
  readonly board: Board | null
}

// A text cut to what an answer needs
const cut = (text: string, length: number) =>
  text.length > length ? `${Str.slice(text, 0, length - 1)}…` : text

const round = (value: number | null) => (value === null ? null : Num.round(value, 1))

const sessionOf = (session: MorningSession) => ({
  name: cut(session.name, 60),
  kind: session.kind,
  minutes: round(session.minutes),
  km: round(session.km),
  done: session.done,
})

const morningOf = (morning: Morning) => ({
  decision: cut(morning.decision.text, 300),
  action: morning.decision.action,
  why: Arr.map(Arr.take(morning.decision.why, 3), (why) => cut(why, 160)),
  verdict:
    morning.verdict.kind === 'judged'
      ? { light: morning.verdict.light, reasons: Arr.take(morning.verdict.reasons, 3) }
      : morning.verdict.kind,
  sleep: {
    last_h: morning.sleep.last_h,
    debt_h: morning.sleep.debt_h,
    tonight: morning.sleep.tonight,
  },
  pains: Arr.map(Arr.take(morning.pains, 3), (pain) => ({
    where: pain.label,
    latest: pain.latest,
    trend: pain.trend,
  })),
  status: morning.status && {
    kind: morning.status.kind,
    from: morning.status.from,
    to: morning.status.to ?? null,
  },
  today: Arr.map(Arr.take(morning.today.sessions, 3), sessionOf),
  tomorrow: Arr.map(Arr.take(morning.tomorrow.sessions, 3), sessionOf),
})

const nutritionOf = (nutrition: NutritionToday) => ({
  target: { kcal: nutrition.target.kcal, protein_g: nutrition.target.protein_g },
  eaten: nutrition.eaten.logged
    ? { kcal: nutrition.eaten.kcal, protein_g: nutrition.eaten.protein_g }
    : 'rien de noté',
  weight_kg: nutrition.latest?.weight_kg ?? null,
  kg_per_week: nutrition.trend.kind === 'measured' ? nutrition.trend.kg_per_week : null,
  phase: nutrition.phase?.kind ?? null,
  trend: nutrition.status,
})

const Nullable = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema))

const PlannedRow = Schema.Struct({
  day: Schema.String,
  name: Nullable(Schema.String),
  sport: Nullable(Schema.String),
  estimated_duration_s: Nullable(Schema.Finite),
})
const LoadRow = Schema.Struct({
  acute_7d: Nullable(Schema.Finite),
  chronic_weekly_28d: Nullable(Schema.Finite),
  acwr: Nullable(Schema.Finite),
  weeks: Schema.Array(
    Schema.Struct({
      week: Schema.String,
      distance_km: Nullable(Schema.Finite),
      moving_h: Nullable(Schema.Finite),
      activities: Nullable(Schema.Finite),
    })
  ),
})
const decodePlanned = Schema.decodeUnknownOption(PlannedRow)
const decodeLoad = Schema.decodeUnknownOption(LoadRow)

const minutesOf = (seconds: number | null) => (seconds === null ? null : Math.round(seconds / 60))

const plannedOf = (rows: ReadonlyArray<unknown>) =>
  Arr.map(Arr.take(Arr.getSomes(Arr.map(rows, (row) => decodePlanned(row))), 10), (row) => ({
    day: row.day,
    name: cut(row.name ?? row.sport ?? '–', 60),
    minutes: minutesOf(row.estimated_duration_s ?? null),
  }))

const loadOf = (load: unknown) =>
  Option.getOrNull(
    Option.map(decodeLoad(load), (row) => ({
      acute_7d: row.acute_7d ?? null,
      chronic_weekly_28d: row.chronic_weekly_28d ?? null,
      acwr: row.acwr ?? null,
      weeks: Arr.take(row.weeks, 2),
    }))
  )

const goalsOf = (goals: ReadonlyArray<GoalView>) => {
  const open = Arr.filter(goals, ({ state }) => state.kind === 'open')
  return Arr.map(Arr.take(open, 4), ({ title, followed, next_step }) => ({
    title: cut(title, 60),
    actions: Arr.map(followed?.adherence.actions ?? [], ({ action, week }) => ({
      action: cut(actionWords(action.text, doseOf(action)), 60),
      last_7_days: week,
    })),
    next_step: next_step === null ? null : cut(next_step, 100),
  }))
}

const thingsOf = (board: Board) => {
  const line = (thing: Board['today'][number]) =>
    `${thing.due === null ? '' : `${thing.due.day}${thing.due.clock === null ? '' : ` ${thing.due.clock}`} `}${cut(thing.text, 100)}`
  return {
    late: Arr.map(Arr.take(board.late, 4), line),
    today: Arr.map(Arr.take(board.today, 4), line),
    later: Arr.map(Arr.take(board.later, 3), line),
  }
}

const encode = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown))
const bytes = new TextEncoder()

// The facts, the less telling dropped first until they fit: the memory, the week planned, then the
// goals
export const factsOf = (parts: FactParts): string => {
  const full = {
    now: parts.now,
    morning: parts.morning && morningOf(parts.morning),
    nutrition: parts.nutrition && nutritionOf(parts.nutrition),
    planned_7_days: parts.planned && plannedOf(parts.planned),
    load: loadOf(parts.load),
    goals: parts.goals && goalsOf(parts.goals),
    memory: parts.board && thingsOf(parts.board),
  }
  const tries = [
    full,
    { ...full, memory: null },
    { ...full, memory: null, planned_7_days: null },
    { ...full, memory: null, planned_7_days: null, goals: null },
  ]
  return pipe(
    Arr.map(tries, (facts) => Option.getOrElse(encode(facts), () => '{}')),
    Arr.findFirst((json) => bytes.encode(json).length <= MAX_BYTES),
    Option.getOrElse(() => Option.getOrElse(encode({ now: parts.now }), () => '{}'))
  )
}
