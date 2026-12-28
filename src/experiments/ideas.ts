import { Array as Arr, Option, Schema, String as Str } from 'effect'

import type { Question } from '../assistant/claude-code.ts'
import type { CaffeineVsSleep } from '../caffeine/sleep.ts'
import { addDays } from '../days.ts'
import type { Read } from '../goals/adherence.ts'
import { causesOf } from '../goals/levers.ts'
import { Text } from '../nutrition/plan.ts'
import type { Bucket, SleepInsights } from '../sleep-insights.ts'

import { BODY_METRICS, GOAL_METRICS, LEAST } from './experiment.ts'
import type { ExperimentInput, ExperimentList, Measure } from './experiment.ts'
import { readingOf } from './reading.ts'
import type { Reads } from './reading.ts'

// Three trials asked of Claude, without I/O. Nothing it proposes is saved: it fills the form, to be read
// again and changed.

export type Idea = Pick<
  ExperimentInput,
  'days' | 'hypothesis' | 'intervention' | 'measure' | 'title'
>

// A measure Claude may choose, with the title of its goal
export interface Choice {
  readonly measure: Measure
  readonly goal: string | null
}

// What a trial is compared to, unless one chooses otherwise: the days before it
export const REFERENCE = 28

// Those that already have what a trial begun today is compared to. offered: the goals it can be judged by
export const choicesOf = (reads: Reads, offered: ReadonlyArray<Read>): ReadonlyArray<Choice> => {
  const span = { from: addDays(reads.today, -REFERENCE), to: addDays(reads.today, -1) }
  const all: ReadonlyArray<Choice> = [
    ...Arr.map(BODY_METRICS, (metric) => ({ measure: { metric }, goal: null })),
    ...Arr.flatMap(offered, ({ goal: { id, title } }) =>
      Arr.map(GOAL_METRICS, (metric) => ({ measure: { metric, goal: id }, goal: title }))
    ),
  ]
  return Arr.filter(all, ({ measure }) => {
    const { before } = readingOf(measure, { before: span, during: span }, reads).sides
    return before.measured >= LEAST[measure.metric].before
  })
}

const INSTRUCTIONS = Arr.join(
  [
    'You help one person choose an experiment on themselves, from what their own app has: one change, kept for 14 or 28 days, then compared by the app with the 28 days before on one measure. Propose exactly three, really different from one another and from those already tried.',
    'Each one changes a single habit, small enough to be kept every day of the trial, and hangs on something the figures show: a bucket of nights that scores better, the caffeine left at bedtime, a reason a session was skipped. What the figures show is associated, never a cause: never say that one thing causes another.',
    '`measure` is the number of one of the `measures` listed, the one the change should move first. `days` is 14, or 28 when the measure moves slowly: always 28 for weight_slope.',
    'Write in French, in the first person, short and plain: `title` names the change (« Le dernier café avant 14 h »), `intervention` says what changes (« Je prends mon dernier café avant 14 h. »), `hypothesis` asks what it will tell (« Mon score de sommeil sera-t-il plus élevé ? »). For a goal, when the change is the moment of an action, name the moment as « après le déjeuner », « après le dîner » or « après le petit-déjeuner ». No medical advice, no diagnosis, nothing that asks to eat or to sleep less, no medicine nor supplement.',
  ],
  '\n\n'
)

const scoreOf = ({ label, nights, recovery }: Bucket) => ({ label, nights, score: recovery.score })

// The nights with much caffeine left at bedtime and the others: how many, and their scores
const caffeineSaid = (nights: CaffeineVsSleep) => ({
  nights_with_much: nights.high,
  nights_with_little: nights.low,
  score:
    nights.kind === 'compared'
      ? Arr.filter(nights.metrics, ({ key }) => key === 'sleep_score')
      : [],
})

const goalSaid = ({ goal, known }: Read) => {
  const { title, method } = goal
  const actions =
    method === null
      ? []
      : Arr.map(method.actions, (action) => ({
          text: action.text,
          cue: action.cue,
          per_week: action.per_week,
          skipped_28_days: causesOf({ goal, method, known }, action),
        }))
  return { title, actions }
}

// What the question below sends, for the page to say it first
export const leavingOf = (
  asked: Pick<Asked, 'goals' | 'tried'> & { readonly caffeine: boolean }
): ReadonlyArray<string> => {
  const actions = Arr.flatMap(asked.goals, (one) => goalSaid(one).actions)
  const isSkipped = Arr.some(actions, ({ skipped_28_days }) => skipped_28_days.length > 0)
  return [
    `tes données de sommeil${asked.caffeine ? ' et de caféine' : ''}`,
    ...(asked.goals.length > 0 ? ['tes objectifs et leurs actions'] : []),
    ...(isSkipped ? ['les raisons de tes séances manquées'] : []),
    ...(asked.tried.length > 0 ? ['tes essais'] : []),
  ]
}

export interface Asked {
  readonly choices: ReadonlyArray<Choice>
  // The open ones, with a method
  readonly goals: ReadonlyArray<Read>
  readonly sleep: Pick<SleepInsights, 'bedtime' | 'duration' | 'nights' | 'regularity'>
  // Null: the caffeine part is off
  readonly caffeine: CaffeineVsSleep | null
  readonly tried: ExperimentList
}

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

// What leaves, and nothing else: never a single night, a heart rate, a weight, a note nor a result
export const ideasQuestion = (asked: Asked) => {
  const { choices, sleep, caffeine } = asked
  const said = {
    measures: Arr.map(choices, ({ measure: { metric }, goal }, index) => ({
      number: index + 1,
      metric,
      goal,
    })),
    sleep: {
      nights: sleep.nights,
      by_bedtime: Arr.map(sleep.bedtime, scoreOf),
      by_duration: Arr.map(sleep.duration, scoreOf),
      regularity: sleep.regularity,
    },
    caffeine_left_at_bedtime: caffeine === null ? null : caffeineSaid(caffeine),
    goals: Arr.map(asked.goals, goalSaid),
    tried: Arr.map(asked.tried, ({ title, intervention, measure, decision }) => ({
      title,
      intervention,
      metric: measure.metric,
      decision: decision?.to ?? null,
    })),
  }
  return {
    instructions: INSTRUCTIONS,
    text: Option.getOrElse(encodeJson(said), () => Str.empty),
    files: [],
    answer: Schema.Struct({
      ideas: Schema.Array(
        Schema.Struct({
          title: Text(160),
          intervention: Text(300),
          hypothesis: Text(500),
          measure: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: choices.length })),
          days: Schema.Literals([14, 28]),
        })
      ).check(Schema.isBetweenLength(3, 3)),
    }),
  } satisfies Question<unknown>
}

type Answer = ReturnType<typeof ideasQuestion>['answer']['Type']

// Each with the measure its number names
export const ideasIn =
  (choices: ReadonlyArray<Choice>) =>
  ({ ideas }: Answer): ReadonlyArray<Idea> =>
    Arr.flatMap(ideas, ({ measure: number, ...idea }) =>
      Arr.map(Option.toArray(Arr.get(choices, number - 1)), ({ measure }) => ({ ...idea, measure }))
    )
