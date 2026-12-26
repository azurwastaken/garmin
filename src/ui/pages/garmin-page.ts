import {
  Clock,
  DateTime,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  Schedule,
  Schema,
  Stream,
  String as Str,
  Array as Arr,
} from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Subscription, UiRpc, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import type { Refused } from '../../api/rpcs.ts'
import type { ConnectionsView, LoginAnswer, SyncRunView, WithingsView } from '../../api/views.ts'
import type { ConnectResult } from '../../withings/sync.ts'
import { FOLLOWS_EVERY, FollowSync, SyncNow } from '../garmin/sync.ts'
import { Icon } from '../kit/icons.ts'
import { GetConnections } from '../queries/get-connections.ts'
import { GarminTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api, failureOf } from '../rpc.ts'
import { AccountRow, namesSaid, since } from '../strava/account-row.ts'
import type { AccountState } from '../strava/account-row.ts'
import { StravaCard, stravaState } from '../strava/strava-card.ts'
import { YazioCard, yazioState } from '../yazio/yazio-card.ts'

// The accounts the app reads and writes: Garmin first (log it in with its email, its password, then
// the MFA code; sync now), Withings, Strava, Yazio when the server gives it. Each a row with its
// state in words, its detail on demand, one that needs a hand open and said first. Then the last
// syncs and how the connection works, folded.

// What the Withings callback came to: a fixed word, never Withings' text
const CONNECTED: Record<ConnectResult, { readonly good: boolean; readonly text: string }> = {
  connected: { good: true, text: 'Withings est connecté, la première synchro démarre.' },
  denied: { good: false, text: 'Withings a refusé l’accès, ou tu l’as annulé.' },
  failed: {
    good: false,
    text: 'La connexion à Withings a échoué (voir les logs du serveur). Réessaie.',
  },
  off: { good: false, text: 'Withings n’est pas configuré sur le serveur.' },
}

// The date and the time are written apart and joined here: what an ICU puts between them varies,
// and the server's HTML and the browser's render must agree
const PARIS = { locale: 'fr-FR', timeZone: 'Europe/Paris' } as const
const dayOf = DateTime.format({ ...PARIS, day: 'numeric', month: 'short' })
const timeOf = DateTime.format({ ...PARIS, hour: '2-digit', minute: '2-digit' })

// One that is no date reads "Invalid Date" for each, as a Date's own writing does
const when = (iso: string | null) => {
  if (iso === null) {
    return '–'
  }
  return Option.match(DateTime.make(iso), {
    onNone: () => 'Invalid Date, Invalid Date',
    onSome: (at) => `${dayOf(at)}, ${timeOf(at)}`,
  })
}

// The login form: Garmin's email and password, then the MFA code when the account asks for one.
// A component of its own: hidden, it forgets where it was.

const Secret = Schema.Redacted(Schema.String)

const LoginStep = UiSchema.TaggedEnum({
  Credentials: {},
  Mfa: { id: Schema.String, method: Schema.String },
  Done: { account: Schema.String },
})

const GarminLoginFormMessage = UiSchema.TaggedEnum({
  SubmittedCredentials: { email: Schema.String, password: Secret },
  SubmittedCode: { code: Schema.String },
  ClickedRestart: {},
  SucceededLogin: { account: Schema.String },
  AskedCode: { id: Schema.String, method: Schema.String },
  FailedLogin: { message: Schema.String },
})

// The password goes from the form's submit to the call as a Redacted, and is in no Model: it is
// in no log of the page's messages and commands, nor in the state saved with the history
class GarminLogin extends UiRpc.CommandService<GarminLogin>()('connections/GarminLogin', {
  group: WebRpcs,
  client: Api,
  tag: 'GarminLogin',
  args: { email: Schema.String, password: Secret },
  request: ({ email, password }) => ({ payload: { email, password: Redacted.value(password) } }),
  invalidates: () => [GarminTag],
}) {}

class GarminMfa extends UiRpc.CommandService<GarminMfa>()('connections/GarminMfa', {
  group: WebRpcs,
  client: Api,
  tag: 'GarminMfa',
  invalidates: () => [GarminTag],
}) {}

// A login's step, from either call: in, a code asked, or why not
const stepOf = (answer: LoginAnswer) => {
  if (answer.status === 'logged_in') {
    return GarminLoginFormMessage.SucceededLogin({ account: answer.account })
  }
  return answer.status === 'mfa'
    ? GarminLoginFormMessage.AskedCode({ id: answer.id, method: answer.method })
    : GarminLoginFormMessage.FailedLogin({ message: answer.message })
}

const answered = Command.match({
  onSuccess: stepOf,
  onFailure: (error: Refused | UiRpc.UiRpcError) =>
    GarminLoginFormMessage.FailedLogin({ message: failureOf(error) }),
})

const CodeInput = Html.ref('CodeInput', 'input')

const GarminLoginFormNoDeps = Html.component({
  name: 'GarminLoginForm',
  model: Schema.Struct({ step: LoginStep, error: Schema.NullOr(Schema.String) }),
  message: GarminLoginFormMessage,
  // Back on the page, the form starts over: a code Garmin sent is good for a few minutes only
  restore: false,
}).make({
  init: () => ({ step: LoginStep.Credentials(), error: null }),
  update: {
    SubmittedCredentials: ($, { email, password }) =>
      $.run(GarminLogin.make({ email, password }).pipe(answered)),
    SubmittedCode: ($, { code }) =>
      $.model.step._tag === 'Mfa'
        ? $.run(GarminMfa.make({ id: $.model.step.id, code }).pipe(answered))
        : $.model,
    ClickedRestart: ($) => $.evolve({ step: LoginStep.Credentials() }),
    SucceededLogin: ($, { account }) => $.set({ step: LoginStep.Done({ account }), error: null }),
    // The code's field takes the focus: an `autofocus` only counts when the page loads
    AskedCode: ($, { id, method }) =>
      $.set({ step: LoginStep.Mfa({ id, method }), error: null }).run(
        HtmlCommand.focus(CodeInput, () => Component.noop)
      ),
    FailedLogin: ($, { message }) => $.evolve({ error: message }),
  },
  view: (h, model) =>
    LoginStep.match(model.step, {
      Done: ({ account }) =>
        h.p
          .key('done')
          .class('note')
          .children(
            h.span.class('status', 'good').children(`Connecté : ${account}`),
            ' La première synchro démarre.'
          ),
      Mfa: ({ method }) => {
        const pending = h.isRunning(GarminMfa)
        return h.form
          .key('mfa')
          .class('stack')
          .on('submit', ({ fields }) =>
            GarminLoginFormMessage.SubmittedCode({ code: fields['code'] ?? '' })
          )
          .children(
            h.p
              .class('note')
              .children(
                `Garmin vient d’envoyer un code à 6 chiffres ${
                  method === 'email' ? 'par email' : `(${method})`
                }. Il reste valable quelques minutes.`
              ),
            h.label(
              'Code reçu',
              h.input.ref(CodeInput).attrs({
                name: 'code',
                inputmode: 'numeric',
                autocomplete: 'one-time-code',
                pattern: '[0-9]{4,8}',
                maxlength: '8',
                autofocus: '',
                required: '',
              })
            ),
            model.error !== null && h.div.class('error').children(model.error),
            h.div.class('row').children(
              h.button
                .class('primary')
                .attr('type', 'submit')
                .disabled(pending)
                .children(pending ? 'Vérification…' : 'Valider'),
              h.button
                .class('secondary')
                .attr('type', 'button')
                .on('click', GarminLoginFormMessage.ClickedRestart())
                .children('Recommencer')
            )
          )
      },
      Credentials: () => {
        const pending = h.isRunning(GarminLogin)
        return h.form
          .key('credentials')
          .class('stack')
          .on('submit', ({ fields }) =>
            GarminLoginFormMessage.SubmittedCredentials({
              email: fields['email'] ?? '',
              password: Redacted.make(fields['password'] ?? ''),
            })
          )
          .children(
            h.label(
              'Email Garmin',
              h.input.attrs({
                name: 'email',
                type: 'email',
                autocomplete: 'username',
                required: '',
              })
            ),
            h.label(
              'Mot de passe Garmin',
              h.input.attrs({
                name: 'password',
                type: 'password',
                autocomplete: 'current-password',
                required: '',
              })
            ),
            model.error !== null && h.div.class('error').children(model.error),
            h.button
              .class('primary')
              .attr('type', 'submit')
              .disabled(pending)
              .children(pending ? 'Connexion à Garmin… (jusqu’à 30 s)' : 'Se connecter à Garmin'),
            h.p
              .class('note', 'muted')
              .children('Le mot de passe part directement à Garmin et n’est jamais enregistré.')
          )
      },
    }),
})

const GarminLoginForm = GarminLoginFormNoDeps.pipe(
  Component.provide(Layer.mergeAll(GarminLogin.layer, GarminMfa.layer))
)

// The page's own calls

// The whole history starts in the background too: the answer waits a moment, as SyncNow's does
const STARTS_IN = '800 millis'

class Backfill extends UiRpc.CommandService<Backfill>()('connections/Backfill', {
  group: WebRpcs,
  client: Api,
  tag: 'Backfill',
  invalidates: () => [GarminTag],
}) {
  static readonly layerStarted = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return () => api.Backfill().pipe(UiRpc.wrap, Effect.andThen(Effect.sleep(STARTS_IN)))
    })
  )
}

class GarminLogout extends UiRpc.CommandService<GarminLogout>()('connections/GarminLogout', {
  group: WebRpcs,
  client: Api,
  tag: 'GarminLogout',
  invalidates: () => [GarminTag],
}) {}

class WithingsLogout extends UiRpc.CommandService<WithingsLogout>()('connections/WithingsLogout', {
  group: WebRpcs,
  client: Api,
  tag: 'WithingsLogout',
  invalidates: () => [GarminTag],
}) {}

const Account = Schema.Literals(['garmin', 'withings'])

const QUESTIONS: Record<typeof Account.Type, string> = {
  garmin: 'Oublier la session Garmin ? Il faudra se reconnecter (avec le code reçu).',
  withings: 'Oublier la session Withings ?',
}

// The browser's own yes or no
const Confirm = Command.make('Confirm', { args: { question: Schema.String } }, ({ question }) =>
  // oxlint-disable-next-line eslint/no-alert -- the browser's own dialog is the question asked
  Effect.sync(() => globalThis.confirm(question))
)

const GarminPageMessage = UiSchema.TaggedEnum({
  ClickedSyncNow: {},
  ClickedBackfill: {},
  ClickedChangeAccount: {},
  ClickedLogout: { account: Account },
  CompletedConfirm: { account: Account, confirmed: Schema.Boolean },
  SucceededCall: {},
  FailedCall: { message: Schema.String },
  TickedFollow: {},
  TickedClock: { now: Schema.Finite },
  ClickedAccount: { account: Account, open: Schema.Boolean },
})

const called = Command.match({
  onSuccess: () => GarminPageMessage.SucceededCall(),
  onFailure: (error: Refused | UiRpc.UiRpcError) =>
    GarminPageMessage.FailedCall({ message: failureOf(error) }),
})

// The view the page last read, a failed read aside: following a sync, one read that fails must
// not blank the page nor end the following
const lastOf = (result: AsyncResult.AsyncResult<ConnectionsView, unknown>) =>
  Option.getOrUndefined(AsyncResult.value(result))

// How a sync ended, or that it still runs
const RunStatus = <M>(h: Html.H<M>, run: SyncRunView) => {
  if (run.ok === null) {
    return h.span.class('status', 'wait').children('en cours')
  }
  if (run.ok) {
    return h.span.class('status', 'good').children('réussie')
  }
  return h.span.class('status', 'bad').children(run.logged_out ? 'session refusée' : 'échec')
}

const RunRow = <M>(h: Html.H<M>, run: SyncRunView) =>
  h.tr
    .key(run.started_at)
    .children(
      h.td(when(run.started_at)),
      h.td(run.account ?? '–'),
      h.td(RunStatus(h, run)),
      h.td.class('num').children(run.files_written === null ? '–' : String(run.files_written)),
      h.td
        .class('note')
        .children(
          run.error ??
            (run.warnings.length > 0
              ? `${run.warnings.length} appel(s) en échec : ${run.warnings[0] ?? ''}`
              : '')
        )
    )

// How the connection works, folded at the bottom of the page: the steps, in plain words
const HowItWorks = <M>(h: Html.H<M>) =>
  h.details
    .class('install')
    .children(
      h.summary('Comment la connexion marche'),
      h.ol
        .class('steps')
        .children(
          h.li(
            'Tu entres ton email et ton mot de passe Garmin. L’app les envoie à la page de connexion de Garmin, comme le fait l’app mobile Garmin Connect.'
          ),
          h.li(
            'Si ton compte a la double authentification, Garmin t’envoie un code par email ou dans son app, et tu le saisis ici. L’étape attend 10 minutes au plus.'
          ),
          h.li(
            'Garmin renvoie un jeton d’accès (valable environ un jour) et un jeton de renouvellement. Seuls ces jetons sont gardés, dans un fichier à part que seul le serveur lit, jamais dans la base ni dans les journaux. Le mot de passe n’est jamais stocké.'
          ),
          h.li(
            'Toutes les heures, l’app renouvelle le jeton si besoin, télécharge les nouvelles activités, le sommeil, la HRV, la disponibilité, les pesées et le calendrier, puis les range en base, où Claude les lit. Pour ne pas attendre, touche « Synchroniser maintenant », ou demande à Claude de synchroniser.'
          ),
          h.li(
            'Si Garmin coupe la session, cette page le dit, Claude aussi, et il suffit de te reconnecter ici.'
          )
        )
    )

// A sync older than this is late: Garmin is read every hour
const LATE_AFTER = 3 * 60 * 60_000

const lastRunOf = (runs: ConnectionsView['runs']) =>
  Option.getOrUndefined(Arr.findFirst(runs, (run) => run.finished_at !== null))

const garminName = (session: ConnectionsView['session']) =>
  session.account?.full_name ?? session.account?.display_name ?? 'compte Garmin'

// Garmin's row: as whom, and whether it needs a hand
export const garminState = (view: ConnectionsView, now: number | null): AccountState => {
  const { session } = view
  if (!session.logged_in) {
    return { tone: 'bad', word: 'Non connecté', sub: 'Ta montre, tes nuits, tes séances' }
  }
  const name = garminName(session)
  const last = lastRunOf(view.runs)
  if (last?.logged_out === true) {
    return { tone: 'bad', word: 'Session refusée', sub: name }
  }
  if (view.syncing) {
    return { tone: 'wait', word: 'Synchro en cours', sub: name }
  }
  if (last?.finished_at === undefined || last.finished_at === null) {
    return { tone: 'wait', word: 'Pas encore relu', sub: name }
  }
  const at = since(last.finished_at, now)
  if (last.ok === false) {
    return { tone: 'bad', word: 'Synchro en échec', sub: `${name}, essai ${at}` }
  }
  const late = Option.match(DateTime.make(last.finished_at), {
    onNone: () => false,
    onSome: (time) => now !== null && now - DateTime.toEpochMillis(time) > LATE_AFTER,
  })
  return late
    ? { tone: 'wait', word: 'En retard', sub: `${name}, synchro ${at}` }
    : { tone: 'good', word: 'À jour', sub: `${name}, synchro ${at}` }
}

export const withingsState = (view: WithingsView, now: number | null): AccountState => {
  const sub = 'Ta balance et tes pesées'
  if (!view.configured) {
    return { tone: 'off', word: 'Non branché', sub }
  }
  if (view.user_id === null) {
    return { tone: 'wait', word: 'Non connecté', sub }
  }
  const { last } = view
  if (last === null) {
    return { tone: 'wait', word: 'Pas encore relu', sub }
  }
  if (last._tag === 'LoggedOut') {
    return { tone: 'bad', word: 'Session refusée', sub }
  }
  return last._tag === 'Synced'
    ? { tone: 'good', word: 'À jour', sub: `Synchro ${since(last.at, now)}` }
    : { tone: 'bad', word: 'Synchro en échec', sub: `Essai ${since(last.at, now)}` }
}

// What Garmin comes to, in the coach's words
const garminSaid = (view: ConnectionsView, now: number | null, state: AccountState) => {
  const last = lastRunOf(view.runs)
  const at =
    last?.finished_at === undefined || last.finished_at === null ? '' : since(last.finished_at, now)
  switch (state.word) {
    case 'Non connecté': {
      return 'Connecte ton compte Garmin, tes nuits et tes séances en viennent.'
    }
    case 'Session refusée': {
      return 'Garmin a refusé la session. Reconnecte-toi pour que tes données reviennent.'
    }
    case 'Synchro en cours': {
      return 'Garmin se synchronise en ce moment.'
    }
    case 'Pas encore relu': {
      return 'Garmin est connecté, sa première synchro arrive.'
    }
    case 'Synchro en échec': {
      return `La dernière synchro Garmin a échoué, ${at}.`
    }
    case 'En retard': {
      return `Garmin est en retard, dernière synchro ${at}.`
    }
    default: {
      return `Garmin est à jour, dernière synchro ${at}.`
    }
  }
}

// The page's sentence: Garmin first, then the others that need a hand
export const leadOf = (
  view: ConnectionsView,
  now: number | null,
  others: ReadonlyArray<{ readonly name: string; readonly state: AccountState }>
) => {
  const garmin = garminSaid(view, now, garminState(view, now))
  const troubled = Arr.filterMap(others, ({ name, state }) =>
    state.tone === 'bad' ? Result.succeed(name) : Result.failVoid
  )
  if (troubled.length === 0) {
    return garmin
  }
  return `${garmin} ${namesSaid(troubled)} ${troubled.length === 1 ? 'demande' : 'demandent'} un coup d’œil.`
}

// Whether Garmin holds the session: as whom, or refused
const SessionStatus = <M>(h: Html.H<M>, session: ConnectionsView['session'], refused: boolean) =>
  refused
    ? h.p(
        h.span.class('status', 'bad').children('Garmin a refusé la session'),
        h.br,
        h.span
          .class('note')
          .children('Reconnecte-toi ci-dessous (mot de passe changé, session révoquée…).')
      )
    : h.p(h.span.class('status', 'good').children(`Connecté : ${garminName(session)}`))

const GarminBody = (
  h: Html.H<typeof GarminPageMessage.Type>,
  view: ConnectionsView,
  options: { readonly relogin: boolean; readonly busy: boolean }
) => {
  const { session, syncing, backfilling } = view
  const last = lastRunOf(view.runs)
  const refused = session.logged_in && last?.logged_out === true
  return [
    session.logged_in && [
      SessionStatus(h, session, refused),
      h.div
        .class('table-wrap')
        .children(
          h.table
            .class('facts-table')
            .children(
              h.tbody(
                h.tr(
                  h.td.class('muted').children('Session enregistrée'),
                  h.td(when(session.saved_at))
                ),
                h.tr(
                  h.td.class('muted').children('Jeton d’accès valable jusqu’au'),
                  h.td(
                    when(session.expires_at),
                    h.span
                      .class('muted')
                      .children(
                        session.refreshable ? ' (renouvelé automatiquement)' : ' (non renouvelable)'
                      )
                  )
                ),
                h.tr(
                  h.td.class('muted').children('Synchro'),
                  h.td(syncing ? 'en cours…' : `dernière le ${when(last?.finished_at ?? null)}`)
                ),
                last?.ok === false &&
                  last.error !== null &&
                  h.tr(
                    h.td.class('muted').children('Erreur'),
                    h.td(Arr.headNonEmpty(Str.split(last.error, '\n')))
                  ),
                backfilling &&
                  h.tr(
                    h.td.class('muted').children('Historique complet'),
                    h.td(
                      'en cours, depuis la plus ancienne activité, une requête par seconde. Si Garmin limite, il reprend tout seul une demi-heure plus tard.'
                    )
                  )
              )
            )
        ),
      h.div.class('row', 'account-actions').children(
        h.button
          .class('secondary', 'small')
          .disabled(options.busy || backfilling)
          .on('click', GarminPageMessage.ClickedBackfill())
          .children(backfilling ? 'Historique en cours…' : 'Récupérer tout l’historique'),
        h.button
          .class('link')
          .on('click', GarminPageMessage.ClickedChangeAccount())
          .children('Changer de compte'),
        h.button
          .class('link')
          .on('click', GarminPageMessage.ClickedLogout({ account: 'garmin' }))
          .children('Déconnecter')
      ),
    ],
    (!session.logged_in || refused || options.relogin) &&
      h.div.class('account-form').children(GarminLoginForm(h, {})),
  ]
}

// The last Withings sync: when, and what it brought or why it failed (the error's first line)
const withingsSync = (last: WithingsView['last']) => {
  if (last === null) {
    return '–'
  }
  return last._tag === 'Synced'
    ? `dernière le ${when(last.at)} (${last.files_written} mois)`
    : `échec le ${when(last.at)} : ${Str.split(last.error, '\n')[0]}`
}

const WithingsStatus = <M>(h: Html.H<M>, view: WithingsView) => {
  if (view.user_id === null) {
    return h.span.class('status', 'bad').children('Non connecté')
  }
  return view.last?._tag === 'LoggedOut'
    ? h.span.class('status', 'bad').children('Withings a refusé la session : reconnecte-toi')
    : h.span.class('status', 'good').children(`Connecté : utilisateur ${view.user_id}`)
}

const WithingsBody = (
  h: Html.H<typeof GarminPageMessage.Type>,
  view: WithingsView,
  connected: { readonly good: boolean; readonly text: string } | undefined
) => [
  connected !== undefined &&
    h.p
      .class('note')
      .children(h.span.class('status', connected.good ? 'good' : 'bad').children(connected.text)),
  view.configured
    ? [
        h.p(WithingsStatus(h, view)),
        h.div
          .class('table-wrap')
          .children(
            h.table
              .class('facts-table')
              .children(
                h.tbody(
                  view.saved_at !== null &&
                    h.tr(
                      h.td.class('muted').children('Session enregistrée'),
                      h.td(when(view.saved_at))
                    ),
                  h.tr(h.td.class('muted').children('Synchro'), h.td(withingsSync(view.last))),
                  h.tr(
                    h.td.class('muted').children('URL de callback'),
                    h.td(h.code(view.redirect_uri))
                  )
                )
              )
          ),
        h.div.class('row', 'account-actions').children(
          // The server sends the browser on to Withings: a link out of the pages' router, not a
          // form, whose redirect the CSP's form-action 'self' would stop
          h.a
            .class('cta', 'quiet')
            .attrs({ href: '/withings/connect', rel: 'external' })
            .children(view.user_id === null ? 'Connecter Withings' : 'Reconnecter Withings'),
          view.user_id !== null &&
            h.button
              .class('link')
              .on('click', GarminPageMessage.ClickedLogout({ account: 'withings' }))
              .children('Déconnecter')
        ),
      ]
    : [
        h.p.class('note').children('Pas encore branché. Les pesées de ta balance n’arrivent pas.'),
        h.details.class('install').children(
          h.summary('Installation'),
          h.p.class('note').children(
            'Crée une application sur ',
            h.a
              .attrs({
                href: 'https://developer.withings.com/dashboard/',
                target: '_blank',
                rel: 'noreferrer',
              })
              .children('developer.withings.com'),
            ' avec l’URL de callback ',
            h.code(view.redirect_uri),
            ', puis donne son identifiant et son secret à la configuration du serveur.'
          )
        ),
      ],
]

// The last syncs, folded under how many went well, each a mark from the oldest to the latest
const RunsFold = <M>(h: Html.H<M>, runs: ConnectionsView['runs']) => {
  const good = Arr.filter(runs, (run) => run.ok === true).length
  return h.details
    .class('install', 'runs')
    .open(lastRunOf(runs)?.ok === false)
    .children(
      h.summary(
        h.span('Dernières synchros'),
        runs.length > 0 &&
          h.span
            .class('run-strip')
            .attr('aria-hidden', 'true')
            .children(
              Arr.map(Arr.reverse(runs), (run) =>
                h.i.key(run.started_at).attr('data-ok', run.ok === null ? 'wait' : String(run.ok))
              )
            ),
        runs.length > 0 && h.small.class('muted').children(`${good} sur ${runs.length} réussies`)
      ),
      runs.length === 0
        ? h.p.class('note', 'muted').children('Aucune pour l’instant.')
        : h.div
            .class('table-wrap')
            .children(
              h.table(
                h.thead(
                  h.tr(
                    h.th('Début'),
                    h.th('Compte'),
                    h.th('Résultat'),
                    h.th.class('num').children('Fichiers'),
                    h.th('Détail')
                  )
                ),
                h.tbody(Arr.map(runs, (run) => RunRow(h, run)))
              )
            )
    )
}

const GarminPageNoDeps = Html.component({
  name: 'GarminPage',
  props: Schema.Struct({ route: AppRoute.subset(['Garmin']) }),
  model: Schema.Struct({
    relogin: Schema.Boolean,
    failure: Schema.NullOr(Schema.String),
    // The clock, read once the page lives in the browser: « il y a 12 min »
    now: Schema.NullOr(Schema.Finite),
    // A row opened or closed by hand; else Garmin's is open, the others while they need a hand
    opened: Schema.Record(Schema.String, Schema.Boolean),
  }),
  message: GarminPageMessage,
  queries: { connections: { query: GetConnections, args: () => ({}) } },
  // Back on the page, a call's failure is no longer told
  restore: ({ relogin, opened }) => ({ relogin, opened, failure: null, now: null }),
}).make({
  init: () => ({ relogin: false, failure: null, now: null, opened: {} }),
  update: {
    ClickedSyncNow: ($) => $.evolve({ failure: null }).run(SyncNow.make().pipe(called)),
    ClickedBackfill: ($) => $.evolve({ failure: null }).run(Backfill.make().pipe(called)),
    ClickedChangeAccount: ($) => $.evolve({ relogin: (shown) => !shown }),
    ClickedLogout: ($, { account }) =>
      $.run(
        Confirm.make({ question: QUESTIONS[account] }).pipe(
          Command.map((confirmed) => GarminPageMessage.CompletedConfirm({ account, confirmed }))
        )
      ),
    CompletedConfirm: ($, { account, confirmed }) =>
      confirmed
        ? $.evolve({ failure: null }).run(
            account === 'garmin'
              ? GarminLogout.make().pipe(called)
              : WithingsLogout.make().pipe(called)
          )
        : $.model,
    SucceededCall: ($) => $.model,
    FailedCall: ($, { message }) => $.evolve({ failure: message }),
    // Not over a read still in flight: on a slow link each tick would start it over, for ever
    TickedFollow: ($) =>
      AsyncResult.isWaiting($.queries.connections) ? $.model : $.run(FollowSync.make()),
    TickedClock: ($, { now }) => $.evolve({ now: () => now }),
    ClickedAccount: ($, { account, open }) =>
      $.evolve({ opened: (opened) => ({ ...opened, [account]: open }) }),
  },
  // While a sync or the whole history runs, the page follows it; the clock, each minute
  subscriptions: ({ queries }) => {
    const view = lastOf(queries.connections)
    return [
      Subscription.make(
        'clock',
        Stream.tick('1 minute').pipe(
          Stream.mapEffect(() => Clock.currentTimeMillis),
          Stream.map((now) => GarminPageMessage.TickedClock({ now }))
        )
      ),
      view !== undefined &&
        (view.syncing || view.backfilling) &&
        Subscription.make(
          'follow',
          Stream.fromSchedule(Schedule.spaced(FOLLOWS_EVERY)).pipe(
            Stream.map(() => GarminPageMessage.TickedFollow())
          )
        ),
    ]
  },
  head: () => [Head.title('Tes comptes')],
  view: (h, model) => {
    const result = h.queries.connections
    const view = lastOf(result)
    const back = h.p
      .class('kicker', 'settings-back')
      .children(
        h.a.attr('href', AppRoute.Settings.href()).children(Icon(h, 'chevron-left', 16), 'Réglages')
      )
    if (view === undefined) {
      return h.main
        .class('accounts-page')
        .children(
          h.header.class('page-head').children(h.div(back, h.h1('Tes comptes'))),
          AsyncResult.isFailure(result)
            ? h.p.attr('role', 'alert').children('La connexion ne se charge pas.')
            : h.div.class('skeleton')
        )
    }
    const { now } = model
    const { session, syncing } = view
    const search = h.props.route.search
    const garmin = garminState(view, now)
    const withings = withingsState(view.withings, now)
    const strava = stravaState(view.strava, now)
    const yazio = view.yazio === null ? null : yazioState(view.yazio, now)
    const others = [
      { name: 'Withings', state: withings },
      { name: 'Strava', state: strava },
      ...(yazio === null ? [] : [{ name: 'Yazio', state: yazio }]),
    ]
    const busy = h.isRunning(SyncNow) || h.isRunning(Backfill)
    const opened = (account: typeof Account.Type, needed: boolean) =>
      model.opened[account] ?? needed
    // Garmin's is the core: open unless closed by hand
    const garminOpen = opened('garmin', true)
    const withingsOpen = opened(
      'withings',
      withings.tone === 'bad' || search.withings !== undefined
    )
    return h.main.class('accounts-page').children(
      h.header.class('page-head').children(
        h.div(back, h.h1('Tes comptes'), h.p.class('lead').children(leadOf(view, now, others))),
        session.logged_in &&
          h.button
            .class('primary')
            .disabled(busy || syncing)
            .on('click', GarminPageMessage.ClickedSyncNow())
            .children(
              Icon(h, 'refresh-cw', 18),
              syncing ? 'Synchro en cours…' : 'Synchroniser maintenant'
            )
      ),
      AsyncResult.isFailure(result) &&
        h.p.attr('role', 'alert').children('La connexion n’a pas pu être relue.'),
      model.failure !== null && h.p.attr('role', 'alert').children(model.failure),
      h.ul.class('card', 'accounts').children(
        AccountRow(
          h,
          {
            key: 'garmin',
            name: 'Garmin',
            icon: 'watch',
            state: garmin,
            open: garminOpen,
            toggle: GarminPageMessage.ClickedAccount({ account: 'garmin', open: !garminOpen }),
          },
          ...GarminBody(h, view, { relogin: model.relogin, busy })
        ),
        AccountRow(
          h,
          {
            key: 'withings',
            name: 'Withings',
            icon: 'scale',
            state: withings,
            open: withingsOpen,
            toggle: GarminPageMessage.ClickedAccount({ account: 'withings', open: !withingsOpen }),
          },
          ...WithingsBody(
            h,
            view.withings,
            search.withings === undefined ? undefined : CONNECTED[search.withings]
          )
        ),
        StravaCard(h, { props: { view: view.strava, result: search.strava, now } }),
        view.yazio !== null && YazioCard(h, { props: { yazio: view.yazio, now } })
      ),
      h.div.class('card', 'folds').children(RunsFold(h, view.runs), HowItWorks(h))
    )
  },
})

export const GarminPage = GarminPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetConnections.layer,
      SyncNow.layerStarted,
      Backfill.layerStarted,
      FollowSync.layer,
      GarminLogout.layer,
      WithingsLogout.layer
    )
  )
)
