import { Array as Arr, Option, Order, Result, Schema, String as Str } from 'effect'

import type { Question } from '../assistant/claude-code.ts'
import type { Instant } from '../caffeine/intake.ts'
import { addDays } from '../days.ts'
import { Text } from '../nutrition/plan.ts'

import {
  atHome,
  daysOf,
  goalProgress,
  isNight,
  judgedOf,
  rateOver,
  ratesOf,
  RESULT_AFTER,
  shareOf,
  statesOf,
  sumOf,
} from './adherence.ts'
import type { Adherence, Judged, Known, Progress, Rate, Span, Verdict } from './adherence.ts'
import {
  actionWords,
  doseOf,
  followedAction,
  formOn,
  formsOf,
  goalOf,
  methodsOf,
  needsBody,
  openOf,
  proposedActionOf,
  proposedPlanOf,
} from './goal.ts'
import type {
  Action,
  ActionInput,
  Dose,
  Form,
  Goal,
  GoalList,
  Measure,
  Method,
  Metric,
  Milestone,
  OpenGoal,
  Plan,
} from './goal.ts'
import { causesOf, frontOf } from './levers.ts'
import type { Cause, Front, Lever } from './levers.ts'
import { leverNow, nudgeOf } from './nudge.ts'
import type { Nudge } from './nudge.ts'
import { paceOf } from './pace.ts'
import type { Pace } from './pace.ts'

// What the goals look like as of a day (their adherence, their verdict, the one thing to do next, the
// methods tried), and what is asked of Claude: three plans, or three variants of one action. Nothing
// Claude proposes is saved: it is chosen, or asked again.

export interface PlansAnswer {
  readonly plans: ReadonlyArray<Plan>
}

// A form an action had, with its share over its own days; until null: the present one. last: its last
// fourteen whole days, those at home and well, so that two forms are compared over equal lengths; null:
// it had fewer, or too few of them say something
export interface FormSeen {
  readonly action: Action['id']
  readonly text: string
  readonly cue: string
  readonly per_week: number
  readonly dose: Dose | null
  readonly from: string
  readonly until: string | null
  readonly share: number | null
  readonly last: (Span & { readonly rate: Rate }) | null
}

// A method tried before: its share over all its days, every form of its actions
export interface Tried {
  readonly name: string
  readonly actions: ReadonlyArray<string>
  readonly former: ReadonlyArray<FormSeen>
  readonly from: string
  readonly until: string
  readonly share: number | null
}

// The method followed; verdict null: the goal is closed; forms: those of each action, the oldest first;
// lever: what to try, though the nudge may have something else to say first
interface Followed {
  readonly name: string
  readonly why: string | null
  readonly from: string
  readonly forms: ReadonlyArray<FormSeen>
  readonly adherence: Adherence
  readonly verdict: Verdict | null
  readonly nudge: Nudge | null
  readonly lever: Lever | null
}

export interface GoalView {
  readonly id: Goal['id']
  readonly title: string
  readonly why: string | null
  readonly obstacle: string | null
  // An injury excuses its days
  readonly needs_body: boolean
  // In front, two at most, or only kept going; null: never said
  readonly priority: 'focus' | 'maintain' | null
  // The days of a method after which its measure should have moved
  readonly result_after_days: number
  readonly by: string | null
  readonly state: Goal['state']
  readonly measure: (Measure & { readonly progress: Progress | null }) | null
  readonly milestones: ReadonlyArray<Milestone>
  readonly next_step: string | null
  // Where the present pace leads by its date; null: nothing to say yet
  readonly pace: Pace | null
  readonly followed: Followed | null
  readonly tried: ReadonlyArray<Tried>
}

// The rates of some forms of one action over their own days, to `until`: as of the next day when that
// one was whole
const ratesUntil = (
  forms: Arr.NonEmptyReadonlyArray<Form>,
  ticks: Goal['ticks'],
  known: Known,
  until: string,
  whole: boolean
): ReadonlyArray<Rate> => {
  const { action } = Arr.headNonEmpty(forms)
  const asOf = { ...known, today: whole ? addDays(until, 1) : until }
  return ratesOf(action.per_week, statesOf(forms, ticks, asOf, { from: action.from, to: until }))
}

const COMPARED_DAYS = 14

// The first day of a form counts here even gone by undone: every form is asked for the same days. Forms
// that go on with one another are read as one, each day by its own
export const lastDaysOf = (
  forms: Arr.NonEmptyReadonlyArray<Form>,
  ticks: Goal['ticks'],
  known: Known
): FormSeen['last'] => {
  const { action, until } = Arr.lastNonEmpty(forms)
  const to = until ?? addDays(known.today, -1)
  const from = addDays(to, 1 - COMPARED_DAYS)
  if (Arr.headNonEmpty(forms).action.from > from) {
    return null
  }
  const days = Arr.map(daysOf(forms, ticks, known, { from, to }), atHome(known))
  // A night's was over before its form was chosen
  const firstOn = (day: string) =>
    Option.exists(formOn(forms, day), (form) => isNight(form.action)) ? 'unknown' : 'missed'
  const rate = rateOver(
    action.per_week,
    Arr.map(days, ({ day, state }) => (state === 'before' ? firstOn(day) : state))
  )
  return rate.due === 0 ? null : { from, to, rate }
}

// The forms the actions of a method had, the present ones too. The last day of a form that gave way to
// another, the day before it, was a whole one
const formsSeen = (method: Method, ticks: Goal['ticks'], known: Known): ReadonlyArray<FormSeen> =>
  Arr.flatMap(method.actions, (now) =>
    Arr.map(formsOf(method, now), (form) => {
      const { action, until } = form
      const rates = ratesUntil([form], ticks, known, until ?? known.today, until !== null)
      return {
        action: action.id,
        text: action.text,
        cue: action.cue,
        per_week: action.per_week,
        dose: doseOf(action),
        from: action.from,
        until,
        share: shareOf(sumOf(rates)),
        last: lastDaysOf([form], ticks, known),
      }
    })
  )

const isFormer = ({ until }: FormSeen) => until !== null

// Its share is counted run by run, as the card counted it: the forms that go on with one another
// together. Replaced, its last day was a whole one and its miss counts; closed with its goal in the
// middle of a day, that day is open unless kept
const triedOf = (method: Goal['past'][number], ticks: Goal['ticks'], known: Known): Tried => {
  const rates = Arr.flatMap(method.actions, (action) =>
    Arr.flatMap(
      Arr.groupWith(formsOf(method, action), (form, next) => form.since === next.since),
      (run) => {
        const { until } = Arr.lastNonEmpty(run)
        return until === null
          ? ratesUntil(run, ticks, known, method.until, method.ended === 'replaced')
          : ratesUntil(run, ticks, known, until, true)
      }
    )
  )
  return {
    name: method.name,
    actions: Arr.map(method.actions, (action) => actionWords(action.text, doseOf(action))),
    former: Arr.filter(formsSeen(method, ticks, known), isFormer),
    from: method.from,
    until: method.until,
    share: shareOf(sumOf(rates)),
  }
}

const followedOf = (judged: Judged, front: Front | null): Followed => {
  const { goal, method, known, adherence, verdict } = judged
  const lever = leverNow(judged, front)
  return {
    name: method.name,
    why: method.why,
    from: method.from,
    forms: formsSeen(method, goal.ticks, known),
    adherence,
    verdict,
    nudge: nudgeOf(judged, lever),
    lever,
  }
}

// What the app knows of a goal's days: an injury excuses only those of a goal of the body
type KnownOf = (goal: Goal) => Known

// The goals that have a method, judged, and what the ones in front ask together
const judgedAll = (goals: GoalList, knownOf: KnownOf) => {
  const judged = Arr.flatMap(goals, (goal) => {
    const one = judgedOf(goal, knownOf(goal))
    return one === null ? [] : [one]
  })
  const front = frontOf(judged)
  return {
    front,
    of: ({ id }: Goal): Judged | null =>
      Option.getOrNull(Arr.findFirst(judged, ({ goal }) => goal.id === id)),
  }
}
type JudgedAll = ReturnType<typeof judgedAll>

const viewOf = (goal: Goal, knownOf: KnownOf, all: JudgedAll): GoalView => {
  const judged = all.of(goal)
  return {
    id: goal.id,
    title: goal.title,
    why: goal.why,
    obstacle: goal.obstacle ?? null,
    needs_body: needsBody(goal),
    priority: goal.priority ?? null,
    result_after_days: goal.result_after_days ?? RESULT_AFTER,
    by: goal.by,
    state: goal.state,
    measure: goal.measure && { ...goal.measure, progress: goalProgress(goal) },
    milestones: goal.milestones ?? [],
    next_step: goal.next_step ?? null,
    pace: judged && paceOf(judged),
    followed: judged && followedOf(judged, all.front),
    tried: Arr.map(goal.past, (past) => triedOf(past, goal.ticks, knownOf(goal))),
  }
}

// A goal as Claude is asked about it: neither its id nor its state
type Asked = Omit<GoalView, 'id' | 'state'>

const askedView = (goal: Goal, knownOf: KnownOf, all: JudgedAll): Asked => {
  const { id: _id, state: _state, ...asked } = viewOf(goal, knownOf, all)
  return asked
}

// Every goal as created, read together: what those in front ask is said of one of them
export const goalViews = (goals: GoalList, knownOf: KnownOf): ReadonlyArray<GoalView> => {
  const all = judgedAll(goals, knownOf)
  return Arr.map(goals, (goal) => viewOf(goal, knownOf, all))
}

// What was read of a proposal, sent back to be compared: nothing of it is written
export interface LeverAsked {
  readonly action: Instant
  readonly lever: string
  readonly idea: string
}

const openGoal = (goals: GoalList, id: Instant): Result.Result<OpenGoal, string> =>
  Result.flatMap(goalOf(goals, id), openOf)

// The proposal a goal's card has now, when it is still the one that was read
export const acceptedLever = (
  goals: GoalList,
  knownOf: KnownOf,
  id: Instant,
  asked: LeverAsked
): Result.Result<Lever, string> =>
  Result.flatMap(openGoal(goals, id), (goal) => {
    const nudge = viewOf(goal, knownOf, judgedAll(goals, knownOf)).followed?.nudge
    return nudge?.kind === 'lever' &&
      nudge.lever.kind === asked.lever &&
      nudge.lever.action === asked.action &&
      nudge.lever.idea === asked.idea
      ? Result.succeed(nudge.lever)
      : Result.fail('Cette proposition a changé. Relis-la avant de lancer le défi.')
  })

// An open goal, to ask Claude three plans for it
export const plansAsked = (
  goals: GoalList,
  knownOf: KnownOf,
  id: Instant
): Result.Result<Asked, string> =>
  Result.map(openGoal(goals, id), (goal) => askedView(goal, knownOf, judgedAll(goals, knownOf)))

// An action to vary, and what goes to Claude with it: its goal, why it was skipped, what the app itself
// would try on it
export interface VariantAsked {
  readonly asked: Asked
  readonly action: Action
  readonly causes: ReadonlyArray<Cause>
  readonly lever: Lever | null
}

export const variantAsked = (
  goals: GoalList,
  knownOf: KnownOf,
  id: Instant,
  action: Instant
): Result.Result<VariantAsked, string> =>
  Result.flatMap(openGoal(goals, id), (goal) =>
    Result.map(followedAction(goal, action), ({ action: varied }) => {
      const all = judgedAll(goals, knownOf)
      const judged = all.of(goal)
      const asked = askedView(goal, knownOf, all)
      const lever = asked.followed?.lever ?? null
      return {
        asked,
        action: varied,
        causes: judged === null ? [] : causesOf(judged, varied),
        // One that puts another goal aside is no variant of this action, and names that goal
        lever: lever?.action === action && lever.change?.of !== 'goal' ? lever : null,
      }
    })
  )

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

// What an action is, whoever is asked for one: its cue and its times a week, how the app can tell it was
// done, how much one time is
const ACTION_RULE =
  'An action is concrete and small enough to do on a bad day; its cue is the moment it hangs on, an if-then plan (« après le café du matin », « quand je pose mes clés »); per_week is how many days a week it is due (1 to 7).'
const checkRule = (metrics: ReadonlyArray<Metric>) =>
  `When the app's data can tell whether an action was done, give its check, with one of these metrics only:\n- ${Arr.join(
    Arr.map(metrics, (metric) => METRIC_MEANING[metric]),
    '\n- '
  )}\nElse check is null and the person ticks the action by hand.`
const DOSE_RULE =
  'An action ticked by hand may have a dose, when how much is done matters: its unit (min, pages), the target of one time, short (the version of a bad day, always under the target, that still counts as done) and step (what the target is moved by later, up or down). Start low. dose is null when it adds nothing, and always null for an action with a check.'
const VOLUME_RULE =
  'For the dose followed now, volume_7_days gives the amounts of the last 7 days against those asked; for the ones before, only the share of the times due that were done is given.'

const instructionsFor = (metrics: ReadonlyArray<Metric>) =>
  Arr.join(
    [
      'You help one person reach a goal of their life, not a sports one, from their own app. Propose exactly three methods to get there, really different from one another and from the methods already tried: what failed is listed with its days and its adherence (a share from 0 to 1 of the times due that were done), and must not come back as it was.',
      'The goal’s obstacle, when there is one, is what has stopped the person so far, in their words: each method gets around it in its own way, by an action small enough or a cue that comes before it.',
      `A method has a short name, why it can work for this person (one or two sentences, null when nothing is worth saying), and one to three actions. ${ACTION_RULE}`,
      `${checkRule(metrics)} Track the action and the result both: the measure's values show the result.`,
      `${DOSE_RULE} ${VOLUME_RULE}`,
      'Write the names, the reasons, the actions and their cues in French, with « tu », short and plain. No medical advice and no diagnosis.',
    ],
    '\n\n'
  )

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const rateOf = (rate: Rate) => ({ done: rate.done, due: rate.due, share: shareOf(rate) })

const actionSaid = (action: Action) => ({
  text: action.text,
  cue: action.cue,
  per_week: action.per_week,
  check: action.check,
  dose: doseOf(action),
})
const formerSaid = ({ action: _action, last: _last, ...form }: FormSeen) => form

// What goes: the goal, its reason, its obstacle and its date, the measure with its values, the method followed
// with its actions and their rates (never a single day), the ones tried with their adherence
const askedOf = (asked: Asked) => ({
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
    former: Arr.map(Arr.filter(asked.followed.forms, isFormer), formerSaid),
    actions: Arr.map(asked.followed.adherence.actions, ({ action, week, month, week_volume }) => ({
      ...actionSaid(action),
      last_7_days: rateOf(week),
      last_28_days: rateOf(month),
      volume_7_days: week_volume,
    })),
    last_7_days: rateOf(asked.followed.adherence.week),
    last_28_days: rateOf(asked.followed.adherence.month),
    verdict: asked.followed.verdict?.kind ?? null,
  },
  tried: Arr.map(asked.tried, (one) => ({ ...one, former: Arr.map(one.former, formerSaid) })),
})

// A plain object always encodes
const jsonOf = (value: unknown) => Option.getOrElse(encodeJson(value), () => Str.empty)

export const planQuestion = (
  asked: Asked,
  metrics: ReadonlyArray<Metric>
): Question<PlansAnswer> => ({
  instructions: instructionsFor(metrics),
  text: `Here is the goal, as the app has it:\n${jsonOf(askedOf(asked))}`,
  files: [],
  answer: Schema.Struct({
    plans: Schema.Array(proposedPlanOf(metrics)).check(Schema.isBetweenLength(3, 3)),
  }),
})

// A variant of an action as Claude proposes it, applied as an action adapted by hand is
export interface ActionVariant {
  readonly to: ActionInput
  readonly why: string
}

export interface VariantsAnswer {
  readonly variants: ReadonlyArray<ActionVariant>
}

const variantInstructions = (metrics: ReadonlyArray<Metric>) =>
  Arr.join(
    [
      'You help one person keep one action of a method they follow for a goal of their life, from their own app. Propose exactly three variants of `action`, really different from one another, from the action as it is, and from the forms it had before (`former`, each with the share from 0 to 1 of the times due that were done).',
      'A variant changes what keeps the action from being done: the moment it hangs on, how much is asked of one time, how many days a week, or the action itself made smaller. Keep what already works. `causes` counts why it was skipped over the last 28 days: forgot, no_time (no time that day), tired, too_long (one time of it was too long), unclear (they did not know where to start). `lever` is what the app itself would try, null when it has nothing: one variant may do the same, the others must not.',
      'why says in one short sentence, from the figures given, what makes this variant worth trying. What came after a change was not caused by it: never say so.',
      ACTION_RULE,
      checkRule(metrics),
      `${DOSE_RULE} ${VOLUME_RULE}`,
      'Write the actions, their cues and the reasons in French, with « tu », short and plain. No medical advice and no diagnosis.',
    ],
    '\n\n'
  )

// What goes: what is sent for three plans, then the action to vary, why it was skipped and how often,
// what the app would try, and the next step
export const adaptQuestion = (
  { asked, action, causes, lever }: VariantAsked,
  metrics: ReadonlyArray<Metric>
): Question<VariantsAnswer> => ({
  instructions: variantInstructions(metrics),
  text: `Here is the goal, as the app has it, then the action to vary:\n${jsonOf({
    ...askedOf(asked),
    next_step: asked.next_step,
    action: actionSaid(action),
    causes,
    lever: lever && { fact: lever.fact, idea: lever.idea },
  })}`,
  files: [],
  answer: Schema.Struct({
    variants: Schema.Array(Schema.Struct({ to: proposedActionOf(metrics), why: Text(300) })).check(
      Schema.isBetweenLength(3, 3)
    ),
  }),
})
