import { Array as Arr, Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { GoalsView } from '../../api/views.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { ActionAdherence } from '../../goals/adherence.ts'
import type { GoalView } from '../../goals/plans.ts'
import { GetGoals } from '../queries/get-goals.ts'
import { AppRoute } from '../routes.ts'
import { failureOf } from '../rpc.ts'

import { REFETCH_BUDGET, TickAction } from './commands.ts'
import { Side } from './goal-card.ts'
import { rateWords } from './words.ts'

// The home page's « Tes actions du jour », while the goals part is on: each open goal's actions,
// one tap to tick today's (those read from the data have no button, and say what the data say
// today), and one line when a method is to adapt or to change.

const GoalsHomeMessage = UiSchema.TaggedEnum({
  ClickedTick: { goal: InstantSchema, action: InstantSchema, done: Schema.Boolean },
  SucceededTickAction: {},
  FailedTickAction: { reason: Schema.String },
})

type H = Html.H<typeof GoalsHomeMessage.Type>

interface Row {
  readonly goal: GoalView['id']
  readonly row: ActionAdherence
}

const rowsOf = (open: ReadonlyArray<GoalView>): ReadonlyArray<Row> =>
  Arr.flatMap(open, (goal) =>
    Arr.map(goal.followed?.adherence.actions ?? [], (row) => ({ goal: goal.id, row }))
  )

const keptToday = (row: ActionAdherence) =>
  Option.exists(Arr.last(row.days), (day) => day.state === 'kept')

const Line = (h: H, { goal, row }: Row, pending: boolean) => {
  const rate = rateWords(row.week)
  const kept = keptToday(row)
  return h.li.key(row.action.id).children(
    row.action.check === null &&
      h.button
        .attrs({
          type: 'button',
          'aria-pressed': `${kept}`,
          'aria-label': `Fait aujourd’hui : ${row.action.text}`,
        })
        .class('tick')
        .disabled(pending)
        .on('click', GoalsHomeMessage.ClickedTick({ goal, action: row.action.id, done: !kept })),
    h.div
      .class('line-main')
      .children(
        row.action.text,
        h.small(rate === null ? row.action.cue : `${row.action.cue}. ${rate} en 7 jours`)
      ),
    // What the data say today, as on its card; the rate is said already under it
    row.action.check !== null && row.now !== null && Side(h, row)
  )
}

// One line for the methods to revisit
const Revisit = (h: H, open: ReadonlyArray<GoalView>) => {
  const verdicts = Arr.filter(
    Arr.map(open, (goal) => goal.followed?.verdict?.kind),
    (kind) => kind === 'adapt' || kind === 'change'
  )
  if (verdicts.length === 0) {
    return null
  }
  const [first] = verdicts
  let said = `${verdicts.length} méthodes sont à revoir.`
  if (verdicts.length === 1) {
    said = first === 'change' ? 'Une méthode est à changer.' : 'Une méthode est à adapter.'
  }
  return h.p
    .class('status wait')
    .children(said, ' ', h.a.attr('href', AppRoute.Goals.href()).children('voir →'))
}

const Loaded = (h: H, view: GoalsView, model: { pending: boolean; error: string | null }) => {
  const open = Arr.filter(view.goals, (goal) => goal.state.kind === 'open')
  const rows = rowsOf(open)
  return [
    rows.length === 0
      ? h.p
          .class('note')
          .children(
            'Aucune action en cours. ',
            h.a.attr('href', AppRoute.Goals.href()).children('tes objectifs →')
          )
      : h.ul.class('lines things').children(Arr.map(rows, (row) => Line(h, row, model.pending))),
    Revisit(h, open),
    model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error),
  ]
}

const GoalsHomeNoDeps = Html.component({
  name: 'GoalsHome',
  model: Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: GoalsHomeMessage,
  queries: { goals: { query: GetGoals, args: () => ({}) } },
  restore: (model) => UiStruct.evolve(model, { pending: false }),
}).make({
  init: () => ({ pending: false, error: null }),
  update: {
    ClickedTick: ($, { goal, action, done }) => {
      const { goals } = $.queries
      if ($.model.pending || !AsyncResult.isSuccess(goals)) {
        return $.model
      }
      return $.evolve({ pending: true, error: null }).run(
        TickAction.make({ id: goal, action, day: goals.value.today, done }).pipe(
          Command.match({
            onSuccess: () => GoalsHomeMessage.SucceededTickAction(),
            onFailure: (error) => GoalsHomeMessage.FailedTickAction({ reason: failureOf(error) }),
          }),
          Command.afterRefetch(REFETCH_BUDGET)
        )
      )
    },
    SucceededTickAction: ($) => $.evolve({ pending: false }),
    FailedTickAction: ($, { reason }) => $.evolve({ pending: false, error: reason }),
  },
  view: (h, model) =>
    h.section.class('card goals-home').children(
      h.h2('Tes actions du jour'),
      AsyncResult.match(h.queries.goals, {
        onInitial: () => h.p.class('muted').children('Chargement…'),
        onFailure: () => h.p.attr('role', 'alert').children('Tes actions ne se chargent pas.'),
        onSuccess: ({ value }) => Loaded(h, value, model),
      })
    ),
})

export const GoalsHome = GoalsHomeNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetGoals.layer, TickAction.layer))
)
