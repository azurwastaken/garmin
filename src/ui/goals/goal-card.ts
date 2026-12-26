import { Array as Arr, Layer, Option, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { dayLetter, fmt, longDay, shortDate, spanWords, withYear } from '../../format.ts'
import { shareOf, weeksOf } from '../../goals/adherence.ts'
import type { ActionAdherence, DayState, ShownWeek, Verdict } from '../../goals/adherence.ts'
import { meets, PlanJson } from '../../goals/goal.ts'
import type { Metric, Plan } from '../../goals/goal.ts'
import type { GoalView, Tried } from '../../goals/plans.ts'
import { fieldNumber, typedNumber } from '../../numbers.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { RevealPanel } from '../body/reveal-panel.ts'
import { Icon } from '../kit/icons.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { AdaptForm, HandPlan } from './action-form.ts'
import { NoteValue, ProposePlans, SetGoalState, StartMethod, TickAction } from './commands.ts'
import { ErrorLine, GoalEdit } from './goal-form.ts'
import {
  byWords,
  measureFieldWords,
  percentWords,
  planActionWords,
  rateWords,
  STATE_WORDS,
  triedWords,
  valueWords,
  nowPrefix,
  verdictWords,
  whyWords,
} from './words.ts'

// An open goal on /objectifs, told as a story: what I want and by when, how far the measure is,
// what I do for it (today's tick, the last days as round marks), and the coach's verdict with its
// three ways on: keep, adapt an action in place, or change the method (three plans asked of Claude
// and one taken, or one written by hand). Its words changed and its end are folded at the end.
// Every write goes through the API; the goals then read again and come back in its props.

const LEAVES =
  'Ton objectif, ses chiffres, ta méthode et celles déjà essayées, avec ton suivi, partent chez Anthropic.'
const WITHOUT =
  'Pour proposer ici, Health a besoin de ton abonnement Claude. En attendant, demande des méthodes à Claude dans son app, il les écrit ici une fois que tu es d’accord.'

// Where a failure is said, beside its own control: a day's tick under the actions, the value's
// under its form, the ask's under its sentence, a plan taken under the plans, the end's in its fold
const PlaceJson = Schema.Literals(['day', 'value', 'ask', 'plans', 'end'])
type Place = typeof PlaceJson.Type

// What to do with the method: the verdict picks one, the user may pick another
const ModeJson = Schema.Literals(['keep', 'adapt', 'change'])
type Mode = typeof ModeJson.Type

const GoalCardMessage = UiSchema.TaggedEnum({
  ChoseMode: { mode: ModeJson },
  ClickedDay: { action: InstantSchema, day: Schema.String, done: Schema.Boolean },
  UpdatedValue: { value: Schema.String },
  SubmittedValue: {},
  SucceededNoteValue: {},
  ClickedPropose: {},
  SucceededProposePlans: { plans: Schema.Array(PlanJson) },
  FailedProposePlans: { reason: Schema.String },
  ClickedTake: { index: Schema.Int },
  SucceededStartMethod: {},
  ClickedEnd: { to: Schema.Literals(['reached', 'dropped']) },
  SucceededWrite: {},
  FailedWrite: { at: PlaceJson, reason: Schema.String },
})

type CardMessage = typeof GoalCardMessage.Type
type H = Html.H<CardMessage>

interface Failure {
  readonly at: Place
  readonly message: string
}

// The failure said at this place, if it is there
const ErrorAt = (h: H, error: Failure | null, at: Place) =>
  ErrorLine(h, error?.at === at ? error.message : null)

// The verdict's own way on; without a method, a method is to be chosen
const modeOf = (verdict: Verdict | null): Mode => {
  if (verdict?.kind === 'adapt') {
    return 'adapt'
  }
  return verdict === null || verdict.kind === 'change' ? 'change' : 'keep'
}

const RADIUS = 42

// A share as a ring, its figure inside
const Ring = (h: H, share: number | null, percent: string) =>
  h.div.class('goal-ring').children(
    h.svg
      .attrs({ viewBox: '0 0 96 96', width: '96', height: '96', 'aria-hidden': 'true' })
      .children(
        h.circle.class('track').attrs({ cx: '48', cy: '48', r: String(RADIUS) }),
        share !== null &&
          share > 0 &&
          h.circle.class('fill').attrs({
            cx: '48',
            cy: '48',
            r: String(RADIUS),
            // Round as 1, so that the share is the dash, and a change of it can go along (motion.css)
            pathLength: '1',
            'stroke-dasharray': '1 1',
            'stroke-dashoffset': (1 - share).toFixed(3),
            transform: 'rotate(-90 48 48)',
          })
      ),
    h.span.class('goal-ring-value').children(percent, percent !== '–' && h.small('%'))
  )

// How well the method holds: the last 28 days as a ring, the last 7 under it
const Held = (h: H, followed: NonNullable<GoalView['followed']>) => {
  const { month, week } = followed.adherence
  const weekly = percentWords(week)
  return h.div
    .class('goal-held')
    .children(
      Ring(h, shareOf(month), percentWords(month)),
      h.div(
        h.p.class('label').children('Tenue sur 28 jours'),
        h.p.class('muted').children(`7 derniers jours, ${weekly === '–' ? '–' : `${weekly} %`}`)
      )
    )
}

// The value noted today, as the field shows it
const todayValue = (goal: GoalView, today: string) =>
  Option.match(
    Arr.findFirst(goal.measure?.values ?? [], (noted) => noted.day === today),
    { onNone: () => '', onSome: (noted) => fieldNumber(noted.value) }
  )

// How far the measure is, and today's value to note
const MeasureBlock = (
  h: H,
  goal: GoalView,
  model: {
    readonly value: string | null
    readonly pending: boolean
    readonly error: Failure | null
  },
  today: string
) => {
  const { measure } = goal
  if (measure === null) {
    return false
  }
  const now = measure.progress?.now ?? measure.start
  const share = Math.round((measure.progress?.share ?? 0) * 100)
  const unit = measure.unit === '' ? '' : ` ${measure.unit}`
  return h.div.class('goal-measure').children(
    h.p.class('label').children(measure.label),
    h.p
      .class('value')
      .children(
        fmt(now, 2),
        h.small(`sur ${fmt(measure.target, 2)}${unit}, départ ${fmt(measure.start, 2)}`)
      ),
    h.div
      .class('bar')
      .attrs({ role: 'img', 'aria-label': `${share} % du chemin` })
      .children(h.i.style({ '--share': `${share}%` })),
    h.form
      .class('goal-value')
      .on('submit', GoalCardMessage.SubmittedValue())
      .children(
        h.label(
          measureFieldWords(measure),
          h.input
            .attrs({ type: 'text', inputmode: 'decimal' })
            .value(model.value ?? todayValue(goal, today))
            .disabled(model.pending)
            .on('input', ({ value }) => GoalCardMessage.UpdatedValue({ value }))
        ),
        h.button
          .attr('type', 'submit')
          .class('secondary small')
          .disabled(model.pending)
          .children('Noter')
      ),
    ErrorAt(h, model.error, 'value')
  )
}

// Today's state of an action
const todayOf = (row: ActionAdherence, today: string): DayState =>
  Option.match(
    Arr.findFirst(row.days, (day) => day.day === today),
    { onNone: () => 'open' as const, onSome: (day) => day.state }
  )

// What the data say today, when they say something
const Side = (h: H, row: ActionAdherence) => {
  const { check } = row.action
  return (
    check !== null &&
    row.now !== null &&
    h.div
      .class('line-side')
      .children(
        h.span
          .class('status', meets(check, row.now) ? 'good' : 'wait')
          .children(h.span(`${nowPrefix(check.metric)}${valueWords(check.metric, row.now)}`))
      )
  )
}

// Today: a round tick for an action ticked by hand, the watch for one the data check
const Today = (h: H, row: ActionAdherence, today: string, pending: boolean) => {
  if (row.action.check !== null) {
    return h.span
      .class('goal-auto')
      .attr('title', 'Lu sur ta montre')
      .children(Icon(h, 'watch', 20), h.span.class('sr-only').children('Lu sur ta montre'))
  }
  const kept = todayOf(row, today) === 'kept'
  return h.button
    .class('tick')
    .attrs({
      type: 'button',
      'aria-pressed': `${kept}`,
      'aria-label': `Fait aujourd’hui : ${row.action.text}`,
    })
    .disabled(pending)
    .on('click', GoalCardMessage.ClickedDay({ action: row.action.id, day: today, done: !kept }))
}

// The last two weeks as round marks, a row each with its name and what it asked, today at the
// end: filled when kept, a ring when missed, dashed when the data say nothing, a small dot when the
// week asked no more. A past day ticked by hand is a button, so a forgotten day is put right with
// one tap.
const Week = (h: H, row: ActionAdherence, week: ShownWeek, today: string, pending: boolean) => {
  const rate = rateWords(week.rate)
  const days = Arr.map(week.days, ({ day }) => day)
  const name = Str.capitalize(
    spanWords(
      shortDate,
      Option.getOrElse(Arr.head(days), () => today),
      Option.getOrElse(Arr.last(days), () => today),
      today
    )
  )
  return h.div.class('goal-days').children(
    h.p.class('goal-week-name').children(h.span(name), rate !== null && h.span(rate)),
    Arr.map(week.days, ({ day, state }) => {
      const classes = day === today ? [state, 'today'] : [state]
      const named = withYear(longDay, day, today)
      const mark = h.span
        .class('dot')
        .attr('aria-hidden', 'true')
        .children(state === 'free' ? '' : dayLetter(day))
      return row.action.check === null && state !== 'before' && day !== today
        ? h.button
            .key(day)
            .attrs({ type: 'button', 'aria-pressed': `${state === 'kept'}`, 'aria-label': named })
            .class(...classes)
            .disabled(pending)
            .on(
              'click',
              GoalCardMessage.ClickedDay({ action: row.action.id, day, done: state !== 'kept' })
            )
            .children(mark)
        : h.span
            .key(day)
            .class(...classes)
            .children(mark, h.span.class('sr-only').children(`${named} : ${STATE_WORDS[state]}`))
    })
  )
}

const Days = (h: H, row: ActionAdherence, today: string, pending: boolean) =>
  h.div
    .class('goal-weeks')
    .attrs({ role: 'group', 'aria-label': `Derniers jours : ${row.action.text}` })
    .children(
      Arr.map(weeksOf(row.action.per_week, row.days), (week) => Week(h, row, week, today, pending))
    )

// The marks' shapes in words, once under the actions
const Legend = (h: H, free: boolean) =>
  h.p
    .class('goal-legend')
    .attr('aria-hidden', 'true')
    .children(
      h.span.class('kept').children(h.i(), 'tenu'),
      h.span.children(h.i(), 'pas tenu'),
      free && h.span.class('free').children(h.i(), 'pas prévu'),
      h.span.class('unknown').children(h.i(), 'pas de données')
    )

const Actions = (
  h: H,
  goal: GoalView,
  props: {
    readonly today: string
    readonly metrics: ReadonlyArray<Metric>
    readonly pending: boolean
    readonly adapting: boolean
    readonly error: Failure | null
  }
) => {
  const { followed } = goal
  if (followed === null) {
    return false
  }
  const verdict = followed.verdict
  const weak = verdict?.kind === 'adapt' ? verdict.action.id : null
  return h.section.class('goal-method').children(
    h.h3('Ce que je fais'),
    h.p
      .class('sub')
      .children(
        `« ${followed.name} », depuis le ${withYear(shortDate, followed.from, props.today)}`
      ),
    h.ul.class('lines goal-actions').children(
      Arr.map(followed.adherence.actions, (row) =>
        h.li.key(row.action.id).children(
          Today(h, row, props.today, props.pending),
          h.div.class('line-main').children(row.action.text, h.small(row.action.cue)),
          Side(h, row),
          Days(h, row, props.today, props.pending),
          AdaptForm(h, {
            key: `${row.action.id}:${row.action.from}`,
            props: {
              goal: goal.id,
              action: row.action,
              metrics: props.metrics,
              named: row.action.id === weak,
              hidden: !props.adapting,
            },
          })
        )
      )
    ),
    ErrorAt(h, props.error, 'day'),
    Legend(
      h,
      Arr.some(followed.adherence.actions, (row) =>
        Arr.some(weeksOf(row.action.per_week, row.days), (week) =>
          Arr.some(week.days, (day) => day.state === 'free')
        )
      )
    )
  )
}

const CHOICES: ReadonlyArray<{ readonly mode: Mode; readonly label: string }> = [
  { mode: 'keep', label: 'Garder' },
  { mode: 'adapt', label: 'Adapter' },
  { mode: 'change', label: 'Changer' },
]

const MODE_NOTES: Readonly<Record<Mode, string | null>> = {
  keep: null,
  adapt: 'Change une action en place. Ses jours comptent de nouveau à partir d’aujourd’hui.',
  change: null,
}

// The coach's reading, and the three ways on
const VerdictBlock = (h: H, verdict: Verdict, mode: Mode) => {
  const words = verdictWords(verdict)
  return h.div.class('goal-verdict').children(
    h.p.class('status', words.tone).children(words.title),
    words.note !== null && h.p.class('note').children(words.note),
    h.div
      .class('goal-choice')
      .attrs({ role: 'group', 'aria-label': 'Que faire de cette méthode ?' })
      .children(
        Arr.map(CHOICES, (choice) =>
          h.button
            .key(choice.mode)
            .attrs({ type: 'button', 'aria-pressed': `${choice.mode === mode}` })
            .on('click', GoalCardMessage.ChoseMode({ mode: choice.mode }))
            .children(choice.label)
        )
      ),
    MODE_NOTES[mode] !== null && h.p.class('note muted').children(MODE_NOTES[mode])
  )
}

// The plans side by side, to compare; on a phone they open under the ask, brought into view
const Plans = (h: H, plans: ReadonlyArray<Plan>, held: boolean) =>
  h.div
    .class('goal-plans')
    .onMount(RevealPanel())
    .children(
      Arr.map(plans, (plan, index) =>
        h.article
          .key(String(index))
          .class('goal-plan')
          .children(
            h.h4(plan.name),
            plan.why !== null && h.p(plan.why),
            h.ul(
              Arr.map(plan.actions, (action, at) =>
                h.li.key(String(at)).children(action.text, h.small(planActionWords(action)))
              )
            ),
            h.button
              .attrs({ type: 'button', 'aria-label': `Commencer celle-ci : ${plan.name}` })
              .class('secondary')
              .disabled(held)
              .on('click', GoalCardMessage.ClickedTake({ index }))
              .children('Commencer celle-ci')
          )
      )
    )

// The latest first
const TriedMethods = (h: H, tried: ReadonlyArray<Tried>, today: string) =>
  h.details.children(
    h.summary('Ce que j’ai déjà essayé'),
    h.ul
      .class('lines')
      .children(
        Arr.map(Arr.reverse(tried), (method) =>
          h.li
            .key(`${method.from}:${method.until}`)
            .children(
              h.div
                .class('line-main')
                .children(
                  method.name,
                  h.small(triedWords(method, today)),
                  h.small(Arr.join(method.actions, ', '))
                )
            )
        )
      )
  )

// A new method: three asked of Claude, or one written by hand, and the ones tried
const Change = (
  h: H,
  goal: GoalView,
  props: {
    readonly hidden: boolean
    readonly today: string
    readonly metrics: ReadonlyArray<Metric>
    readonly assistant: boolean
    readonly plans: ReadonlyArray<Plan> | null
    readonly asking: boolean
    readonly pending: boolean
    readonly error: Failure | null
  }
) =>
  h.section
    .class('goal-change')
    .attr('hidden', props.hidden ? '' : undefined)
    .children(
      h.h3(goal.followed === null ? 'Choisir une méthode' : 'Changer de méthode'),
      h.div.class('ask').children(
        h.button
          .attr('type', 'button')
          .class('primary')
          .disabled(!props.assistant || props.asking || props.pending)
          .on('click', GoalCardMessage.ClickedPropose())
          .children(props.asking ? 'Claude cherche…' : 'Proposer trois méthodes'),
        AskNote(h, { assistant: props.assistant, leaves: LEAVES, without: WITHOUT }),
        ErrorAt(h, props.error, 'ask'),
        props.plans !== null && Plans(h, props.plans, props.pending || props.asking),
        ErrorAt(h, props.error, 'plans')
      ),
      HandPlan(h, { props: { goal: goal.id, metrics: props.metrics } }),
      goal.tried.length > 0 && TriedMethods(h, goal.tried, props.today)
    )

const End = (h: H, pending: boolean, error: Failure | null) =>
  h.details.children(
    h.summary('Terminer'),
    h.p
      .class('note')
      .children('Il se range en bas de la page, avec son suivi. Tu pourras le rouvrir.'),
    h.div.class('row').children(
      h.button
        .attr('type', 'button')
        .class('secondary')
        .disabled(pending)
        .on('click', GoalCardMessage.ClickedEnd({ to: 'reached' }))
        .children('Atteint'),
      h.button
        .attr('type', 'button')
        .class('secondary')
        .disabled(pending)
        .on('click', GoalCardMessage.ClickedEnd({ to: 'dropped' }))
        .children('Abandonner')
    ),
    ErrorAt(h, error, 'end')
  )

const GoalCardNoDeps = Html.component({
  name: 'GoalCard',
  props: Schema.Struct({
    goal: Json<GoalView>(),
    today: Schema.String,
    metrics: Json<ReadonlyArray<Metric>>(),
    assistant: Schema.Boolean,
  }),
  model: Schema.Struct({
    // The way on chosen, null until then: the verdict's own
    mode: Schema.NullOr(ModeJson),
    // What was typed in the value's field, null until then: the goal's own value of today shows
    value: Schema.NullOr(Schema.String),
    // The three plans Claude proposed, never saved: taken, or asked again
    plans: Schema.NullOr(Schema.Array(PlanJson)),
    asking: Schema.Boolean,
    pending: Schema.Boolean,
    // One failure at a time, said where it happened
    error: Schema.NullOr(Schema.Struct({ at: PlaceJson, message: Schema.String })),
  }),
  message: GoalCardMessage,
  // Back never brings a call in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false, asking: false }),
}).make({
  init: () => ({
    mode: null,
    value: null,
    plans: null,
    asking: false,
    pending: false,
    error: null,
  }),
  update: ($, message) => {
    const id = $.props.goal.id
    const failed = (at: Place) => (error: { readonly _tag: string; readonly message: string }) =>
      GoalCardMessage.FailedWrite({ at, reason: failureOf(error) })
    // One write at a time: a double tap never ticks a day twice. While Claude is asked, the plans
    // it answers stay as they are.
    const busy = $.model.pending
    const asking = $.model.asking
    const holding = $.evolve({ pending: true, error: null })
    return GoalCardMessage.match(message, {
      ChoseMode: ({ mode }) => $.evolve({ mode }),
      ClickedDay: ({ action, day, done }) =>
        busy
          ? $.model
          : holding.run(
              TickAction.make({ id, action, day, done }).pipe(
                Command.match({
                  onSuccess: () => GoalCardMessage.SucceededWrite(),
                  onFailure: failed('day'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      UpdatedValue: ({ value }) => $.evolve({ value }),
      SubmittedValue: () => {
        const value = typedNumber($.model.value ?? todayValue($.props.goal, $.props.today))
        if (value === null) {
          return $.evolve({ error: { at: 'value', message: 'Écris un nombre : 71,5.' } })
        }
        return busy
          ? $.model
          : holding.run(
              NoteValue.make({ id, day: $.props.today, value }).pipe(
                Command.match({
                  onSuccess: () => GoalCardMessage.SucceededNoteValue(),
                  onFailure: failed('value'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      ClickedPropose: () =>
        asking || busy
          ? $.model
          : $.evolve({ asking: true, error: null }).run(
              ProposePlans.make({ id }).pipe(
                Command.match({
                  onSuccess: (plans) => GoalCardMessage.SucceededProposePlans({ plans }),
                  onFailure: (error) =>
                    GoalCardMessage.FailedProposePlans({ reason: failureOf(error) }),
                })
              )
            ),
      SucceededProposePlans: ({ plans }) => $.evolve({ asking: false, plans }),
      FailedProposePlans: ({ reason }) =>
        $.evolve({ asking: false, error: { at: 'ask', message: reason } }),
      ClickedTake: ({ index }) => {
        const plan = Option.getOrUndefined(Arr.get($.model.plans ?? [], index))
        return busy || asking || plan === undefined
          ? $.model
          : holding.run(
              StartMethod.make({ id, plan }).pipe(
                Command.match({
                  onSuccess: () => GoalCardMessage.SucceededStartMethod(),
                  onFailure: failed('plans'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      // A new method begins: the verdict says again what to do with it
      SucceededStartMethod: () => $.evolve({ pending: false, plans: null, mode: null }),
      ClickedEnd: ({ to }) =>
        busy
          ? $.model
          : holding.run(
              SetGoalState.make({ id, to }).pipe(
                Command.match({
                  onSuccess: () => GoalCardMessage.SucceededWrite(),
                  onFailure: failed('end'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      SucceededNoteValue: () => $.evolve({ pending: false, value: null }),
      SucceededWrite: () => $.evolve({ pending: false }),
      FailedWrite: ({ at, reason }) => $.evolve({ pending: false, error: { at, message: reason } }),
    })
  },
  view: (h, model) => {
    const { goal, today, metrics, assistant } = h.props
    const { followed } = goal
    const verdict = followed?.verdict ?? null
    const mode = followed === null ? 'change' : (model.mode ?? modeOf(verdict))
    const figures = followed !== null || goal.measure !== null
    return h.article.class('card goal-story').children(
      goal.by !== null && h.p.class('kicker').children(byWords(goal.by, today)),
      h.h2(goal.title),
      goal.why !== null && h.p.class('sub').children(whyWords(goal.why)),
      goal.obstacle !== null &&
        h.p.class('goal-obstacle').children(h.span('Ce qui bloque'), ' ', goal.obstacle),
      figures &&
        h.div
          .class('goal-figures')
          .children(followed !== null && Held(h, followed), MeasureBlock(h, goal, model, today)),
      Actions(h, goal, {
        today,
        metrics,
        pending: model.pending,
        adapting: mode === 'adapt',
        error: model.error,
      }),
      verdict !== null && VerdictBlock(h, verdict, mode),
      // Both ways on stay drawn, the one not chosen hidden: a look at another keeps what was typed
      Change(h, goal, {
        hidden: mode !== 'change',
        today,
        metrics,
        assistant,
        plans: model.plans,
        asking: model.asking,
        pending: model.pending,
        error: model.error,
      }),
      h.div
        .class('goal-more')
        .children(GoalEdit(h, { props: { goal } }), End(h, model.pending, model.error))
    )
  },
})

export const GoalCard = GoalCardNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      TickAction.layer,
      NoteValue.layer,
      ProposePlans.layer,
      StartMethod.layer,
      SetGoalState.layer
    )
  )
)
