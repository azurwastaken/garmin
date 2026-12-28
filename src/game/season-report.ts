import { Array as Arr, Equal, Option, Order, Schema, String as Str, pipe } from 'effect'

import type { Question } from '../assistant/claude-code.ts'
import { addDays } from '../days.ts'
import { followedIn } from '../goals/adherence.ts'
import type { Rate, Read, Span } from '../goals/adherence.ts'
import { rateWithin } from '../goals/challenges.ts'
import { doseOf, formOn, formsOf } from '../goals/goal.ts'
import type { Action, Check, Dose, Form, Goal } from '../goals/goal.ts'
import { isSession } from '../goals/levers.ts'
import { lastDaysOf } from '../goals/plans.ts'
import { timesOf } from '../goals/practice.ts'
import type { Progression } from '../strength/history.ts'
import { words } from '../words.ts'

import { bossesOf } from './bosses.ts'
import type { BossReads, BossSeen } from './bosses.ts'
import { bestOf, goalRecords } from './records.ts'
import { SummaryJson, timeOf } from './season.ts'
import type { Season } from './season.ts'

// What a season that is over comes to, without I/O. Every part of it reads up to the season's last day and
// no further, so that it says the same whenever it is read

// A form of an action over its last fourteen days
interface FormHeld {
  readonly text: string
  readonly cue: string
  readonly per_week: number
  readonly dose: Dose | null
  readonly check: Check | null
  readonly rate: Rate
}

// unit: a rate counts sessions when all that was followed has a length in minutes, days when there was one
// action at a time, else times
export interface GoalHeld {
  readonly title: string
  readonly unit: 'days' | 'sessions' | 'times'
  readonly rate: Rate
  readonly changes: ReadonlyArray<{ readonly before: FormHeld; readonly after: FormHeld }>
}

// minutes: null for a goal counted in times
export type SeasonRecord =
  | {
      readonly kind: 'week'
      readonly title: string
      readonly times: number
      readonly minutes: number | null
    }
  | { readonly kind: 'longest'; readonly title: string; readonly minutes: number }
  | { readonly kind: 'lift'; readonly title: string; readonly kg: number }

// focus: the titles of the goals in front; held: those of them something was asked of
export interface SeasonReport {
  readonly season: Season
  readonly weeks: number
  readonly focus: ReadonlyArray<string>
  readonly held: ReadonlyArray<GoalHeld>
  readonly bosses: ReadonlyArray<BossSeen>
  readonly records: ReadonlyArray<SeasonRecord>
}

const isAsked =
  ({ from, to }: Span) =>
  ({ action, until }: Form) =>
    action.from <= to && (until === null || until >= from)

const unitOf = (goal: Goal, season: Span): GoalHeld['unit'] => {
  const followed = followedIn(goal, season)
  const forms = Arr.flatMap(followed, ({ method, span }) =>
    Arr.flatMap(method.actions, (action) => Arr.filter(formsOf(method, action), isAsked(span)))
  )
  if (Arr.every(forms, ({ action }) => isSession({ dose: doseOf(action) }))) {
    return 'sessions'
  }
  return Arr.every(followed, ({ method }) => method.actions.length === 1) ? 'days' : 'times'
}

const formHeld = (action: Action, rate: Rate): FormHeld => ({
  text: action.text,
  cue: action.cue,
  per_week: action.per_week,
  dose: doseOf(action),
  check: action.check,
  rate,
})

// What makes another form of an action to tell: neither a short version, nor a step, nor a check alone,
// nor its words typed again
const toldOf = ({ action }: Form) => {
  const dose = doseOf(action)
  return {
    text: words(action.text),
    cue: words(action.cue),
    per_week: action.per_week,
    target: dose?.target ?? null,
    unit: dose?.unit ?? null,
  }
}
const isToldAs = (one: Form, other: Form) => Equal.equals(toldOf(one), toldOf(other))

// The forms an action had by a day, the one it had then going on; those told the same way in a row as one
const runsBy = (
  forms: ReadonlyArray<Form>,
  last: string
): ReadonlyArray<Arr.NonEmptyReadonlyArray<Form>> =>
  Arr.match(
    Arr.map(
      Arr.takeWhile(forms, ({ action }) => action.from <= last),
      (form) => (form.until !== null && form.until >= last ? { ...form, until: null } : form)
    ),
    { onEmpty: () => [], onNonEmpty: Arr.groupWith(isToldAs) }
  )

// The last change of each action of the last method followed, made after the season's first day: the form
// of that method's last day beside the last one told another way, both over their last fourteen days.
// Before the change, what was asked on the first of those days: a short version or a check lowered on the
// way is said, not read as a gain
const changesIn = ({ goal, known }: Read, season: Span): GoalHeld['changes'] =>
  Arr.flatMap(Option.toArray(Arr.last(followedIn(goal, season))), ({ method, span: { to } }) => {
    const asOf = { ...known, today: addDays(to, 1) }
    const sidesOf = (run: Arr.NonEmptyReadonlyArray<Form>) =>
      Option.gen(function* () {
        const last = yield* Option.fromNullishOr(lastDaysOf(run, goal.ticks, asOf))
        const first = yield* formOn(run, last.from)
        const form = Arr.lastNonEmpty(run)
        return {
          form,
          before: formHeld(first.action, last.rate),
          after: formHeld(form.action, last.rate),
        }
      })
    const changeOf = (forms: ReadonlyArray<Form>) => {
      const told = Arr.getSomes(Arr.map(runsBy(forms, to), sidesOf))
      return pipe(
        Arr.last(told),
        Option.filter(({ form }) => form.until === null),
        Option.flatMap(({ form: now, after }) =>
          pipe(
            Arr.findLast(told, ({ form }) => !isToldAs(form, now)),
            Option.filter(({ form: { until } }) => until !== null && until >= season.from),
            Option.map(({ before }) => ({ before, after }))
          )
        ),
        Option.toArray
      )
    }
    return Arr.flatMap(method.actions, (action) => changeOf(formsOf(method, action)))
  })

const heldIn =
  (season: Season) =>
  (one: Read): GoalHeld => ({
    title: one.goal.title,
    unit: unitOf(one.goal, season),
    rate: rateWithin(one, season),
    changes: changesIn(one, season),
  })

// The bests of a goal reached in a season, over an earlier one: a week counts by its Monday
const goalBests =
  ({ from, to }: Span) =>
  (one: Read): ReadonlyArray<SeasonRecord> => {
    const times = Arr.filter(timesOf(one), ({ day }) => day <= to)
    const { title } = one.goal
    return Arr.flatMap(Option.toArray(goalRecords(one, times)), ({ best_week, longest }) => {
      const { week, minutes } = best_week
      const counted = Arr.filter(times, (time) =>
        minutes === null ? time.done : time.minutes !== null
      )
      const isBeaten = (first: string) =>
        first >= from && Arr.some(counted, ({ day }) => day < first)
      return [
        ...(isBeaten(week)
          ? [{ kind: 'week' as const, title, times: best_week.times, minutes }]
          : []),
        ...(longest !== null && isBeaten(longest.day)
          ? [{ kind: 'longest' as const, title, minutes: longest.minutes }]
          : []),
      ]
    })
  }

const liftBests = (
  lifts: ReadonlyArray<Progression>,
  { from, to }: Span
): ReadonlyArray<SeasonRecord> =>
  pipe(
    lifts,
    Arr.flatMap(({ name: title, points }) => {
      const loaded = Arr.filter(points, ({ day, top_kg }) => day <= to && top_kg !== null)
      return pipe(
        bestOf(loaded, ({ top_kg }) => top_kg),
        Option.filter(({ one }) => one.day >= from && Arr.some(loaded, ({ day }) => day < one.day)),
        Option.map(({ value: kg }) => ({ kind: 'lift' as const, title, kg })),
        Option.toArray
      )
    }),
    Arr.sortWith(({ kg }) => kg, Order.flip(Order.Number))
  )

export const reportOf = (
  season: Season,
  reads: BossReads & { readonly lifts: ReadonlyArray<Progression> }
): SeasonReport => {
  const goals = reads.goals ?? []
  const front = Arr.filter(goals, ({ goal }) => season.focus_goals.includes(goal.id))
  return {
    season,
    weeks: timeOf(season, reads.today).weeks,
    focus: Arr.map(front, ({ goal }) => goal.title),
    held: Arr.filter(Arr.map(front, heldIn(season)), ({ rate }) => rate.due > 0),
    bosses: bossesOf(season, reads),
    records: [...Arr.flatMap(goals, goalBests(season)), ...liftBests(reads.lifts, season)],
  }
}

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown))
const jsonOf = (value: unknown) => Option.getOrElse(encodeJson(value), () => Str.empty)

const INSTRUCTIONS = Arr.join(
  [
    'You help one person close a season of theirs: a block of weeks they had planned in their own app, with goals in front and a few dated tests (`tests`: races and milestones, defeated or missed). Write the draft of what they keep of it. They will read it, change it and save it themselves.',
    'Write as they would, in French, with « je », in three to six plain sentences, 900 characters at most, no title, no list. Say first what they did, from the figures given alone; then what changed on the way, when `changes` has something; then one thing worth keeping for the next season.',
    'In `held`, done is out of due: the times held out of the times asked over the season. In `changes`, before and after are two forms of the same action, each over its last fourteen days: what it asked, its `short` version, which saves a day, and its `check` too. More held of less asked is no progress. What came after a change was not caused by it: never say so. Say nothing the figures do not hold: no feeling, no reason, no score, no medical advice.',
  ],
  '\n\n'
)

// What goes: the season's name, dates and goals in front, how these were held, the tests, the records. Not
// the note, which is theirs, nor an id
export const draftQuestion = ({
  season,
  weeks,
  focus,
  held,
  bosses,
  records,
}: SeasonReport): Question<{ readonly summary: string }> => ({
  instructions: INSTRUCTIONS,
  text: `Here is the season, as the app has it:\n${jsonOf({
    name: season.name,
    from: season.from,
    to: season.to,
    weeks,
    goals_in_front: focus,
    held,
    tests: Arr.flatMap(bosses, (boss) => {
      if (boss.state === 'missing') {
        return []
      }
      const { ref: _, ...told } = boss
      return [told]
    }),
    records,
  })}`,
  files: [],
  answer: Schema.Struct({ summary: SummaryJson }),
})
