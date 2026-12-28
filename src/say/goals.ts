import { Array as Arr, Option, Result, Schema, String as Str } from 'effect'

import { InstantSchema } from '../caffeine/intake.ts'
import { isDay } from '../days.ts'
import { longDay, withYear } from '../format.ts'
import { isDone } from '../goals/adherence.ts'
import type { ActionDay } from '../goals/adherence.ts'
import {
  AdaptedActionJson,
  AmountJson,
  amountTyped,
  amountWords,
  SKIP_WORDS,
  SkipReasonJson,
} from '../goals/goal.ts'
import type { SkipReason } from '../goals/goal.ts'
import type { GoalView } from '../goals/plans.ts'
import { StatusDay } from '../morning/status.ts'
import { fieldNumber } from '../numbers.ts'

// The life goals in « Dis-moi », without I/O: what can be said of them is a numbered list, and a number
// of it all that Claude answers; the code finds the goal, and makes a draft of it or says why not. A
// draft corrected on the page goes through the same rules.

// A day an action may be noted on, and what a time of it asked then (null: nothing to count)
const DosedDayJson = Schema.Struct({ day: StatusDay, dose: AdaptedActionJson.fields.dose })

const ActionJson = Schema.Struct({
  kind: Schema.Literal('goal_log'),
  goal: InstantSchema,
  action: InstantSchema,
  title: Schema.String,
  text: Schema.String,
  cue: Schema.String,
  // The oldest first, today last
  days: Schema.Array(DosedDayJson),
  // Those that hold something, which another write replaces; amount null: ticked, with nothing to count
  noted: Schema.Array(Schema.Struct({ day: StatusDay, amount: Schema.NullOr(AmountJson) })),
})

// A day done says how much when its dose counts it; one skipped, always why
export const DoneJson = Schema.Struct({
  done: Schema.Literal(true),
  amount: Schema.optionalKey(AmountJson),
})
export const GoalLogJson = Schema.Struct({
  ...ActionJson.fields,
  ...DosedDayJson.fields,
  said: Schema.Union([
    DoneJson,
    Schema.Struct({ done: Schema.Literal(false), why: SkipReasonJson }),
  ]),
})
export type GoalLogDraft = typeof GoalLogJson.Type

const MeasureJson = Schema.Struct({
  kind: Schema.Literal('goal_value'),
  goal: InstantSchema,
  title: Schema.String,
  label: Schema.String,
  unit: Schema.String,
  target: Schema.Finite,
  noted: Schema.Array(Schema.Struct({ day: StatusDay, value: Schema.Finite })),
})
export const GoalValueJson = Schema.Struct({
  ...MeasureJson.fields,
  day: StatusDay,
  value: Schema.Finite,
})
export type GoalValueDraft = typeof GoalValueJson.Type

// What a number of the list stands for: a draft without what was said
type TrackedAction = typeof ActionJson.Type
type TrackedMeasure = typeof MeasureJson.Type
export type Tracked = TrackedAction | TrackedMeasure

// A day of an action as it is said, by Claude or by the page that corrects it; amount null: none was
// said, why null: no cause was
interface SaidDay {
  readonly day: string
  readonly done: boolean
  readonly amount: number | null
  readonly why: SkipReason | null
}
interface SaidValue {
  readonly day: string
  readonly value: number
}
type Numbered<A> = ReadonlyArray<A & { readonly n: number }>
export interface SaidGoals {
  readonly goals: Numbered<SaidDay>
  readonly values: Numbered<SaidValue>
}

// An amount too small to save its day is noted all the same
const notedIn = ({ day, state, amount }: ActionDay) =>
  isDone(state) || amount !== null ? [{ day, amount }] : []

// What can be said of the open goals, in their order: each action ticked by hand, then the measure
export const trackedOf = (views: ReadonlyArray<GoalView>): ReadonlyArray<Tracked> =>
  Arr.flatMap(views, ({ id: goal, title, state, followed, measure }): ReadonlyArray<Tracked> => {
    if (state.kind !== 'open') {
      return []
    }
    const actions = Arr.filter(
      followed?.adherence.actions ?? [],
      ({ action }) => action.check === null
    )
    return [
      ...Arr.map(actions, ({ action: { id: action, text, cue }, since, days }) => {
        const own = Arr.filter(days, ({ day }) => day >= since)
        return {
          kind: 'goal_log' as const,
          goal,
          action,
          title,
          text,
          cue,
          days: Arr.map(own, ({ day, dose }) => ({ day, dose })),
          noted: Arr.flatMap(own, notedIn),
        }
      }),
      ...(measure === null
        ? []
        : [
            {
              kind: 'goal_value' as const,
              goal,
              title,
              label: measure.label,
              unit: measure.unit,
              target: measure.target,
              noted: measure.values,
            },
          ]),
    ]
  })

const lineOf = (tracked: Tracked) => {
  if (tracked.kind === 'goal_value') {
    const { title, label, unit } = tracked
    return `« ${title} », mesure « ${label} »${unit === '' ? '' : `, en ${unit}`}`
  }
  const { title, text, cue, days } = tracked
  const dose = Option.getOrNull(Arr.last(days))?.dose ?? null
  const asked = dose === null ? 'sans quantité' : amountWords(dose.target, dose.unit)
  return `« ${title} », action « ${text} », ${cue}, ${asked}`
}

// The list as Claude reads it
export const numberedLines = (tracked: ReadonlyArray<Tracked>): ReadonlyArray<string> =>
  Arr.map(tracked, (one, index) => `${index + 1}. ${lineOf(one)}`)

const isPast = (day: string, today: string) => isDay(day) && day <= today

const dayOf = (
  { text, days }: TrackedAction,
  day: string,
  today: string
): Result.Result<TrackedAction['days'][number], string> => {
  if (!isPast(day, today)) {
    return Result.fail(`${text} : une action se note le jour même ou après.`)
  }
  return Option.match(
    Arr.findFirst(days, (one) => one.day === day),
    {
      onNone: () => {
        const first = Option.getOrNull(Arr.head(days))?.day ?? today
        return Result.fail(
          `${text} : ses jours se notent depuis le ${withYear(longDay, first, today)}.`
        )
      },
      onSome: Result.succeed,
    }
  )
}

const saidOn = (
  text: string,
  dose: TrackedAction['days'][number]['dose'],
  { done, amount, why }: SaidDay
): Result.Result<GoalLogDraft['said'], string> => {
  if (!done) {
    const causes = Arr.map(SkipReasonJson.literals, (one) => Str.toLowerCase(SKIP_WORDS[one]))
    return why === null
      ? Result.fail(`${text} : dis aussi pourquoi tu l’as sautée (${Arr.join(causes, ', ')}).`)
      : Result.succeed({ done, why })
  }
  if (dose === null) {
    return amount === null
      ? Result.succeed({ done })
      : Result.fail(`${text} : cette action se coche sans quantité.`)
  }
  // Done and no more is a whole time, as a tick alone is
  return Result.map(amountTyped(fieldNumber(amount ?? dose.target), text), (noted) => ({
    done,
    amount: noted,
  }))
}

// The draft of a day of an action, or why there is none
export const logDraft = (
  action: TrackedAction,
  said: SaidDay,
  today: string
): Result.Result<GoalLogDraft, string> =>
  Result.gen(function* () {
    const day = yield* dayOf(action, said.day, today)
    return { ...action, ...day, said: yield* saidOn(action.text, day.dose, said) }
  })

// The draft of a measure's value, or why there is none
export const valueDraft = (
  measure: TrackedMeasure,
  { day, value }: SaidValue,
  today: string
): Result.Result<GoalValueDraft, string> =>
  isPast(day, today)
    ? Result.succeed({ ...measure, day, value })
    : Result.fail(`${measure.label} : un résultat se note le jour même ou après.`)

// A day holds one entry: a second one of it would write over the first
const isSecond = (entries: Numbered<{ readonly day: string }>, index: number) => {
  const entry = entries[index]
  return Arr.some(Arr.take(entries, index), ({ n, day }) => n === entry?.n && day === entry.day)
}

// Claude's entries, each a draft or why not
export const goalDrafts = (
  { goals, values }: SaidGoals,
  tracked: ReadonlyArray<Tracked>,
  today: string
): ReadonlyArray<Result.Result<GoalLogDraft | GoalValueDraft, string>> => {
  const numbered = (n: number) => Option.getOrNull(Arr.get(tracked, n - 1))
  return [
    ...Arr.map(goals, (said, index) => {
      const action = numbered(said.n)
      if (action?.kind !== 'goal_log') {
        return Result.fail('Une action qui n’est pas dans tes objectifs.')
      }
      return isSecond(goals, index)
        ? Result.fail(`${action.text} : un jour n’a qu’une saisie.`)
        : logDraft(action, said, today)
    }),
    ...Arr.map(values, (said, index) => {
      const measure = numbered(said.n)
      if (measure?.kind !== 'goal_value') {
        return Result.fail('Un résultat qui n’est pas dans tes objectifs.')
      }
      return isSecond(values, index)
        ? Result.fail(`${measure.label} : un jour n’a qu’une saisie.`)
        : valueDraft(measure, said, today)
    }),
  ]
}
