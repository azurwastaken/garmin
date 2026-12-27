import { Array as Arr, Option, Order, Schema, String as Str } from 'effect'

import type { Question } from '../assistant/claude-code.ts'
import { addDays } from '../days.ts'

import {
  adherenceOf,
  progressOf,
  ratesOf,
  shareOf,
  statesOf,
  sumOf,
  verdictOf,
} from './adherence.ts'
import type { Adherence, Known, Progress, Rate, Span, Verdict } from './adherence.ts'
import { checkOf, methodsOf, needsBody, planOf } from './goal.ts'
import type { Action, Goal, GoalList, Measure, Method, Metric, Plan } from './goal.ts'

// What a goal looks like as of a day (its adherence, its verdict, the methods tried), and the
// question that asks Claude for three plans. Nothing Claude proposes is saved: it is chosen, or
// asked again.

export interface PlansAnswer {
  readonly plans: ReadonlyArray<Plan>
}

// A form an action had before it was adapted, with its share over its own days: for the question,
// the page says nothing of it
interface Former {
  readonly text: string
  readonly cue: string
  readonly per_week: number
  readonly from: string
  readonly until: string
  readonly share: number | null
}

// A method tried before: its share over all its days, every form of its actions
export interface Tried {
  readonly name: string
  readonly actions: ReadonlyArray<string>
  readonly former: ReadonlyArray<Former>
  readonly from: string
  readonly until: string
  readonly share: number | null
}

// The method followed; verdict null: the goal is closed
interface Followed {
  readonly name: string
  readonly why: string | null
  readonly from: string
  readonly former: ReadonlyArray<Former>
  readonly adherence: Adherence
  readonly verdict: Verdict | null
}

export interface GoalView {
  readonly id: Goal['id']
  readonly title: string
  readonly why: string | null
  readonly obstacle: string | null
  // An injury excuses its days
  readonly needs_body: boolean
  readonly by: string | null
  readonly state: Goal['state']
  readonly measure: (Measure & { readonly progress: Progress | null }) | null
  readonly followed: Followed | null
  readonly tried: ReadonlyArray<Tried>
}

// A form's rates over its own days, to `until`: as of the next day when that one was whole
const ratesUntil = (
  action: Action,
  ticks: Goal['ticks'],
  known: Known,
  until: string,
  whole: boolean
): ReadonlyArray<Rate> => {
  const asOf = { ...known, today: whole ? addDays(until, 1) : until }
  return ratesOf(action.per_week, statesOf(action, ticks, asOf, { from: action.from, to: until }))
}

// A form had: its last day, yesterday when it was adapted, was a whole one
const formerOf =
  (ticks: Goal['ticks'], known: Known) =>
  (form: Method['former'][number]): Former => ({
    text: form.text,
    cue: form.cue,
    per_week: form.per_week,
    from: form.from,
    until: form.until,
    share: shareOf(sumOf(ratesUntil(form, ticks, known, form.until, true))),
  })

// Replaced, its last day was a whole one and its miss counts; closed with its goal in the middle of
// a day, that day is open unless kept
const triedOf = (method: Goal['past'][number], ticks: Goal['ticks'], known: Known): Tried => {
  const rates = [
    ...Arr.flatMap(method.actions, (action) =>
      ratesUntil(action, ticks, known, method.until, method.ended === 'replaced')
    ),
    ...Arr.flatMap(method.former, (form) => ratesUntil(form, ticks, known, form.until, true)),
  ]
  return {
    name: method.name,
    actions: Arr.map(method.actions, (action) => action.text),
    former: Arr.map(method.former, formerOf(ticks, known)),
    from: method.from,
    until: method.until,
    share: shareOf(sumOf(rates)),
  }
}

// A closed goal as of its last day, without a verdict
export const goalView = (goal: Goal, known: Known): GoalView => {
  const { method, state } = goal
  const asOf = state.kind === 'open' ? known : { ...known, today: state.on }
  const progress = goal.measure && progressOf(goal.measure, method?.from ?? null)
  const followed = (open: Method): Followed => {
    const adherence = adherenceOf(open, goal.ticks, asOf)
    return {
      name: open.name,
      why: open.why,
      from: open.from,
      former: Arr.map(open.former, formerOf(goal.ticks, known)),
      adherence,
      verdict: state.kind === 'open' ? verdictOf(adherence, progress?.moved ?? null) : null,
    }
  }
  return {
    id: goal.id,
    title: goal.title,
    why: goal.why,
    obstacle: goal.obstacle ?? null,
    needs_body: needsBody(goal),
    by: goal.by,
    state,
    measure: goal.measure && { ...goal.measure, progress },
    followed: method && followed(method),
    tried: Arr.map(goal.past, (past) => triedOf(past, goal.ticks, known)),
  }
}

// From the oldest method's first day, the ones tried included, to today
export const factsSpan = (goals: GoalList, today: string): Span => ({
  from: Arr.min(
    Arr.append(
      Arr.flatMap(goals, (goal) => Arr.map(methodsOf(goal), (method) => method.from)),
      today
    ),
    Order.String
  ),
  to: today,
})

const METRIC_MEANING: Record<Metric, string> = {
  steps: 'steps: the steps of the day, at least `at_least` (1 to 100000)',
  sleep_h:
    'sleep_h: the hours slept in the night that ends that day, at least `at_least` (1 to 16)',
  bedtime: 'bedtime: asleep before the clock `before` (HH:MM), the night that ends that day',
  active_min:
    'active_min: the moderate and vigorous minutes of the day, at least `at_least` (1 to 1440)',
  meals_logged:
    'meals_logged: the meals of the day noted in the food diary, at least `at_least` (1 to 4)',
  protein_g:
    'protein_g: the grams of protein noted in the food diary, at least `at_least` (1 to 500)',
}

const instructionsFor = (metrics: ReadonlyArray<Metric>) =>
  Arr.join(
    [
      'You help one person reach a goal of their life, not a sports one, from their own app. Propose exactly three methods to get there, really different from one another and from the methods already tried: what failed is listed with its days and its adherence (a share from 0 to 1 of the times due that were done), and must not come back as it was.',
      'The goal’s obstacle, when there is one, is what has stopped the person so far, in their words: each method gets around it in its own way, by an action small enough or a cue that comes before it.',
      'A method has a short name, why it can work for this person (one or two sentences, null when nothing is worth saying), and one to three actions. An action is concrete and small enough to do on a bad day; its cue is the moment it hangs on, an if-then plan (« après le café du matin », « quand je pose mes clés »); per_week is how many days a week it is due (1 to 7).',
      `When the app's data can tell whether an action was done, give its check, with one of these metrics only:\n- ${Arr.join(
        Arr.map(metrics, (metric) => METRIC_MEANING[metric]),
        '\n- '
      )}\nElse check is null and the person ticks the action by hand. Track the action and the result both: the measure's values show the result.`,
      'Write the names, the reasons, the actions and their cues in French, with « tu », short and plain. No medical advice and no diagnosis.',
    ],
    '\n\n'
  )

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const rateOf = (rate: Rate) => ({ done: rate.done, due: rate.due, share: shareOf(rate) })

// What goes: the goal, its reason, its obstacle and its date, the measure with its values, the method followed
// with its actions and their rates (never a single day), the ones tried with their adherence
const askedOf = (asked: Omit<GoalView, 'id' | 'state'>) => ({
  goal: { title: asked.title, why: asked.why, obstacle: asked.obstacle, by: asked.by },
  measure: asked.measure && {
    label: asked.measure.label,
    unit: asked.measure.unit,
    start: asked.measure.start,
    target: asked.measure.target,
    values: asked.measure.values,
  },
  followed: asked.followed && {
    name: asked.followed.name,
    why: asked.followed.why,
    from: asked.followed.from,
    days_followed: asked.followed.adherence.age,
    // The forms its actions had before they were adapted, each with its share
    former: asked.followed.former,
    actions: Arr.map(asked.followed.adherence.actions, ({ action, week, month }) => ({
      text: action.text,
      cue: action.cue,
      per_week: action.per_week,
      check: action.check,
      last_7_days: rateOf(week),
      last_28_days: rateOf(month),
    })),
    last_7_days: rateOf(asked.followed.adherence.week),
    last_28_days: rateOf(asked.followed.adherence.month),
    verdict: asked.followed.verdict?.kind ?? null,
  },
  tried: asked.tried,
})

export const planQuestion = (
  asked: Omit<GoalView, 'id' | 'state'>,
  metrics: ReadonlyArray<Metric>
): Question<PlansAnswer> => ({
  instructions: instructionsFor(metrics),
  // A plain object always encodes
  text: `Here is the goal, as the app has it:\n${Option.getOrElse(encodeJson(askedOf(asked)), () => Str.empty)}`,
  files: [],
  answer: Schema.Struct({
    plans: Schema.Array(planOf(checkOf(metrics))).check(Schema.isBetweenLength(3, 3)),
  }),
})
