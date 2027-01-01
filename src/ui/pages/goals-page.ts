import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Head, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { GoalsView } from '../../api/views.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import { unbroken } from '../../format.ts'
import type { GoalView } from '../../goals/plans.ts'
import { SetGoalState } from '../goals/commands.ts'
import { NewGoal } from '../goals/goal-form.ts'
import { GoalSlot } from '../goals/goal-slot.ts'
import { closedWords, goalsLead, monthWords, shortWords, triedWords } from '../goals/words.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { AppRoute } from '../routes.ts'
import type { ScreenSaid } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

// The life goals, list and detail: from 1024px the open goals listed beside the one shown, on a
// phone every goal's story one under the other. Then a new goal, as a conversation, and the closed
// ones folded at the end. The goals part's.

const TITLE = 'Objectifs'
const NEW = 'new'

const GoalsPageMessage = UiSchema.TaggedEnum({
  ClickedGoal: { id: Schema.String },
  CreatedGoal: { id: InstantSchema },
  ClickedReopen: { id: InstantSchema },
  SucceededSetGoalState: {},
  FailedSetGoalState: { reason: Schema.String },
})

type H = Html.H<typeof GoalsPageMessage.Type>

// The goal the address names, by itself or by its milestones, then open
interface Asked {
  readonly goal?: string | undefined
  readonly milestones?: string | undefined
  readonly said?: ScreenSaid | undefined
}

// The screen of a goal, null when it can have none
const screenIn = ({ screens }: GoalsView, goal: string) =>
  screens.kind === 'lost'
    ? null
    : Option.getOrNull(Arr.findFirst(screens.screens, (one) => one.goal === goal))

// The goal shown beside the list: the one chosen, or asked by the address, while it is open, else the
// first, else a new one
const shownOf = (open: ReadonlyArray<GoalView>, selected: string | null) =>
  selected === NEW || Arr.some(open, (goal) => goal.id === selected)
    ? (selected ?? NEW)
    : Option.match(Arr.head(open), { onNone: () => NEW, onSome: (goal) => goal.id })

// A row of the list: the goal and how it goes, in a word beside its dot
const ListRow = (h: H, goal: GoalView, shown: string) => {
  const state = shortWords(goal)
  return h.li.key(goal.id).children(
    h.button
      .attrs({ type: 'button', 'aria-current': goal.id === shown ? 'true' : undefined })
      .on('click', GoalsPageMessage.ClickedGoal({ id: goal.id }))
      .children(h.span(goal.title), h.span.class('status', state.tone).children(state.word))
  )
}

const List = (h: H, open: ReadonlyArray<GoalView>, shown: string) =>
  h.nav
    .class('goal-list')
    .attr('aria-label', 'Tes objectifs')
    .children(
      h.ul(
        Arr.map(open, (goal) => ListRow(h, goal, shown)),
        h.li.key(NEW).children(
          h.button
            .attrs({ type: 'button', 'aria-current': shown === NEW ? 'true' : undefined })
            .class('goal-list-new')
            .on('click', GoalsPageMessage.ClickedGoal({ id: NEW }))
            .children(Icon(h, 'plus', 20), 'Un nouvel objectif')
        )
      )
    )

// A closed goal: its day, its methods as they ended, « Rouvrir »
const ClosedRow = (h: H, goal: GoalView, today: string, pending: boolean) => {
  const { followed, state } = goal
  return h.li.key(goal.id).children(
    h.div.class('line-main').children(
      goal.title,
      state.kind !== 'open' && h.small(closedWords(state, today)),
      followed !== null && h.small(`${followed.name} : ${monthWords(followed.adherence.month)}`),
      Arr.map(goal.tried, (tried) => h.small(`${tried.name} : ${triedWords(tried, today)}`))
    ),
    h.div.class('line-side').children(
      h.button
        .attr('type', 'button')
        .class('secondary small')
        .disabled(pending)
        .on('click', GoalsPageMessage.ClickedReopen({ id: goal.id }))
        .children('Rouvrir')
    )
  )
}

const Loaded = (
  h: H,
  view: GoalsView,
  model: {
    readonly pending: boolean
    readonly error: string | null
    readonly selected: string | null
  },
  { goal, milestones, said }: Asked
) => {
  const open = Arr.filter(view.goals, (goal) => goal.state.kind === 'open')
  const closed = Arr.filter(view.goals, (goal) => goal.state.kind !== 'open')
  const shown = shownOf(open, model.selected ?? milestones ?? goal ?? null)
  return [
    h.header
      .key('head')
      .class('page-head goals-head')
      .children(
        h.div(
          h.h1(TITLE),
          h.p
            .class('lead')
            .children(
              unbroken(
                goalsLead(open, view.today) ??
                  'Aucun objectif en cours. Dis ce que tu veux changer, Claude te propose trois méthodes et tu en prends une.'
              )
            )
        ),
        h.a
          .class('game-link')
          .attr('href', AppRoute.Guided.href())
          .children(Icon(h, 'wind', 18), 'Respirer')
      ),
    h.div
      .key('goals')
      .class('goals-layout', open.length === 0 && 'alone')
      .children(
        open.length > 0 && List(h, open, shown),
        h.div.class('goal-detail').children(
          Arr.map(open, (one) =>
            GoalSlot(h, {
              key: one.id,
              props: {
                goal: one,
                screen: screenIn(view, one.id),
                view,
                on: one.id === shown,
                named: one.id === goal,
                asked: one.id === milestones,
                said: one.id === goal ? (said ?? null) : null,
              },
            })
          ),
          h.div
            .key(NEW)
            .class('goal-slot', shown === NEW && 'on')
            .children(
              NewGoal(h, {
                props: { started: shown === NEW },
                onEmit: { Created: ({ id }) => GoalsPageMessage.CreatedGoal({ id }) },
              })
            )
        ),
        closed.length > 0 &&
          h.details
            .class('goal-closed')
            .children(
              h.summary(`Terminés (${closed.length})`),
              h.ul
                .class('lines')
                .children(Arr.map(closed, (goal) => ClosedRow(h, goal, view.today, model.pending)))
            )
      ),
    view.screens.kind === 'lost' &&
      h.p.key('lost').class('dose-text').children(view.screens.reason),
    model.error !== null &&
      h.p.key('error').class('error').attr('role', 'alert').children(model.error),
  ]
}

export const GoalsPage = Html.component({
  name: 'GoalsPage',
  props: Schema.Struct({ route: AppRoute.subset(['Goals']) }),
  model: Schema.Struct({
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    // The goal shown beside the list, or « new »; null until one is chosen
    selected: Schema.NullOr(Schema.String),
  }),
  message: GoalsPageMessage,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null, selected: null }),
  update: {
    ClickedGoal: ($, { id }) => $.evolve({ selected: id }),
    CreatedGoal: ($, { id }) => $.evolve({ selected: id }),
    ClickedReopen: ($, { id }) =>
      $.model.pending
        ? $.model
        : $.evolve({ pending: true, error: null }).run(
            SetGoalState.make({ id, to: 'open' }).pipe(
              Command.match({
                onSuccess: () => GoalsPageMessage.SucceededSetGoalState(),
                onFailure: (error) =>
                  GoalsPageMessage.FailedSetGoalState({ reason: failureOf(error) }),
              }),
              Command.afterRefetch(REFETCH_BUDGET)
            )
          ),
    SucceededSetGoalState: ($) => $.evolve({ pending: false }),
    FailedSetGoalState: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  head: () => [Head.title(TITLE)],
  // The heading is the view's, with its sentence: before the first read, the title alone
  view: (h, model) =>
    h.main.children(
      Option.isNone(AsyncResult.value(h.queries.goals)) && TitleAlone(h, TITLE),
      lastRead(h, h.queries.goals, 'Les objectifs ne se chargent pas.', (value) =>
        Loaded(h, value, model, h.props.route.search)
      )
    ),
})
