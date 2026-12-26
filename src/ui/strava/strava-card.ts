import { Array as Arr, DateTime, Effect, Option, Schema, String as Str } from 'effect'
import { Command, Component, UiRpc, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json, WebRpcs } from '../../api/rpcs.ts'
import type { StravaView } from '../../api/views.ts'
import { sport } from '../../format.ts'
import type { ConnectResult } from '../../strava/sync.ts'
import type { Sent } from '../../strava/upload.ts'
import { GarminTag } from '../queries/tags.ts'
import { Api, failureOf } from '../rpc.ts'

import { AccountRow, since } from './account-row.ts'
import type { AccountState } from './account-row.ts'

// The Strava account the app sends the watch's activities to, as a row of the accounts page: is it
// connected, since when, how the last sends went, and how to set it up. The page that places it
// gives the view it read, what the callback came to (its route's search) and its clock.

// What the Strava callback came to: a fixed word, never Strava's text
const CONNECTED: Record<ConnectResult, { readonly good: boolean; readonly text: string }> = {
  connected: { good: true, text: 'Strava est connecté, tes prochaines activités y partent.' },
  denied: { good: false, text: 'Strava a refusé l’accès, ou tu l’as annulé.' },
  scope: {
    good: false,
    text: 'Laisse cochée l’autorisation d’envoyer des activités, sinon l’app ne peut rien mettre sur Strava.',
  },
  failed: {
    good: false,
    text: 'La connexion à Strava a échoué (voir les logs du serveur). Réessaie.',
  },
  off: { good: false, text: 'Strava n’est pas configuré sur le serveur.' },
}

const RESULTS: Record<Sent['result'], string> = {
  sent: 'envoyée',
  duplicate: 'déjà sur Strava',
  refused: 'refusée par Strava',
}

// The date and the time are written apart and joined here: what an ICU puts between them varies,
// and the server's HTML and the browser's render must agree
const PARIS = { locale: 'fr-FR', timeZone: 'Europe/Paris' } as const
const longDayOf = DateTime.format({ ...PARIS, day: 'numeric', month: 'long' })
const dayOf = DateTime.format({ ...PARIS, day: 'numeric', month: 'short' })
const timeOf = DateTime.format({ ...PARIS, hour: '2-digit', minute: '2-digit' })

// A day or an instant of the server's, one that is no date as it came
const written = (iso: string, format: (at: DateTime.DateTime) => string) =>
  Option.match(DateTime.make(iso), { onNone: () => iso, onSome: format })
const longDay = (iso: string) => written(iso, longDayOf)
const when = (iso: string) => written(iso, (at) => `${dayOf(at)}, ${timeOf(at)}`)

const StravaCardMessage = UiSchema.TaggedEnum({
  ClickedRow: { open: Schema.Boolean },
  ClickedLogout: {},
  CompletedConfirm: { confirmed: Schema.Boolean },
  SucceededLogout: {},
  FailedLogout: { message: Schema.String },
})

class StravaLogout extends UiRpc.CommandService<StravaLogout>()('strava/StravaLogout', {
  group: WebRpcs,
  client: Api,
  tag: 'StravaLogout',
  invalidates: () => [GarminTag],
}) {}

// The browser's own yes or no
const Confirm = Command.make('Confirm', { args: { question: Schema.String } }, ({ question }) =>
  // oxlint-disable-next-line eslint/no-alert -- the browser's own dialog is the question asked
  Effect.sync(() => globalThis.confirm(question))
)

const Status = <M>(h: Html.H<M>, view: StravaView) => {
  if (view.connected_at === null) {
    return h.span.class('status', 'bad').children('Non connecté')
  }
  return view.last?._tag === 'LoggedOut'
    ? h.span.class('status', 'bad').children('Strava a refusé la session : reconnecte-toi')
    : h.span
        .class('status', 'good')
        .children(
          `Connecté. Tes activités partent sur Strava depuis le ${longDay(view.connected_at)}`
        )
}

const sentCount = (sent: number) => {
  if (sent === 0) {
    return 'rien de nouveau'
  }
  return sent === 1 ? '1 activité envoyée' : `${sent} activités envoyées`
}

// The last run: when, and what it sent or why it failed (the error's first line)
const lastRun = (last: StravaView['last']) => {
  if (last === null) {
    return '–'
  }
  return last._tag === 'Sent'
    ? `dernier le ${when(last.at)} : ${sentCount(last.sent)}`
    : `échec le ${when(last.at)} : ${Str.split(last.error, '\n')[0]}`
}

// An activity and what Strava made of it, with its page there when it has one
const SentRow = <M>(h: Html.H<M>, sent: Sent) => {
  const name = sent.name ?? sport(sent.sport)
  return h.tr.key(String(sent.activity_id)).children(
    h.td.class('muted').children(longDay(sent.day)),
    h.td(
      sent.strava_id === null
        ? name
        : h.a
            .attrs({
              href: `https://www.strava.com/activities/${sent.strava_id}`,
              target: '_blank',
              rel: 'noreferrer',
            })
            .children(name),
      h.span
        .class('muted')
        .children(` · ${RESULTS[sent.result]}${sent.error === null ? '' : ` : ${sent.error}`}`)
    )
  )
}

// The row: whether the sends go, and when the last one did
export const stravaState = (view: StravaView, now: number | null): AccountState => {
  const sub = 'Tes séances envoyées sur Strava'
  if (!view.configured) {
    return { tone: 'off', word: 'Non branché', sub }
  }
  if (view.connected_at === null) {
    return { tone: 'wait', word: 'Non connecté', sub }
  }
  const { last } = view
  if (last === null) {
    return { tone: 'good', word: 'Connecté', sub }
  }
  if (last._tag === 'LoggedOut') {
    return { tone: 'bad', word: 'Session refusée', sub }
  }
  return last._tag === 'Sent'
    ? { tone: 'good', word: 'À jour', sub: `Envoi ${since(last.at, now)}` }
    : { tone: 'bad', word: 'Envoi en échec', sub: `Essai ${since(last.at, now)}` }
}

// Without the API application: how to create it, folded
const SetUp = <M>(h: Html.H<M>, view: StravaView) => [
  h.p.class('note').children('Pas encore branché. L’app n’envoie pas tes activités sur Strava.'),
  h.details.class('install').children(
    h.summary('Installation'),
    h.p.class('note').children(
      'Crée une application sur ',
      h.a
        .attrs({
          href: 'https://www.strava.com/settings/api',
          target: '_blank',
          rel: 'noreferrer',
        })
        .children('strava.com/settings/api'),
      ' avec le domaine de callback ',
      h.code(view.callback_domain),
      ', puis donne son Client ID et son Client Secret à la configuration du serveur.'
    )
  ),
]

const StravaCardNoDeps = Html.component({
  name: 'StravaCard',
  props: Schema.Struct({
    view: Json<StravaView>(),
    result: Schema.optional(Schema.Literals(['connected', 'denied', 'scope', 'failed', 'off'])),
    now: Schema.NullOr(Schema.Finite),
  }),
  // Why the session could not be forgotten; the row opened or closed by hand
  model: Schema.Struct({
    failure: Schema.NullOr(Schema.String),
    open: Schema.NullOr(Schema.Boolean),
  }),
  message: StravaCardMessage,
  restore: false,
}).make({
  init: () => ({ failure: null, open: null }),
  update: {
    ClickedRow: ($, { open }) => $.evolve({ open: () => open }),
    ClickedLogout: ($) =>
      $.run(
        Confirm.make({ question: 'Oublier la session Strava ? Plus rien n’y sera envoyé.' }).pipe(
          Command.map((confirmed) => StravaCardMessage.CompletedConfirm({ confirmed }))
        )
      ),
    CompletedConfirm: ($, { confirmed }) =>
      confirmed
        ? $.evolve({ failure: null }).run(
            StravaLogout.make().pipe(
              Command.match({
                onSuccess: () => StravaCardMessage.SucceededLogout(),
                onFailure: (error) => StravaCardMessage.FailedLogout({ message: failureOf(error) }),
              })
            )
          )
        : $.model,
    SucceededLogout: ($) => $.model,
    FailedLogout: ($, { message }) => $.evolve({ failure: message }),
  },
  view: (h, model) => {
    const { view, result, now } = h.props
    const connected = result === undefined ? undefined : CONNECTED[result]
    const state = stravaState(view, now)
    const open = model.open ?? (state.tone === 'bad' || result !== undefined)
    return AccountRow(
      h,
      {
        key: 'strava',
        name: 'Strava',
        icon: 'route',
        state,
        open,
        toggle: StravaCardMessage.ClickedRow({ open: !open }),
      },
      connected !== undefined &&
        h.p
          .class('note')
          .children(
            h.span.class('status', connected.good ? 'good' : 'bad').children(connected.text)
          ),
      view.configured
        ? [
            h.p(Status(h, view)),
            h.p
              .class('note', 'muted')
              .children(
                'L’app envoie à Strava chaque activité de la montre, quelques minutes après sa synchro, sauf la respiration et la méditation. Coupe Strava dans les applications connectées de Garmin Connect, sinon Garmin y envoie encore tout.'
              ),
            h.div.class('table-wrap').children(
              h.table.class('facts-table').children(
                h.tbody(
                  view.saved_at !== null &&
                    h.tr(
                      h.td.class('muted').children('Session enregistrée'),
                      h.td(when(view.saved_at))
                    ),
                  h.tr(h.td.class('muted').children('Envoi'), h.td(lastRun(view.last))),
                  Arr.map(view.recent, (sent) => SentRow(h, sent)),
                  h.tr(
                    h.td.class('muted').children('Domaine de callback'),
                    h.td(h.code(view.callback_domain))
                  )
                )
              )
            ),
            h.div.class('row', 'account-actions').children(
              // The server sends the browser on to Strava: a link out of the pages' router, not a
              // form, whose redirect the CSP's form-action 'self' would stop
              h.a
                .class('cta', 'quiet')
                .attrs({ href: '/strava/connect', rel: 'external' })
                .children(view.connected_at === null ? 'Connecter Strava' : 'Reconnecter Strava'),
              view.connected_at !== null &&
                h.button
                  .class('link')
                  .attr('type', 'button')
                  .disabled(h.isRunning(StravaLogout))
                  .on('click', StravaCardMessage.ClickedLogout())
                  .children('Déconnecter')
            ),
          ]
        : SetUp(h, view),
      model.failure !== null && h.p.class('error').attr('role', 'alert').children(model.failure)
    )
  },
})

export const StravaCard = StravaCardNoDeps.pipe(Component.provide(StravaLogout.layer))
