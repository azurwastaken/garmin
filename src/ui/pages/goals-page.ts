import { Array as Arr, Layer, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { GoalsView } from '../../api/views.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { GoalView } from '../../goals/plans.ts'
import { REFETCH_BUDGET, SetGoalState } from '../goals/commands.ts'
import { GoalCard } from '../goals/goal-card.ts'
import { NewGoal } from '../goals/goal-form.ts'
import { closedWords, percentWords, triedWords } from '../goals/words.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { failureOf } from '../rpc.ts'

// The life goals: each open one with its method, its adherence and what to do next, a new goal,
// and the closed ones folded at the end. The goals part's.

const GoalsPageMessage = UiSchema.TaggedEnum({
  ClickedReopen: { id: InstantSchema },
  SucceededSetGoalState: {},
  FailedSetGoalState: { reason: Schema.String },
})

type H = Html.H<typeof GoalsPageMessage.Type>

// A closed goal: its day, its methods as they ended, « Rouvrir »
const ClosedRow = (h: H, goal: GoalView, today: string, pending: boolean) => {
  const { followed, state } = goal
  return h.li.key(goal.id).children(
    h.div.class('line-main').children(
      goal.title,
      state.kind !== 'open' && h.small(closedWords(state, today)),
      followed !== null &&
        h.small(
          `${followed.name} : ${percentWords(followed.adherence.month)} % sur ses 28 derniers jours.`
        ),
      Arr.map(goal.tried, (tried) => h.small(`${tried.name} : ${triedWords(tried, today)}`))
    ),
    h.div.class('line-side').children(
      h.button
        .attr('type', 'button')
        .class('secondary')
        .disabled(pending)
        .on('click', GoalsPageMessage.ClickedReopen({ id: goal.id }))
        .children('Rouvrir')
    )
  )
}

const Loaded = (h: H, view: GoalsView, model: { pending: boolean; error: string | null }) => {
  const open = Arr.filter(view.goals, (goal) => goal.state.kind === 'open')
  const closed = Arr.filter(view.goals, (goal) => goal.state.kind !== 'open')
  return [
    open.length === 0 &&
      h.p
        .class('note')
        .children(
          'Aucun objectif en cours. Écris ce que tu veux changer : Claude te propose trois méthodes, tu en prends une.'
        ),
    ...Arr.map(open, (goal) =>
      GoalCard(h, {
        key: goal.id,
        props: { goal, today: view.today, metrics: view.metrics, assistant: view.assistant },
      })
    ),
    NewGoal(h, {}),
    closed.length > 0 &&
      h.details.children(
        h.summary(`Terminés (${closed.length})`),
        h.ul
          .class('lines')
          .children(Arr.map(closed, (goal) => ClosedRow(h, goal, view.today, model.pending)))
      ),
    model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error),
  ]
}

const GoalsPageNoDeps = Html.component({
  name: 'GoalsPage',
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: GoalsPageMessage,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: {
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
  head: () => [Head.title('Objectifs')],
  view: (h, model) =>
    h.main.children(
      h.h1('Objectifs'),
      h.p
        .class('sub')
        .children('Ce que tu veux changer. Une méthode à la fois, et ce que disent les faits.'),
      AsyncResult.match(h.queries.goals, {
        onInitial: () => h.p.class('muted').children('Chargement…'),
        onFailure: () => h.p.attr('role', 'alert').children('Les objectifs ne se chargent pas.'),
        onSuccess: ({ value }) => Loaded(h, value, model),
      })
    ),
})

export const GoalsPage = GoalsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetGoals.layer, SetGoalState.layer))
)
