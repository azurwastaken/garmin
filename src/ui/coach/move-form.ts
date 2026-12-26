import { Array as Arr, Schema, String as Str, pipe } from 'effect'
import { Command, Component, UiRpc, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import { longDay, sessionName } from '../../format.ts'
import { StatusDay } from '../../morning/status.ts'
import { GarminTag } from '../queries/tags.ts'
import { Api, failureOf } from '../rpc.ts'

// « Déplacer » under a session still to come on the week's page: a day of this week or the next,
// then a confirmation that says the watch's calendar changes, and only then the move (MoveWorkout,
// the MCP's move_workout). Its refusals show beside it; the week is read again once it moved.

export class MoveWorkout extends UiRpc.CommandService<MoveWorkout>()('coach/MoveWorkout', {
  group: WebRpcs,
  client: Api,
  tag: 'MoveWorkout',
  invalidates: () => [GarminTag],
}) {}

const MoveFormMessage = UiSchema.TaggedEnum({
  PickedDay: { to: Schema.String },
  AskedMove: {},
  Confirmed: {},
  Cancelled: {},
  SucceededMove: {},
  FailedMove: { reason: Schema.String },
})

// A move holds the form until the week is read again, no longer than this
const REFETCH_BUDGET = '10 seconds'

// The server's own words when it refused. No answer is no refusal: Garmin may have moved it
const reasonOf = (error: Parameters<typeof failureOf>[0]) =>
  error._tag === 'Refused'
    ? error.message
    : `${failureOf(error)} Regarde la semaine avant de recommencer, la séance a pu bouger.`

// jeudi 24
const dayName = (day: string) => pipe(longDay(day), Str.split(' '), Arr.take(2), Arr.join(' '))

const MoveFormNoDeps = Html.component({
  name: 'MoveForm',
  props: Schema.Struct({
    // The calendar entry, as the week shows it
    schedule: Schema.Int,
    name: Schema.String,
    from: StatusDay,
    // The days it can go to, its own aside
    days: Schema.Array(StatusDay),
  }),
  model: Schema.Struct({
    // The day picked; empty: the first one offered
    to: Schema.String,
    confirming: Schema.Boolean,
    pending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: MoveFormMessage,
  // Back never brings a move in flight with it
  restore: (model) => UiStruct.evolve(model, { pending: false, confirming: false }),
}).make({
  init: () => ({ to: '', confirming: false, pending: false, error: null }),
  update: ($, message) => {
    const to = $.model.to === '' ? ($.props.days[0] ?? '') : $.model.to
    return MoveFormMessage.match(message, {
      PickedDay: ({ to: picked }) => $.evolve({ to: picked, confirming: false, error: null }),
      AskedMove: () => $.evolve({ to, confirming: true, error: null }),
      Cancelled: () => $.evolve({ confirming: false }),
      // One move at a time: a double tap never moves twice
      Confirmed: () =>
        $.model.pending
          ? $.model
          : $.evolve({ pending: true, error: null }).run(
              MoveWorkout.make({
                schedule_id: $.props.schedule,
                name: $.props.name,
                from: $.props.from,
                to,
              }).pipe(
                Command.match({
                  onSuccess: () => MoveFormMessage.SucceededMove(),
                  onFailure: (error) => MoveFormMessage.FailedMove({ reason: reasonOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      SucceededMove: () => $.evolve({ pending: false, confirming: false }),
      FailedMove: ({ reason }) => $.evolve({ pending: false, confirming: false, error: reason }),
    })
  },
  view: (h, model) => {
    const { days } = h.props
    // The name as the page writes it; the move names the calendar entry by its own
    const name = sessionName(h.props.name)
    const to = model.to === '' ? (days[0] ?? '') : model.to
    return h.details.class('move').children(
      h.summary.attr('aria-label', `Déplacer « ${name} »`).children('Déplacer'),
      // Floats over the strip of days, in its row on a phone
      h.div.class('move-panel').children(
        model.confirming
          ? h.div
              .attr('role', 'group')
              .attr('aria-label', 'Confirmer le déplacement')
              .children(
                h.p
                  .class('note')
                  .children(
                    `« ${name} » passe au ${longDay(to)}. Ça change le calendrier de ta montre, elle le reçoit à sa prochaine synchro.`
                  ),
                h.div.class('row').children(
                  h.button
                    .attr('type', 'button')
                    .class('primary')
                    .disabled(model.pending)
                    .on('click', MoveFormMessage.Confirmed())
                    .children(model.pending ? 'Déplacement…' : 'Confirmer'),
                  h.button
                    .attr('type', 'button')
                    .class('secondary')
                    .disabled(model.pending)
                    .on('click', MoveFormMessage.Cancelled())
                    .children('Annuler')
                )
              )
          : h.form
              .class('stack')
              .on('submit', MoveFormMessage.AskedMove())
              .children(
                h.label(
                  'Nouveau jour',
                  h.select
                    .attr('name', 'to')
                    .value(to)
                    .on('change', ({ value }) => MoveFormMessage.PickedDay({ to: value }))
                    .children(
                      Arr.map(days, (day) =>
                        h.option.key(day).attr('value', day).children(longDay(day))
                      )
                    )
                ),
                h.button
                  .attr('type', 'submit')
                  .class('secondary')
                  .disabled(to === '')
                  .children(to === '' ? 'Déplacer' : `Déplacer au ${dayName(to)}`)
              ),
        model.error !== null && h.p.class('error').attr('role', 'alert').children(model.error)
      )
    )
  },
})

export const MoveForm = MoveFormNoDeps.pipe(Component.provide(MoveWorkout.layer))
