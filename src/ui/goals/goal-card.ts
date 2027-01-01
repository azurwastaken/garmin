import { Array as Arr, Layer, Option, Schema } from 'effect'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { shortDate, unbroken, withYear } from '../../format.ts'
import type { SeasonTag } from '../../game/seasons.ts'
import { shareOf } from '../../goals/adherence.ts'
import type { Verdict } from '../../goals/adherence.ts'
import { actionWords, amountWords, doseOf, PlanJson } from '../../goals/goal.ts'
import type { Action, Metric, Plan } from '../../goals/goal.ts'
import type { GoalView, Tried } from '../../goals/plans.ts'
import { AskNote } from '../assistant/ask-note.ts'
import { RevealPanel } from '../body/reveal-panel.ts'
import { tagWords } from '../game/season-words.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { ActionBlock } from './action-block.ts'
import { ActionForm, HandPlan } from './action-form.ts'
import { AdaptAction, ProposePlans, SetGoalState, StartMethod } from './commands.ts'
import { FormsFold } from './compare.ts'
import { GoalForm } from './goal-form.ts'
import { MeasureFold } from './measure-fold.ts'
import { FoundAgain } from './nudge.ts'
import { ErrorLine, Fold, Words } from './parts.ts'
import { Path } from './path.ts'
import { Variants } from './variants.ts'
import {
  byWords,
  percentWords,
  planActionWords,
  triedWords,
  verdictWords,
  whyWords,
} from './words.ts'

// An open goal on /objectifs: what I want and by when, each action of its method (today first, then its
// days), and one line a fold for the rest: the measure, the method and how it holds, the goal's own
// words, its end. A form takes the place of all that, which waits under it as it was. Every write goes
// through the API; the goals then read again and come back in its props.

// about: something of « À mon sujet » goes with them (Profile.told('plans'))
const leavesOf = (about: boolean) =>
  `Ton objectif, ses chiffres, ta méthode et celles déjà essayées, avec ton suivi${about ? ' et ce que tu gardes à ton sujet (sauf la santé)' : ''}, partent chez Anthropic.`
const WITHOUT =
  'Pour proposer ici, Health a besoin de ton abonnement Claude. En attendant, demande des méthodes à Claude dans son app, il les écrit ici une fois que tu es d’accord.'

// Where a failure is said, beside its own control
const PlaceJson = Schema.Literals(['step', 'ask', 'plans', 'end'])
type Place = typeof PlaceJson.Type

// What to do with the method: the verdict picks one, the user may pick another
const ModeJson = Schema.Literals(['keep', 'adapt', 'change'])
type Mode = typeof ModeJson.Type

const FormJson = UiSchema.TaggedEnum({
  Goal: {},
  Action: { action: InstantSchema },
  Method: {},
})
type Form = typeof FormJson.Type

const GoalCardMessage = UiSchema.TaggedEnum({
  ToggledReport: { open: Schema.Boolean },
  ChoseMode: { mode: ModeJson },
  OpenedForm: { form: FormJson },
  ClosedForm: {},
  SavedForm: {},
  ClickedStep: {},
  SucceededStep: { target: Schema.String },
  ClickedPropose: {},
  SucceededProposePlans: { plans: Schema.Array(PlanJson) },
  FailedProposePlans: { reason: Schema.String },
  ClickedTake: { index: Schema.Int },
  SucceededStartMethod: {},
  AppliedVariant: {},
  ClickedEnd: { to: Schema.Literals(['reached', 'dropped']) },
  SucceededSetGoalState: {},
  FailedWrite: { at: PlaceJson, reason: Schema.String },
})
type H = Html.H<typeof GoalCardMessage.Type>

// Where the focus goes: a form's title as it opens, what opened it as it closes, what was written
const Title = Html.ref('Title', 'h3')
const Notice = Html.ref('Notice', 'p')
const Settings = Html.ref('Settings', 'button')
const Adapt = Html.ref('Adapt', 'button')
const Write = Html.ref('Write', 'button')
const silent = () => Component.noop
const focusTitle = HtmlCommand.focus(Title, silent)
const focusNotice = HtmlCommand.focus(Notice, silent)
const focusOpener = (form: Form) =>
  FormJson.match(form, {
    Goal: () => HtmlCommand.focus(Settings, silent),
    Action: ({ action }) => HtmlCommand.focus(Adapt.at(action), silent),
    Method: () => HtmlCommand.focus(Write, silent),
  })

const NEW_METHOD = 'Nouvelle méthode à partir d’aujourd’hui.'
const savedWords = (form: Form) =>
  FormJson.match(form, {
    Goal: () => 'Objectif modifié.',
    Action: () => 'Action modifiée.',
    Method: () => NEW_METHOD,
  })

// The verdict's own way on
const modeOf = (verdict: Verdict | null): Mode =>
  verdict?.kind === 'adapt' || verdict?.kind === 'change' ? verdict.kind : 'keep'

// The step of a dose, when it is the one thing to propose
const adviceOf = ({ followed }: GoalView) =>
  followed?.nudge?.kind === 'step' ? followed.nudge.step : null

// The step of a dose to propose, and the action once it is taken
const steppedOf = (goal: GoalView) => {
  const { followed } = goal
  const advice = adviceOf(goal)
  const action = Arr.findFirst(
    followed?.adherence.actions ?? [],
    (row) => row.action.id === advice?.action
  )
  if (advice === null || Option.isNone(action)) {
    return null
  }
  const { id, from: _from, ...rest } = action.value.action
  const dose = doseOf(rest)
  return dose === null
    ? null
    : {
        id,
        target: amountWords(advice.to, dose.unit),
        to: { ...rest, dose: { ...dose, target: advice.to } },
      }
}

// The season under way, which puts it in front
const InSeason = (h: H, season: SeasonTag) =>
  h.a
    .class('season-tag')
    .attr('href', AppRoute.Progression.href())
    .children(
      Icon(h, 'flag', 17),
      h.span.children(Words(h, tagWords(season))),
      Icon(h, 'chevron-right', 17)
    )

const RADIUS = 42

// How much of the last 28 days held, as a ring, its figure inside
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

const Held = (h: H, goal: GoalView, followed: NonNullable<GoalView['followed']>, today: string) => {
  const { month } = followed.adherence
  const since = unbroken(withYear(shortDate, followed.from, today))
  return h.div.children(
    h.div
      .class('goal-held')
      .children(
        Ring(h, shareOf(month), percentWords(month)),
        h.div(
          h.p.class('label').children('Tenue sur 28 jours'),
          h.p.class('dose-text').children(`«\u00A0${followed.name}\u00A0», depuis le ${since}`)
        )
      ),
    goal.obstacle !== null &&
      h.p.class('goal-obstacle').children(h.span('Ce qui bloque'), ' ', goal.obstacle)
  )
}

const CHOICES: ReadonlyArray<{ readonly mode: Mode; readonly label: string }> = [
  { mode: 'keep', label: 'Garder' },
  { mode: 'adapt', label: 'Adapter' },
  { mode: 'change', label: 'Changer' },
]

// An action to change: alone, one button; among others, a line each
const AdaptWay = (h: H, actions: ReadonlyArray<Action>) => {
  const open = (action: Action) =>
    h.button
      .ref(Adapt.at(action.id))
      .attr('type', 'button')
      .class('secondary')
      .on('click', GoalCardMessage.OpenedForm({ form: FormJson.Action({ action: action.id }) }))
  return [
    h.p
      .class('dose-text')
      .children(
        'Adapte une seule action. Son suivi repart d’aujourd’hui, sauf si seule la durée change.'
      ),
    ...(actions.length > 1
      ? [
          h.ul
            .class('lines')
            .children(
              Arr.map(actions, (action) =>
                h.li
                  .key(action.id)
                  .children(
                    h.div.class('line-main').children(action.text),
                    open(action)
                      .attr('aria-label', `Modifier : ${action.text}`)
                      .children('Modifier')
                  )
              )
            ),
        ]
      : Arr.map(actions, (action) =>
          open(action)
            .key(action.id)
            .children(Icon(h, 'pencil', 18), 'Modifier l’action')
        )),
  ]
}

// The coach's reading, and the three ways on
const VerdictBlock = (h: H, verdict: Verdict, mode: Mode, actions: ReadonlyArray<Action>) => {
  const { tone, title, note } = verdictWords(verdict)
  return h.div.class('dose-verdict').children(
    h.p.class(tone).children(note === null ? title : `${title} ${note}`),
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
    mode === 'adapt' && AdaptWay(h, actions)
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
                h.li
                  .key(String(at))
                  .children(
                    actionWords(action.text, doseOf(action)),
                    h.small(planActionWords(action))
                  )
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

interface Failure {
  readonly at: Place
  readonly message: string
}

// The failure said at this place, if it is there
const ErrorAt = (h: H, error: Failure | null, at: Place) =>
  ErrorLine(h, error?.at === at ? error.message : null)

// A new method: three asked of Claude, or one written by hand, and the ones tried
const Change = (
  h: H,
  goal: GoalView,
  props: {
    readonly today: string
    readonly assistant: boolean
    readonly about: boolean
    readonly plans: ReadonlyArray<Plan> | null
    readonly asking: boolean
    readonly pending: boolean
    readonly error: Failure | null
  }
) =>
  h.div.class('goal-change').children(
    goal.followed === null
      ? h.h3('Choisir une méthode')
      : h.p
          .class('dose-text')
          .children(
            'Tu peux choisir une nouvelle méthode. Les essais précédents restent dans ton historique.'
          ),
    h.div.class('ask').children(
      h.button
        .attr('type', 'button')
        .class('primary')
        .disabled(!props.assistant || props.asking || props.pending)
        .on('click', GoalCardMessage.ClickedPropose())
        .children(props.asking ? 'Claude cherche…' : 'Proposer trois méthodes'),
      AskNote(h, {
        assistant: props.assistant,
        leaves: leavesOf(props.about),
        without: WITHOUT,
      }),
      ErrorAt(h, props.error, 'ask'),
      props.plans !== null && Plans(h, props.plans, props.pending || props.asking),
      ErrorAt(h, props.error, 'plans')
    ),
    h.button
      .ref(Write)
      .attr('type', 'button')
      .class('secondary')
      .on('click', GoalCardMessage.OpenedForm({ form: FormJson.Method() }))
      .children(Icon(h, 'notebook-pen', 18), 'Écrire ma méthode'),
    goal.tried.length > 0 && TriedMethods(h, goal.tried, props.today)
  )

const End = (h: H, pending: boolean, error: Failure | null) => {
  const button = (to: 'dropped' | 'reached', words: string) =>
    h.button
      .attr('type', 'button')
      .class('secondary')
      .disabled(pending)
      .on('click', GoalCardMessage.ClickedEnd({ to }))
      .children(words)
  return Fold(h, { icon: 'circle-check', words: 'Terminer' }, [
    h.p
      .class('dose-text')
      .children(
        'Tu retrouveras cet objectif et son suivi en bas de la page. Tu pourras le rouvrir.'
      ),
    h.div
      .class('dose-controls')
      .children(button('reached', 'Atteint'), button('dropped', 'Abandonner')),
    ErrorAt(h, error, 'end'),
  ])
}

const GoalCardNoDeps = Html.component({
  name: 'GoalCard',
  props: Schema.Struct({
    goal: Json<GoalView>(),
    // When it was read, epoch ms
    at: Schema.Finite,
    today: Schema.String,
    metrics: Json<ReadonlyArray<Metric>>(),
    assistant: Schema.Boolean,
    about: Schema.Boolean,
    // The one under way, when it puts this goal in front
    season: Json<SeasonTag | null>(),
    // For its milestones (path.ts)
    asked: Schema.Boolean,
    progression: Schema.Boolean,
  }),
  model: Schema.Struct({
    // The way on chosen, null until then: the verdict's own
    mode: Schema.NullOr(ModeJson),
    // The method's fold as the user left it, null until then: open when something is to decide
    report: Schema.NullOr(Schema.Boolean),
    // The form in place of the card's parts
    form: Schema.NullOr(FormJson),
    // What was just written, said under the title
    notice: Schema.NullOr(Schema.String),
    // The three plans Claude proposed, never saved: taken, or asked again
    plans: Schema.NullOr(Schema.Array(PlanJson)),
    asking: Schema.Boolean,
    pending: Schema.Boolean,
    // One failure at a time, said where it happened
    error: Schema.NullOr(Schema.Struct({ at: PlaceJson, message: Schema.String })),
  }),
  message: GoalCardMessage,
  // Back never brings a call in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false, asking: false, notice: null }),
}).make({
  init: () => ({
    mode: null,
    report: null,
    form: null,
    notice: null,
    plans: null,
    asking: false,
    pending: false,
    error: null,
  }),
  update: ($, message) => {
    const { goal } = $.props
    const { id } = goal
    const { asking, form } = $.model
    const failed = (at: Place) => (error: { readonly _tag: string; readonly message: string }) =>
      GoalCardMessage.FailedWrite({ at, reason: failureOf(error) })
    // One write at a time. While Claude is asked, the plans it answers stay as they are
    const busy = $.model.pending
    const holding = $.evolve({ pending: true, error: null, notice: null })
    const decided = modeOf(goal.followed?.verdict ?? null) !== 'keep'
    return GoalCardMessage.match(message, {
      // The browser says it too when the fold is drawn open: only a change of the user's is kept
      ToggledReport: ({ open }) =>
        open === ($.model.report ?? decided) ? $.model : $.evolve({ report: open }),
      ChoseMode: ({ mode }) => $.evolve({ mode }),
      OpenedForm: (opened) =>
        $.evolve({ form: opened.form, notice: null, error: null }).run(focusTitle),
      ClosedForm: () => (form === null ? $.model : $.evolve({ form: null }).run(focusOpener(form))),
      // Its method written again, the verdict says what to do with it
      SavedForm: () =>
        form === null
          ? $.model
          : $.evolve({
              form: null,
              notice: savedWords(form),
              ...(form._tag === 'Goal' ? {} : { mode: null, report: null, plans: null }),
            }).run(focusNotice),
      ClickedStep: () => {
        const stepped = steppedOf(goal)
        return busy || stepped === null
          ? $.model
          : holding.run(
              AdaptAction.make({ id, action: stepped.id, to: stepped.to }).pipe(
                Command.match({
                  onSuccess: () => GoalCardMessage.SucceededStep({ target: stepped.target }),
                  onFailure: failed('step'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
      },
      SucceededStep: ({ target }) =>
        $.evolve({
          pending: false,
          notice: `Nouvelle cible à partir d’aujourd’hui, ${target}.`,
        }).run(...(form === null ? [focusNotice] : [])),
      ClickedPropose: () =>
        asking || busy
          ? $.model
          : $.evolve({ asking: true, error: null }).run(
              ProposePlans.make({ id, about: $.props.about }).pipe(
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
      SucceededStartMethod: () =>
        $.evolve({ pending: false, plans: null, mode: null, report: null, notice: NEW_METHOD }).run(
          ...(form === null ? [focusNotice] : [])
        ),
      // Said where it was chosen, in the method's fold: it stays open, whatever the verdict becomes
      AppliedVariant: () => $.evolve({ report: true, mode: null, plans: null, notice: null }),
      ClickedEnd: ({ to }) =>
        busy
          ? $.model
          : holding.run(
              SetGoalState.make({ id, to }).pipe(
                Command.match({
                  onSuccess: () => GoalCardMessage.SucceededSetGoalState(),
                  onFailure: failed('end'),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      SucceededSetGoalState: () => $.evolve({ pending: false }),
      FailedWrite: ({ at, reason }) => $.evolve({ pending: false, error: { at, message: reason } }),
    })
  },
  view: (h, model) => {
    const { goal, at, today, metrics, assistant, about, season, asked, progression } = h.props
    const { pending, error, notice } = model
    const { followed, measure } = goal
    const verdict = followed?.verdict ?? null
    const rows = followed?.adherence.actions ?? []
    const actions = Arr.map(rows, (row) => row.action)
    const mode = model.mode ?? modeOf(verdict)
    const change = Change(h, goal, {
      today,
      assistant,
      about,
      plans: model.plans,
      asking: model.asking,
      pending,
      error,
    })
    const closes = {
      Closed: () => GoalCardMessage.ClosedForm(),
      Saved: () => GoalCardMessage.SavedForm(),
    }
    const formed = () => {
      if (model.form === null) {
        return null
      }
      return FormJson.match(model.form, {
        Goal: () => ({
          title: 'Modifier l’objectif',
          fields: GoalForm(h, { key: 'goal', props: { goal }, onEmit: closes }),
        }),
        Action: ({ action: id }) =>
          Option.match(
            Arr.findFirst(actions, (one) => one.id === id),
            {
              // Its method was changed from elsewhere meanwhile
              onNone: () => null,
              onSome: (action) => ({
                title: 'Modifier l’action',
                fields: ActionForm(h, {
                  key: `action ${id}`,
                  props: { goal: goal.id, action, metrics },
                  onEmit: closes,
                }),
              }),
            }
          ),
        Method: () => ({
          title: 'Écrire ma méthode',
          fields: HandPlan(h, {
            key: 'method',
            props: { goal: goal.id, metrics },
            onEmit: closes,
          }),
        }),
      })
    }
    const form = formed()
    const advice = adviceOf(goal)
    const month = followed === null ? '–' : percentWords(followed.adherence.month)
    return h.article.class('card goal-story').children(
      goal.by !== null && h.p.class('kicker').children(byWords(goal.by, today)),
      h.h2(goal.title),
      goal.why !== null && h.p.class('sub').children(whyWords(goal.why)),
      season !== null && InSeason(h, season),
      notice !== null &&
        h.p.ref(Notice).key('notice').class('dose-hint').attr('tabindex', '-1').children(notice),
      form !== null &&
        h.div
          .key('form')
          .class('dose-box dose-whole')
          .children(h.h3.ref(Title).attr('tabindex', '-1').children(form.title), form.fields),
      // It keeps its folds while a form is in its place
      h.div
        .key('whole')
        .class('dose-box dose-whole')
        .attr('hidden', form === null ? undefined : '')
        .children(
          Arr.map(rows, (row) =>
            ActionBlock(h, {
              goal: goal.id,
              row,
              at,
              today,
              nudge: followed?.nudge ?? null,
              step:
                advice?.action === row.action.id
                  ? {
                      advice,
                      message: GoalCardMessage.ClickedStep(),
                      pending,
                      error: error?.at === 'step' ? error.message : null,
                    }
                  : null,
            })
          ),
          followed?.nudge?.kind === 'comeback' &&
            FoundAgain(h, followed.nudge.comeback, actions, today),
          followed === null && change,
          measure !== null && MeasureFold(h, { props: { goal: goal.id, measure, today } }),
          followed !== null &&
            verdict !== null &&
            h.details
              .key('report')
              .class('dose-fold dose-report')
              .open(model.report ?? modeOf(verdict) !== 'keep')
              .on('toggle', ({ open }) => GoalCardMessage.ToggledReport({ open }))
              .children(
                h.summary(
                  Icon(h, 'history', 18),
                  month === '–' ? 'Ma méthode' : `Ma méthode · ${month} % sur 28 jours`
                ),
                h.div.class('dose-inside').children(
                  Held(h, goal, followed, today),
                  VerdictBlock(h, verdict, mode, actions),
                  mode === 'change' && change,
                  // Its key: « Changer »’s block comes and goes just before it
                  h.div
                    .key('more')
                    .class('coach-more')
                    .children(
                      FormsFold(h, { forms: followed.forms, actions, today }),
                      Variants(h, {
                        props: { goal: goal.id, actions, assistant, about },
                        onEmit: { Applied: () => GoalCardMessage.AppliedVariant() },
                      })
                    )
                )
              ),
          Path(h, { props: { goal, today, asked, progression } }),
          Fold(h, { icon: 'pencil', words: 'Modifier l’objectif' }, [
            h.button
              .ref(Settings)
              .attr('type', 'button')
              .class('secondary')
              .on('click', GoalCardMessage.OpenedForm({ form: FormJson.Goal() }))
              .children('Ouvrir les réglages'),
          ]),
          End(h, pending, error)
        )
    )
  },
})

export const GoalCard = GoalCardNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(AdaptAction.layer, ProposePlans.layer, StartMethod.layer, SetGoalState.layer)
  )
)
