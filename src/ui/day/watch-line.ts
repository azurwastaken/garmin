import { DateTime, Layer, Option, Schedule, Schema, Stream } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Subscription, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { DayView } from '../../day/day.ts'
import { addDays, parisWall } from '../../days.ts'
import { shortDate } from '../../format.ts'
import { FOLLOWS_EVERY, FollowSync, SyncNow } from '../garmin/sync.ts'
import { GetDay } from '../queries/get-day.ts'
import { failureOf } from '../rpc.ts'

// The foot of the home page: when the watch was last read, and a tap to read it again (just back
// from a run, its session is there without waiting for the hour).

const WatchMessage = UiSchema.TaggedEnum({
  ClickedRead: {},
  SucceededRead: {},
  FailedRead: { reason: Schema.String },
  TickedFollow: {},
})

// « à 12:31 », « hier à 22:10 », « le 24 décembre »
export const readSaid = (last: string, today: string) =>
  Option.match(DateTime.make(last), {
    onNone: () => '',
    onSome: (at) => {
      const { day, clock } = parisWall(DateTime.toEpochMillis(at))
      if (day === today) {
        return `à ${clock}`
      }
      return day === addDays(today, -1) ? `hier à ${clock}` : `le ${shortDate(day)}`
    },
  })

const dayOf = (result: AsyncResult.AsyncResult<DayView, unknown>) =>
  Option.getOrUndefined(AsyncResult.value(result))

const said = (day: DayView | undefined, reading: boolean) => {
  if (reading) {
    return 'Je lis ta montre…'
  }
  const last = day?.garmin.last_ok ?? null
  return last === null || day === undefined
    ? 'Ta montre n’a pas encore été lue.'
    : `Montre lue ${readSaid(last, day.today)}`
}

const WatchLineNoDeps = Html.component({
  name: 'WatchLine',
  model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
  message: WatchMessage,
  queries: { day: { query: GetDay, args: () => ({}) } },
  restore: () => ({ error: null }),
}).make({
  init: () => ({ error: null }),
  update: {
    ClickedRead: ($) =>
      $.evolve({ error: null }).run(
        SyncNow.make().pipe(
          Command.match({
            onSuccess: () => WatchMessage.SucceededRead(),
            onFailure: (error: { readonly _tag: string; readonly message: string }) =>
              WatchMessage.FailedRead({ reason: failureOf(error) }),
          })
        )
      ),
    SucceededRead: ($) => $.model,
    FailedRead: ($, { reason }) => $.evolve({ error: reason }),
    // Not over a read still in flight
    TickedFollow: ($) =>
      AsyncResult.isWaiting($.queries.day) ? $.model : $.run(FollowSync.make()),
  },
  subscriptions: ({ queries }) => [
    dayOf(queries.day)?.garmin.syncing === true &&
      Subscription.make(
        'follow',
        Stream.fromSchedule(Schedule.spaced(FOLLOWS_EVERY)).pipe(
          Stream.map(() => WatchMessage.TickedFollow())
        )
      ),
  ],
  view: (h, model) => {
    const day = dayOf(h.queries.day)
    const reading = h.isRunning(SyncNow) || day?.garmin.syncing === true
    return h.p
      .class('watch')
      .children(
        h.span.attr('role', 'status').children(said(day, reading)),
        !reading &&
          h.button
            .class('link')
            .attrs({ type: 'button', 'aria-label': 'Relire la montre maintenant' })
            .on('click', WatchMessage.ClickedRead())
            .children('Relire'),
        model.error !== null && h.span.attr('role', 'alert').children(model.error)
      )
  },
})

export const WatchLine = WatchLineNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetDay.layer, SyncNow.layerStarted, FollowSync.layer))
)
