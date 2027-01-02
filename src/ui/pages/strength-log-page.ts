import { Array as Arr, Effect, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Mount, UiRpc, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import { InstantSchema, isInstant } from '../../caffeine/intake.ts'
import { dayLabel, fmt, plural, shortDate, unbroken, withYear } from '../../format.ts'
import type { LoggedView, StrengthView } from '../../strength/strength.ts'
import { ErrorLine, held, linkTo } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead } from '../last-read.ts'
import { Leave, Onward } from '../leave.ts'
import { GetStrength } from '../queries/get-strength.ts'
import { StrengthTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api, REFETCH_BUDGET, reasonOf } from '../rpc.ts'
import { Confirm } from '../strength/device.ts'
import { Note, PageHead, Title, ToRenfo } from '../strength/gym-parts.ts'

// The sessions noted, the latest first: each can go, and those brought from Hevy together, after a question
// at its own address. A write without an answer says so, and that the logbook is to be looked at: whether
// it was done is the logbook's to tell.

const TITLE = 'Carnet'
const ABOUT = 'Ton historique de renfo'
const LOG = AppRoute.StrengthLog.href()
const REMOVE = AppRoute.StrengthLog.href({ search: { step: 'remove' } })

// What is said of a session once it may be gone
const RowJson = Schema.Struct({
  time: InstantSchema,
  day: Schema.String,
  title: Schema.String,
  hevy: Schema.Boolean,
})
type Row = typeof RowJson.Type

// session: the one a bin was pressed of; null, those of Hevy
const LogStage = UiSchema.TaggedEnum({
  Still: {
    // How many sessions of Hevy just left
    gone: Schema.NullOr(Schema.Int),
    refused: Schema.NullOr(Schema.Struct({ why: Schema.String, session: Schema.NullOr(RowJson) })),
  },
  Deleting: { session: RowJson },
  TakingBack: {},
  // No answer came
  Unsure: { session: Schema.NullOr(RowJson) },
})
type Stage = typeof LogStage.Type
const still = LogStage.Still({ gone: null, refused: null })

const LogPageMessage = UiSchema.TaggedEnum({
  // Another address of the page
  Moved: {},
  ClickedDelete: { session: RowJson },
  CompletedConfirm: { session: RowJson, confirmed: Schema.Boolean },
  SucceededDeleteSession: {},
  FailedDeleteSession: { session: RowJson, reason: Schema.NullOr(Schema.String) },
  ClickedTakeBack: { sessions: Schema.Int },
  SucceededTakeBackHevy: { gone: Schema.Int },
  FailedTakeBackHevy: { reason: Schema.NullOr(Schema.String) },
  ClickedCancel: {},
  ClickedCheck: {},
})
type H = Html.H<typeof LogPageMessage.Type>

export class DeleteSession extends UiRpc.CommandService<DeleteSession>()('strength/DeleteSession', {
  group: WebRpcs,
  client: Api,
  tag: 'StrengthDelete',
  invalidates: () => [StrengthTag],
}) {}

export class TakeBackHevy extends UiRpc.CommandService<TakeBackHevy>()('strength/TakeBackHevy', {
  group: WebRpcs,
  client: Api,
  tag: 'HevyTakeBack',
  invalidates: () => [StrengthTag],
}) {}

// The logbook as it is now: nothing is sent a second time
const ReadAgain = Command.make('ReadAgain', {}, () =>
  Effect.as(GetStrength.invalidate(), Component.noop)
)

// --- Where the focus goes

const Cancel = Html.ref('Cancel', 'button')
const TakeBackLink = Html.ref('TakeBackLink', 'a')
const silent = () => Component.noop

// A refusal takes it as it shows: the logbook it stands under may still be on its way
export const TakeFocus = Mount.make('TakeFocus', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.focus()
  }).pipe(Effect.as(Component.noop))
)

// --- The view

const iconOf = (isFromHevy: boolean) => (isFromHevy ? 'calendar-days' : 'dumbbell')
const nameOf = ({ title, day }: Row, today: string) =>
  `${title} · ${withYear(shortDate, day, today)}`

// « 41 min · 720 kg soulevés », each when there is one
const factsOf = ({ minutes, volume_kg }: LoggedView) =>
  Arr.join(
    [
      ...(minutes === null ? [] : [`${fmt(minutes)} min`]),
      ...(volume_kg > 0 ? [`${fmt(volume_kg)} kg soulevés`] : []),
    ],
    ' · '
  )

const Session = (h: H, session: LoggedView, today: string, pending: boolean) => {
  const { time, day, title, exercises } = session
  const isFromHevy = session.source === 'hevy'
  const facts = factsOf(session)
  return h.li
    .key(time)
    .class('gym-session')
    .children(
      h.div
        .class('dose-action')
        .children(
          h.span.class('dose-emblem').children(Icon(h, iconOf(isFromHevy), 20)),
          h.div.children(
            h.strong.class('dose-name').children(title),
            h.span(
              `${withYear(shortDate, day, today)} · ${isFromHevy ? 'Hevy' : plural(exercises.length, 'exercice')}`
            )
          )
        ),
      h.button
        .attrs({
          type: 'button',
          'aria-label': `Supprimer la séance du ${dayLabel(day)}`,
          'aria-disabled': held(pending),
        })
        .class('icon-button')
        .on('click', () =>
          // Its time as the server wrote it, its key
          isInstant(time)
            ? LogPageMessage.ClickedDelete({ session: { time, day, title, hevy: isFromHevy } })
            : undefined
        )
        .children(Icon(h, 'trash-2', 18)),
      h.div.class('gym-done').children(
        facts !== '' && h.p.class('note').children(facts),
        // A fixed list: an exercise may come back later in the session
        h.ul
          .class('renfo-sets')
          .children(
            ...Arr.map(exercises, (exercise) =>
              h.li(
                h.span(exercise.name),
                ' ',
                h.span.class('muted').children(unbroken(exercise.summary))
              )
            )
          )
      )
    )
}

const Log = (h: H, view: StrengthView, stage: Stage) => {
  const { today, logged, imported } = view
  const pending = stage._tag !== 'Still'
  const refused = stage._tag === 'Still' ? stage.refused : null
  return [
    h.section
      .key('log')
      .class('card gym-card gym-slim')
      .children(
        logged.length === 0
          ? h.p.class('dose-text').children('Pas encore de séance notée.')
          : h.ul
              .class('gym-rows')
              .children(Arr.map(logged, (session) => Session(h, session, today, pending))),
        refused !== null &&
          h.div
            .key('refused')
            .class('gym-refused')
            .attr('tabindex', '-1')
            .onMount(TakeFocus())
            .children(
              refused.session !== null &&
                h.p.class('kicker').children(nameOf(refused.session, today)),
              ErrorLine(h, refused.why)
            ),
        imported > 0
          ? h.div.class('gym-card gym-rule').children(
              h.h2('Import Hevy'),
              h.p
                .class('dose-text')
                .children(
                  `${plural(imported, 'séance')} ${imported > 1 ? 'viennent' : 'vient'} de Hevy.`
                ),
              h.a
                .ref(TakeBackLink)
                .class('game-link')
                .attrs(linkTo(REMOVE, pending))
                .children(
                  Icon(h, 'trash-2', 18),
                  `Retirer ${imported > 1 ? 'les séances' : 'la séance'} de Hevy`
                )
            )
          : h.a
              .class('game-link')
              .attr('href', AppRoute.StrengthHevy.href())
              .children(Icon(h, 'file-up', 18), 'Importer depuis Hevy')
      ),
    ToRenfo(h),
  ]
}

const FromHevy = (h: H) => h.p.class('kicker').children(Icon(h, 'file-check-2', 16), 'Import Hevy')

const Question = (h: H, { imported }: StrengthView, stage: Stage) => {
  const pending = stage._tag !== 'Still'
  const refused = stage._tag === 'Still' ? stage.refused : null
  // « les 1 043 séances », « la séance »
  const all = imported > 1 ? `les ${plural(imported, 'séance')}` : 'la séance'
  return [
    h.section
      .key('question')
      .class('card gym-card gym-slim')
      .children(
        FromHevy(h),
        refused !== null && Note(h, 'circle-alert', refused.why, true),
        h.h2(`Retirer ${all} ${imported > 1 ? 'importées' : 'importée'} de\u00A0Hevy\u00A0?`),
        h.p.class('dose-text').children('Les séances notées ici resteront dans ton carnet.'),
        h.div.class('gym-actions').children(
          h.button
            .ref(Cancel)
            .attrs({ type: 'button', autofocus: '', 'aria-disabled': held(pending) })
            .class('secondary small')
            .on('click', LogPageMessage.ClickedCancel())
            .children('Annuler'),
          h.button
            .attrs({ type: 'button', 'aria-disabled': held(pending) })
            .class('game-link gym-danger')
            .on('click', LogPageMessage.ClickedTakeBack({ sessions: imported }))
            .children(Icon(h, 'trash-2', 18), `Retirer ${all}`)
        )
      ),
  ]
}

const Unsure = (h: H, session: Row | null, today: string) => [
  h.section
    .key('unsure')
    .class('card gym-card gym-slim')
    .children(
      session === null
        ? FromHevy(h)
        : h.p.class('kicker').children(Icon(h, iconOf(session.hevy), 16), nameOf(session, today)),
      h.div
        .class('gym-card')
        .attr('role', 'alert')
        .children(
          h.h2(`${session === null ? 'Retrait non confirmé' : 'Suppression non confirmée'}.`),
          h.p.class('dose-text').children('Vérifie le carnet avant de réessayer.')
        ),
      h.button
        .attr('type', 'button')
        .class('primary small')
        .on('click', LogPageMessage.ClickedCheck())
        .children(Icon(h, 'notebook-pen', 18), 'Vérifier le carnet')
    ),
]

const goneWords = (count: number) =>
  `${plural(count, 'séance')} de Hevy ${count > 1 ? 'retirées' : 'retirée'}.`

export const StrengthLogPage = Html.component({
  name: 'StrengthLogPage',
  props: Schema.Struct({ route: AppRoute.subset(['StrengthLog']) }),
  model: Schema.Struct({ stage: LogStage }),
  message: LogPageMessage,
  queries: { strength: { query: GetStrength, args: () => ({ variant: 'gym' as const }) } },
  // Come back to, nothing is held, and nothing said
  restore: false,
}).make({
  init: () => ({ stage: still }),
  onPropsChange: () => LogPageMessage.Moved(),
  update: ($, message) => {
    const { route } = $.props
    const { stage } = $.model
    const isLog = route.search.step === undefined
    const toLog = Onward.make({ from: route, to: LOG, replace: true }).pipe(Command.asNoop)
    const checked = $.evolve({ stage: still }).run(
      ReadAgain.make(),
      HtmlCommand.focus(Title, silent)
    )
    const unsure = (session: Row | null) =>
      $.evolve({ stage: LogStage.Unsure({ session }) }).run(HtmlCommand.focus(Title, silent))
    return LogPageMessage.match(message, {
      Moved: () => {
        if (stage._tag === 'Unsure') {
          return checked
        }
        if (stage._tag !== 'Still') {
          return $.model
        }
        if (!isLog) {
          return $.evolve({ stage: still }).run(HtmlCommand.focus(Cancel, silent))
        }
        const { gone } = stage
        return $.evolve({ stage: LogStage.Still({ gone, refused: null }) }).run(
          gone === null ? HtmlCommand.focus(TakeBackLink, silent) : HtmlCommand.focus(Title, silent)
        )
      },
      ClickedDelete: ({ session }) =>
        stage._tag === 'Still'
          ? $.run(
              Confirm.make({ question: 'Supprimer cette séance du carnet ?' }).pipe(
                Command.map((confirmed) => LogPageMessage.CompletedConfirm({ session, confirmed }))
              )
            )
          : $.model,
      CompletedConfirm: ({ session, confirmed }) =>
        confirmed && stage._tag === 'Still'
          ? $.evolve({ stage: LogStage.Deleting({ session }) }).run(
              DeleteSession.make({ time: session.time }).pipe(
                Command.match({
                  onSuccess: () => LogPageMessage.SucceededDeleteSession(),
                  onFailure: (error) =>
                    LogPageMessage.FailedDeleteSession({ session, reason: reasonOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          : $.model,
      SucceededDeleteSession: () => $.evolve({ stage: still }),
      FailedDeleteSession: ({ session, reason }) =>
        reason === null
          ? unsure(session)
          : $.evolve({
              stage: LogStage.Still({ gone: null, refused: { why: reason, session } }),
            }),
      ClickedTakeBack: ({ sessions }) =>
        stage._tag === 'Still'
          ? $.evolve({ stage: LogStage.TakingBack() }).run(
              TakeBackHevy.make({ sessions }).pipe(
                Command.match({
                  onSuccess: (gone) => LogPageMessage.SucceededTakeBackHevy({ gone }),
                  onFailure: (error) =>
                    LogPageMessage.FailedTakeBackHevy({ reason: reasonOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          : $.model,
      SucceededTakeBackHevy: ({ gone }) => {
        const done = $.evolve({ stage: LogStage.Still({ gone, refused: null }) })
        return isLog ? done.run(HtmlCommand.focus(Title, silent)) : done.run(toLog)
      },
      FailedTakeBackHevy: ({ reason }) =>
        reason === null
          ? unsure(null)
          : $.evolve({
              stage: LogStage.Still({ gone: null, refused: { why: reason, session: null } }),
            }).run(HtmlCommand.focus(Cancel, silent)),
      ClickedCancel: () =>
        stage._tag === 'Still'
          ? $.run(Leave.make({ from: route, to: LOG }).pipe(Command.asNoop))
          : $.model,
      ClickedCheck: () => (isLog ? checked : $.run(toLog)),
    })
  },
  head: () => [Head.title(TITLE)],
  view: (h, { stage }) => {
    const { strength } = h.queries
    // Without an import to take back, an old address shows the logbook
    const asks =
      h.props.route.search.step === 'remove' &&
      Option.exists(AsyncResult.value(strength), ({ imported }) => imported > 0)
    const gone = stage._tag === 'Still' ? stage.gone : null
    return h.main.children(
      stage._tag === 'Unsure' || asks
        ? PageHead(h, {
            at: stage._tag === 'Unsure' ? 'unsure' : REMOVE,
            title: TITLE,
            lead: ABOUT,
            asks,
          })
        : PageHead(h, { at: LOG, title: TITLE, lead: 'Les séances notées, série par série.' }),
      // There from the start, for what is said in it to be read out
      h.p
        .key('said')
        .class(gone === null ? 'sr-only' : 'status renfo-said')
        .attr('role', 'status')
        .children(gone !== null && [Icon(h, 'circle-check', 18), goneWords(gone)]),
      lastRead(h, strength, 'Le carnet ne se charge pas.', (view) => {
        if (stage._tag === 'Unsure') {
          return Unsure(h, stage.session, view.today)
        }
        return asks ? Question(h, view, stage) : Log(h, view, stage)
      })
    )
  },
})
