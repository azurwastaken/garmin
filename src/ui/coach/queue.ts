import { Array as Arr, Effect, Schema } from 'effect'
import { Command, Component, Mount, UiRpc, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json, WebRpcs } from '../../api/rpcs.ts'
import type { DayView } from '../../day/day.ts'
import type { Reason } from '../../proactive/events.ts'
import { ClosingJson, ReasonJson } from '../../proactive/log.ts'
import type { Closing } from '../../proactive/log.ts'
import type { CoachMessage } from '../../proactive/words.ts'
import { ErrorLine, held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { CoachTag } from '../queries/tags.ts'
import { Api, failureOf, REFETCH_BUDGET } from '../rpc.ts'

import { MoveWorkout, reasonOf } from './move-form.ts'

// The coach's messages over the day, one at a time (src/proactive/words.ts): each leads to what it speaks
// of, or holds a change that only its own button applies. Closed or followed, it is over for today.

const DoneJson = Schema.Struct({ title: Schema.String, text: Schema.String })

// The call goes on when its link leaves the page
export class CloseMessage extends UiRpc.CommandService<CloseMessage>()('coach/CloseMessage', {
  group: WebRpcs,
  client: Api,
  tag: 'CloseMessage',
  invalidates: () => [CoachTag],
}) {
  static readonly layerStaying = this.toLayer(
    Effect.map(
      Api,
      (api) => (closed) => api.CloseMessage(closed).pipe(UiRpc.wrap, Effect.uninterruptible)
    )
  )
}

const StageJson = UiSchema.TaggedEnum({
  // refused: the message whose button was pressed, and why nothing was done
  Shown: { refused: Schema.NullOr(Schema.Struct({ of: ReasonJson, why: Schema.String })) },
  // One is being closed, or its session moved
  Busy: {},
  Closed: {},
})
const SHOWN = StageJson.Shown({ refused: null })

const QueueMessage = UiSchema.TaggedEnum({
  Followed: { reason: ReasonJson },
  ClickedClose: ClosingJson.fields,
  ClickedMove: {},
  SucceededClose: {},
  SucceededMove: { reason: ReasonJson, done: DoneJson },
  Failed: { of: ReasonJson, why: Schema.String },
  Arrived: {},
})

const Title = Html.ref('Title', 'h2')
const focusTitle = HtmlCommand.focus(Title, () => Component.noop)
const Told = Html.ref('Told', 'p')
const focusTold = HtmlCommand.focus(Told, () => Component.noop)

// After the last one, on to the next section's title, else the page's: they are not this component's
const FocusOnward = Mount.make('FocusOnward', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    const page = node.closest('main')
    const title = page?.querySelector('h2') ?? page?.querySelector('h1')
    title?.setAttribute('tabindex', '-1')
    title?.focus()
  }).pipe(Effect.as(Component.noop))
)
// The evening's link leads to the check-in of the same page: on its own address the router moves nothing
const FocusCheckIn = Command.make('FocusCheckIn', {}, () =>
  Effect.sync(() => {
    document.querySelector<HTMLElement>('#bilan')?.focus()
    return Component.noop
  })
)

const ICON: Record<Reason, IconName> = {
  morning: 'activity',
  priority: 'target',
  evening: 'moon-star',
}

// Closed as one leaves: the focus is the next page's
const leaving = (reason: Reason) =>
  CloseMessage.make({ reason }).pipe(
    Command.match({ onSuccess: () => Component.noop, onFailure: () => Component.noop })
  )

// A draft closed by its other button or its cross leaves its session where it is
const closingOf = ({ act, reason }: CoachMessage): Closing =>
  act.kind === 'draft' ? { reason, keeps: act.move.schedule_id } : { reason }

const Actions = <M>(
  h: Html.H<M>,
  { act }: CoachMessage,
  busy: boolean,
  on: { readonly followed: M; readonly closed: M; readonly moved: M }
) =>
  h.div.class('coach-actions').children(
    act.kind === 'link'
      ? h.a.class('cta').attr('href', act.href).on('click', on.followed).children(act.label)
      : h.button
          .class('primary')
          .attrs({ type: 'button', 'aria-disabled': held(busy) })
          .on('click', on.moved)
          .children(act.confirm),
    h.button
      .class('link')
      .attrs({ type: 'button', 'aria-disabled': held(busy) })
      .on('click', on.closed)
      .children(act.kind === 'link' ? 'Fermer' : act.keep)
  )

const Change = <M>(h: Html.H<M>, act: CoachMessage['act']) =>
  act.kind === 'draft' && [
    h.div.class('coach-change').children(h.p.class('sub').children(act.session), h.strong(act.to)),
    h.p.class('sub').children('La séance ne change qu’après ta confirmation.'),
  ]

export const CoachQueue = Html.component({
  name: 'CoachQueue',
  props: Schema.Struct({ messages: Json<DayView['coach']>() }),
  // done: the change applied, said over what comes next until another message is closed
  model: Schema.Struct({ stage: StageJson, done: Schema.NullOr(DoneJson) }),
  message: QueueMessage,
  restore: false,
}).make({
  init: () => ({ stage: SHOWN, done: null }),
  update: ($, message) => {
    const isBusy = $.model.stage._tag === 'Busy'
    return QueueMessage.match(message, {
      Followed: ({ reason }) =>
        reason === 'evening' ? $.run(leaving(reason), FocusCheckIn.make()) : $.run(leaving(reason)),
      ClickedClose: ({ _tag, ...closing }) =>
        isBusy
          ? $.model
          : $.evolve({ stage: StageJson.Busy() }).run(
              CloseMessage.make(closing).pipe(
                Command.match({
                  onSuccess: () => QueueMessage.SucceededClose(),
                  onFailure: (error) =>
                    QueueMessage.Failed({ of: closing.reason, why: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      ClickedMove: () => {
        const [first] = $.props.messages
        if (isBusy || first?.act.kind !== 'draft') {
          return $.model
        }
        const { act, reason } = first
        return $.evolve({ stage: StageJson.Busy() }).run(
          MoveWorkout.make(act.move).pipe(
            Command.match({
              onSuccess: () => QueueMessage.SucceededMove({ reason, done: act.done }),
              onFailure: (error) => QueueMessage.Failed({ of: reason, why: reasonOf(error) }),
            }),
            Command.afterRefetch(REFETCH_BUDGET)
          )
        )
      },
      SucceededClose: () =>
        Arr.isReadonlyArrayEmpty($.props.messages)
          ? $.evolve({ stage: StageJson.Closed(), done: null })
          : $.evolve({ stage: SHOWN, done: null }).run(focusTitle),
      SucceededMove: ({ reason, done }) =>
        $.evolve({ stage: SHOWN, done }).run(focusTold, leaving(reason)),
      Failed: (refused) => $.evolve({ stage: StageJson.Shown({ refused }) }),
      // « Message fermé. » was of the one before: gone by itself, this one moves no focus
      Arrived: () => ($.model.stage._tag === 'Closed' ? $.evolve({ stage: SHOWN }) : $.model),
    })
  },
  onPropsChange: ({ messages }) =>
    Arr.isReadonlyArrayEmpty(messages) ? undefined : QueueMessage.Arrived(),
  view: (h, { stage, done }) => {
    const { messages } = h.props
    const [first] = messages
    const busy = stage._tag === 'Busy'
    const refused = stage._tag === 'Shown' ? stage.refused : null
    return h.div.class('coach-queue').children(
      h.p
        .class('sr-only')
        .attr('role', 'status')
        .children(
          stage._tag === 'Closed' && h.span.onMount(FocusOnward()).children('Message fermé.')
        ),
      done !== null &&
        h.div
          .key('done')
          .class('card')
          .children(
            h.p
              .ref(Told)
              .class('said-done')
              .attrs({ role: 'status', tabindex: '-1' })
              .children(Icon(h, 'circle-check', 18), done.title),
            h.p.class('sub').children(done.text)
          ),
      first !== undefined &&
        h.section
          .key(first.reason)
          .class('card coach-message')
          .attr('aria-label', 'Message du coach')
          .children(
            h.div.class('coach-message-head').children(
              h.p
                .class('kicker')
                .children(
                  Icon(h, first.act.kind === 'draft' ? 'notebook-pen' : ICON[first.reason], 18),
                  messages.length === 1 ? 'Coach' : `Coach · 1 sur ${messages.length}`
                ),
              h.button
                .class('icon-button')
                .attrs({
                  type: 'button',
                  'aria-label': 'Fermer ce message',
                  'aria-disabled': held(busy),
                })
                .on('click', QueueMessage.ClickedClose(closingOf(first)))
                .children(Icon(h, 'x', 18))
            ),
            h.h2.ref(Title).attr('tabindex', '-1').children(first.title),
            h.p.class('dose-text').children(first.text),
            Change(h, first.act),
            ErrorLine(h, refused?.of === first.reason ? refused.why : null),
            Actions(h, first, busy, {
              followed: QueueMessage.Followed({ reason: first.reason }),
              closed: QueueMessage.ClickedClose(closingOf(first)),
              moved: QueueMessage.ClickedMove(),
            })
          )
    )
  },
})
