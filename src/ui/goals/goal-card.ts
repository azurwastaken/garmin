import { Array as Arr, Layer, Option, Schema, String as Str } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { dayLetter, fmt, longDay, withYear } from '../../format.ts'
import type { ActionAdherence, Verdict } from '../../goals/adherence.ts'
import { meets, PlanJson } from '../../goals/goal.ts'
import type { Metric, Plan } from '../../goals/goal.ts'
import type { GoalView, Tried } from '../../goals/plans.ts'
import { typedNumber } from '../../numbers.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { RevealPanel } from '../body/reveal-panel.ts'
import { failureOf } from '../rpc.ts'

import { AdaptForm, HandPlan } from './action-form.ts'
import {
  NoteValue,
  ProposePlans,
  REFETCH_BUDGET,
  SetGoalState,
  StartMethod,
  TickAction,
} from './commands.ts'
import { GoalEdit } from './goal-form.ts'
import {
  percentWords,
  planActionWords,
  rateWords,
  reasonWords,
  STATE_WORDS,
  triedWords,
  valueWords,
  verdictWords,
} from './words.ts'

// An open goal on /objectifs: what to do today, whether it holds, what to change. Its figures, the
// verdict, each action's last seven days (a day ticked by hand put right with one tap), the value
// to note, three plans asked of Claude and one taken, a method written by hand, the methods tried,
// its words changed, its end. Every write goes through the API; the goals then read again and
// come back in its props.

const LEAVES =
  'Ton objectif, ses chiffres, ta méthode et celles déjà essayées, avec ton suivi, partent chez Anthropic.'
const WITHOUT =
  'Pour proposer ici, Health a besoin de ton abonnement Claude. En attendant, demande des méthodes à Claude dans son app : il les écrit ici une fois que tu es d’accord.'

// Where a failure is said, beside its own control: a day's tick under the actions, the value's
// under its form, the ask's under its sentence, a plan taken under the plans, the end's in its fold
const PlaceJson = Schema.Literals(['day', 'value', 'ask', 'plans', 'end'])
type Place = typeof PlaceJson.Type

const GoalCardMessage = UiSchema.TaggedEnum({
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

const ErrorLine = <M>(h: Html.H<M>, error: string | null) =>
  error !== null && h.p.class('error').attr('role', 'alert').children(error)

interface Failure {
  readonly at: Place
  readonly message: string
}

// The failure said at this place, if it is there
const ErrorAt = (h: H, error: Failure | null, at: Place) =>
  ErrorLine(h, error?.at === at ? error.message : null)

const Figure = (h: H, label: string, value: string, unit: string, delta: string | null = null) =>
  h.div
    .class('tile')
    .children(
      h.div.class('label').children(label),
      h.div.class('value').children(value, unit !== '' && h.small(unit)),
      delta !== null && h.div.class('delta').children(delta)
    )

const Rate = (h: H, label: string, rate: ActionAdherence['week']) => {
  const percent = percentWords(rate)
  return Figure(h, label, percent, percent === '–' ? '' : '%')
}

// The 7- and 28-day rates while a method is followed, and the measure where it stands
const Figures = (h: H, goal: GoalView) => {
  const { followed, measure } = goal
  const tiles = [
    ...(followed === null
      ? []
      : [
          Rate(h, '7 jours', followed.adherence.week),
          Rate(h, '28 jours', followed.adherence.month),
        ]),
    ...(measure === null
      ? []
      : [
          Figure(
            h,
            measure.label,
            fmt(measure.progress?.now ?? measure.start, 1),
            measure.unit,
            `départ ${fmt(measure.start, 1)}, cible ${fmt(measure.target, 1)}`
          ),
        ]),
  ]
  return tiles.length > 0 && h.div.class('goal-figures').children(tiles)
}

const VerdictLines = (h: H, verdict: Verdict) => {
  const words = verdictWords(verdict)
  return [
    h.p.class('status', words.tone).children(words.title),
    words.note !== null && h.p.class('note').children(words.note),
  ]
}

// What the data say today, when they say something; else the days kept of the days due
export const Side = <M>(h: Html.H<M>, row: ActionAdherence) => {
  const { check } = row.action
  if (check !== null && row.now !== null) {
    return h.div
      .class('line-side')
      .children(
        h.span
          .class('status', meets(check, row.now) ? 'good' : 'wait')
          .children(valueWords(check.metric, row.now))
      )
  }
  const rate = rateWords(row.week)
  return rate !== null && h.div.class('line-side').children(h.span.class('muted').children(rate))
}

// The last seven days, today at the end: a button a day for an action ticked by hand, from its
// first day on
const Week = (h: H, row: ActionAdherence, today: string, pending: boolean) =>
  h.div
    .class('goal-week')
    .attrs({ role: 'group', 'aria-label': `Sept jours : ${row.action.text}` })
    .children(
      Arr.map(row.days, ({ day, state }) => {
        const classes = day === today ? [state, 'today'] : [state]
        const named = withYear(longDay, day, today)
        return row.action.check === null && state !== 'before'
          ? h.button
              .key(day)
              .attrs({ type: 'button', 'aria-pressed': `${state === 'kept'}`, 'aria-label': named })
              .class(...classes)
              .disabled(pending)
              .on(
                'click',
                GoalCardMessage.ClickedDay({ action: row.action.id, day, done: state !== 'kept' })
              )
              .children(dayLetter(day))
          : h.span
              .key(day)
              .class(...classes)
              .children(
                dayLetter(day),
                h.span.class('visually-hidden').children(` ${named} : ${STATE_WORDS[state]}`)
              )
      })
    )

// On a phone they open under the ask, brought into view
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
            h.h3(plan.name),
            plan.why !== null && h.p(plan.why),
            h.ul(
              Arr.map(plan.actions, (action, at) =>
                h.li.key(String(at)).children(action.text, h.small(planActionWords(action)))
              )
            ),
            h.button
              .attrs({ type: 'button', 'aria-label': `Prendre celle-ci : ${plan.name}` })
              .class('secondary')
              .disabled(held)
              .on('click', GoalCardMessage.ClickedTake({ index }))
              .children('Prendre celle-ci')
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
                  h.small(Arr.join(method.actions, ' · '))
                )
            )
        )
      )
  )

const End = (h: H, pending: boolean, error: Failure | null) =>
  h.details.children(
    h.summary('Terminer'),
    h.p
      .class('note')
      .children(
        'Il quitte l’accueil et se range en bas de la page, avec son suivi. Tu pourras le rouvrir.'
      ),
    h.p(
      h.button
        .attr('type', 'button')
        .class('primary')
        .disabled(pending)
        .on('click', GoalCardMessage.ClickedEnd({ to: 'reached' }))
        .children('Atteint'),
      ' ',
      h.button
        .attr('type', 'button')
        .class('secondary')
        .disabled(pending)
        .on('click', GoalCardMessage.ClickedEnd({ to: 'dropped' }))
        .children('Abandonner')
    ),
    ErrorAt(h, error, 'end')
  )

// The ask's button: while Claude works, then for a goal without a method or with one
const askWords = (asking: boolean, first: boolean) => {
  if (asking) {
    return 'Claude cherche…'
  }
  return first ? 'Proposer trois méthodes' : 'Revoir la méthode'
}

// The value noted today, as the field shows it
const todayValue = (goal: GoalView, today: string) =>
  Option.match(
    Arr.findFirst(goal.measure?.values ?? [], (noted) => noted.day === today),
    { onNone: () => '', onSome: (noted) => Str.replace(String(noted.value), '.', ',') }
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
      SucceededStartMethod: () => $.evolve({ pending: false, plans: null }),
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
    const { followed, measure } = goal
    const verdict = followed?.verdict ?? null
    const weak = verdict?.kind === 'adapt' ? verdict.action.id : null
    // Without a method, or when it does not hold, the three plans come first
    const forward = followed === null || verdict?.kind === 'change'
    const reason = reasonWords(goal, today)
    return h.article.class('card goal').children(
      h.h2(goal.title),
      reason !== '' && h.p.class('sub').children(reason),
      Figures(h, goal),
      verdict !== null && VerdictLines(h, verdict),
      followed !== null &&
        h.ul.class('lines goal-actions').children(
          Arr.map(followed.adherence.actions, (row) =>
            h.li.key(row.action.id).children(
              h.div.class('line-main').children(row.action.text, h.small(row.action.cue)),
              Side(h, row),
              Week(h, row, today, model.pending),
              AdaptForm(h, {
                key: `${row.action.id}:${row.action.from}`,
                props: {
                  goal: goal.id,
                  action: row.action,
                  metrics,
                  named: row.action.id === weak,
                },
              })
            )
          )
        ),
      ErrorAt(h, model.error, 'day'),
      measure !== null &&
        h.form
          .class('goal-value')
          .on('submit', GoalCardMessage.SubmittedValue())
          .children(
            h.label(
              measure.unit === '' ? measure.label : `${measure.label} (${measure.unit})`,
              h.input
                .attrs({ type: 'text', inputmode: 'decimal' })
                .value(model.value ?? todayValue(goal, today))
                .disabled(model.pending)
                .on('input', ({ value }) => GoalCardMessage.UpdatedValue({ value }))
            ),
            h.button
              .attr('type', 'submit')
              .class('secondary')
              .disabled(model.pending)
              .children('Noter')
          ),
      measure !== null && ErrorAt(h, model.error, 'value'),
      h.div.class('ask').children(
        h.button
          .attr('type', 'button')
          .class(forward ? 'primary' : 'secondary')
          .disabled(!assistant || model.asking || model.pending)
          .on('click', GoalCardMessage.ClickedPropose())
          .children(askWords(model.asking, followed === null)),
        AskNote(h, { assistant, leaves: LEAVES, without: WITHOUT }),
        ErrorAt(h, model.error, 'ask'),
        model.plans !== null && Plans(h, model.plans, model.pending || model.asking),
        ErrorAt(h, model.error, 'plans')
      ),
      HandPlan(h, { props: { goal: goal.id, metrics } }),
      goal.tried.length > 0 && TriedMethods(h, goal.tried, today),
      GoalEdit(h, { props: { goal } }),
      End(h, model.pending, model.error)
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
