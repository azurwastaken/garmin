import { Array as Arr, Layer, Schema } from 'effect'
import { Command, Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { plural } from '../../format.ts'
import { ErrorLine, held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead } from '../last-read.ts'
import { GoTo, Leave } from '../leave.ts'
import { GetStrength } from '../queries/get-strength.ts'
import { AppRoute } from '../routes.ts'
import { failureOf } from '../rpc.ts'
import { Back, PageHead } from '../strength/gym-parts.ts'
import { SaveWeekly } from '../strength/save-weekly.ts'

// The one thing of the programme chosen here, its sessions a week; the rest is agreed with Claude.
// Saved, the page gives its place in the history to /renfo, which says so.

const TITLE = 'Ton programme'
const COUNTS = Arr.range(1, 6)

const WeeklyStage = UiSchema.TaggedEnum({
  // null: the programme's own
  Choosing: { sessions: Schema.NullOr(Schema.Int), refused: Schema.NullOr(Schema.String) },
  Saving: { sessions: Schema.Int },
})
const untouched = WeeklyStage.Choosing({ sessions: null, refused: null })

const WeeklyPageMessage = UiSchema.TaggedEnum({
  SelectedSessions: { sessions: Schema.Int },
  SubmittedSessions: { sessions: Schema.Int },
  SucceededSaveWeekly: {},
  FailedSaveWeekly: { reason: Schema.String },
  ClickedCancel: {},
})

const StrengthWeeklyPageNoDeps = Html.component({
  name: 'StrengthWeeklyPage',
  props: Schema.Struct({ route: AppRoute.subset(['StrengthWeekly']) }),
  model: Schema.Struct({ stage: WeeklyStage }),
  message: WeeklyPageMessage,
  queries: { strength: { query: GetStrength, args: () => ({ variant: 'gym' as const }) } },
  // Back finds the form as the programme is
  restore: false,
}).make({
  init: () => ({ stage: untouched }),
  update: ($, message) => {
    const { route } = $.props
    const { stage } = $.model
    return WeeklyPageMessage.match(message, {
      SelectedSessions: ({ sessions }) =>
        $.evolve({ stage: WeeklyStage.Choosing({ sessions, refused: null }) }),
      SubmittedSessions: ({ sessions }) =>
        stage._tag === 'Saving'
          ? $.model
          : $.evolve({ stage: WeeklyStage.Saving({ sessions }) }).run(
              SaveWeekly.make({ sessions }).pipe(
                Command.match({
                  onSuccess: () => WeeklyPageMessage.SucceededSaveWeekly(),
                  onFailure: (error) =>
                    WeeklyPageMessage.FailedSaveWeekly({ reason: failureOf(error) }),
                })
              )
            ),
      SucceededSaveWeekly: () =>
        $.evolve({ stage: untouched }).run(
          GoTo.make({
            from: route,
            to: AppRoute.Strength.href({ search: { said: 'program' } }),
            replace: true,
          }).pipe(Command.asNoop)
        ),
      FailedSaveWeekly: ({ reason }) =>
        $.evolve({ stage: WeeklyStage.Choosing({ sessions: stage.sessions, refused: reason }) }),
      ClickedCancel: () =>
        stage._tag === 'Saving'
          ? $.model
          : $.run(Leave.make({ from: route, to: AppRoute.Strength.href() }).pipe(Command.asNoop)),
    })
  },
  head: () => [Head.title(TITLE)],
  view: (h, { stage }) => {
    const pending = stage._tag === 'Saving'
    return h.main.children(
      PageHead(h, { title: TITLE, lead: 'Renfo · Cette semaine' }),
      lastRead(h, h.queries.strength, 'Le programme ne se charge pas.', ({ program }) => {
        const sessions = stage.sessions ?? program.sessions_per_week
        return [
          h.section
            .key('form')
            .class('card gym-slim')
            .children(
              h.form
                .class('gym-card')
                .on('submit', WeeklyPageMessage.SubmittedSessions({ sessions }))
                .children(
                  h.label.class('dose-field').children(
                    'Séances par semaine',
                    h.select
                      .value(String(sessions))
                      .disabled(pending)
                      .on('change', ({ value }) =>
                        WeeklyPageMessage.SelectedSessions({ sessions: Number(value) })
                      )
                      .children(
                        Arr.map(COUNTS, (count) =>
                          h.option
                            .key(String(count))
                            .attr('value', String(count))
                            .children(plural(count, 'séance'))
                        )
                      )
                  ),
                  h.p
                    .class('sub')
                    .children('Choisis le nombre de séances à répartir sur la semaine.'),
                  ErrorLine(h, stage._tag === 'Choosing' ? stage.refused : null),
                  h.div.class('gym-actions').children(
                    h.button
                      .attrs({ type: 'submit', 'aria-disabled': held(pending) })
                      .class('primary small')
                      .children(Icon(h, 'check', 18), 'Enregistrer'),
                    Back(h, 'Annuler', WeeklyPageMessage.ClickedCancel(), pending)
                  )
                )
            ),
        ]
      })
    )
  },
})

export const StrengthWeeklyPage = StrengthWeeklyPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(SaveWeekly.layer, Leave.layer, GoTo.layer))
)
