import { Array as Arr, Effect, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, UiRpc, UiSchema } from 'effect/ui'
import type { View } from 'effect/ui'
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import { Feature } from '../../features.ts'
import { namesSaid } from '../../format.ts'
import { CoachPrefsJson, lackingOf } from '../../proactive/prefs.ts'
import type { CoachPrefs } from '../../proactive/prefs.ts'
import type { CoachView } from '../../proactive/proactive.ts'
import { ErrorLine, Fold, held } from '../goals/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { GetCoach } from '../queries/get-coach.ts'
import { CoachTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api, failureOf, REFETCH_BUDGET } from '../rpc.ts'
import { when } from '../strava/account-row.ts'

import { BrowserJson, PushBrowser } from './push-browser.ts'
import type { Browser } from './push-browser.ts'

// « Le coach » in the settings: whether it speaks, how often, when it is silent, by which way. It has its own
// button, unlike the rest of the page: these choices only make sense together. The browser is asked for
// notifications from the button under who relays them, never by the choice itself.

export class SaveCoach extends UiRpc.CommandService<SaveCoach>()('coach/SaveCoach', {
  group: WebRpcs,
  client: Api,
  tag: 'SaveCoach',
  invalidates: () => [CoachTag],
}) {}

// The choices as the form holds them: an address stays typed while another way is chosen
const DraftJson = Schema.Struct({
  mode: CoachPrefsJson.fields.mode,
  max_per_day: CoachPrefsJson.fields.max_per_day,
  quiet_from: Schema.String,
  quiet_to: Schema.String,
  way: Schema.Literals(['app', 'push', 'ntfy']),
  address: Schema.String,
})
type Draft = typeof DraftJson.Type

const draftOf = ({ way, ...rest }: CoachPrefs): Draft => ({
  ...rest,
  way: way.kind,
  address: way.kind === 'ntfy' ? way.address : '',
})

const prefsOf = ({ way, address, ...rest }: Draft): CoachPrefs => ({
  ...rest,
  way: way === 'ntfy' ? { kind: way, address } : { kind: way },
})

const FieldJson = Schema.Literals(['address', 'quiet_from', 'quiet_to'])
type Field = typeof FieldJson.Type

const SaveJson = UiSchema.TaggedEnum({
  Idle: {},
  Saving: {},
  Saved: {},
  // field: the one to put right, null for what the server or the browser refused
  Failed: { field: Schema.NullOr(FieldJson), reason: Schema.String },
})

const PrefsMessage = UiSchema.TaggedEnum({
  Changed: { draft: DraftJson },
  Submitted: {},
  SucceededSave: {},
  CameBack: {},
  ReadBrowser: { browser: BrowserJson },
  ClickedAsk: {},
  ClickedStay: {},
  ClickedStop: {},
  Answered: { browser: BrowserJson },
  Failed: { reason: Schema.String },
})

const browserCommand = {
  success: PrefsMessage,
  invalidates: () => [CoachTag],
}

const failing = (error: { readonly _tag: string; readonly message: string }) =>
  Effect.succeed(
    PrefsMessage.Failed({ reason: error._tag === 'PushFailed' ? error.message : failureOf(error) })
  )

const ReadBrowser = Command.make('ReadBrowser', {}, () =>
  Effect.flatMap(PushBrowser, ({ read }) =>
    Effect.map(read, (browser) => PrefsMessage.ReadBrowser({ browser }))
  )
)

// The browser's own question first, still under the tap; put off, nothing changes
export class TurnOn extends Command.Service<TurnOn>()('coach/TurnOn', browserCommand) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return () =>
        Effect.gen(function* () {
          const { ask, subscribe } = yield* PushBrowser
          const answer = yield* ask
          if (answer !== 'granted') {
            const browser = answer === 'denied' ? BrowserJson.Refused() : BrowserJson.Off()
            return PrefsMessage.Answered({ browser })
          }
          const device = yield* subscribe(yield* api.PushKey())
          yield* api.AddDevice(device)
          return PrefsMessage.Answered({ browser: BrowserJson.On({ endpoint: device.endpoint }) })
        }).pipe(Effect.catch(failing))
    })
  )
}

export class TurnOff extends Command.Service<TurnOff>()('coach/TurnOff', {
  ...browserCommand,
  args: { endpoint: Schema.String },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return ({ endpoint }) =>
        Effect.gen(function* () {
          const { unsubscribe } = yield* PushBrowser
          yield* api.RemoveDevice({ endpoint })
          // Nothing is sent to it any more, whether the browser lets go of it or not
          yield* Effect.ignore(unsubscribe)
          return PrefsMessage.Answered({ browser: BrowserJson.Off() })
        }).pipe(Effect.catch(failing))
    })
  )
}

const InApp = Html.ref('InApp', 'input')
const OnDevice = Html.ref('OnDevice', 'input')
const Stop = Html.ref('Stop', 'button')
const From = Html.ref('From', 'input')
const To = Html.ref('To', 'input')
const Address = Html.ref('Address', 'input')
const silent = () => Component.noop
const focusInApp = HtmlCommand.focus(InApp, silent)
const focusOnDevice = HtmlCommand.focus(OnDevice, silent)
const focusStop = HtmlCommand.focus(Stop, silent)
const FOCUS = {
  quiet_from: HtmlCommand.focus(From, silent),
  quiet_to: HtmlCommand.focus(To, silent),
  address: HtmlCommand.focus(Address, silent),
}

interface OptionOf<V> {
  readonly value: V
  readonly icon: IconName
  readonly name: string
  readonly about: string
}

const MODES: ReadonlyArray<OptionOf<Draft['mode']>> = [
  { value: 'off', icon: 'bell-off', name: 'Coupé', about: 'Aucun message du coach.' },
  {
    value: 'nudge',
    icon: 'bell',
    name: 'Rappels',
    about: 'Le coach te prévient quand une action demande ton attention.',
  },
  {
    value: 'drafts',
    icon: 'notebook-pen',
    name: 'Brouillons',
    about: 'Le coach prépare aussi des changements. Tu confirmes chacun d’eux.',
  },
]

const WAYS: ReadonlyArray<OptionOf<Draft['way']>> = [
  {
    value: 'app',
    icon: 'inbox',
    name: 'Dans l’app',
    about: 'Les messages restent dans l’app. Aucun envoi vers un service externe.',
  },
  {
    value: 'push',
    icon: 'smartphone',
    name: 'Notifications sur cet appareil',
    about: 'Les alertes passent par le service de notification de ton appareil.',
  },
  {
    value: 'ntfy',
    icon: 'send',
    name: 'Mon serveur ntfy',
    about: 'Les messages sont envoyés à l’adresse de ton serveur.',
  },
]

const COUNTS = CoachPrefsJson.fields.max_per_day.literals

// It speaks of the morning's check and of the goals: without either it has nothing to say
export const hasCoach = (features: ReadonlyArray<Feature>) =>
  features.includes('today') || features.includes('goals')

// What it may speak of, with the parts that are on
const reasonsSaid = (features: ReadonlyArray<Feature>) =>
  `Pour ${namesSaid(
    [
      ...(features.includes('today') ? ['une séance concernée par le bilan du matin'] : []),
      ...(features.includes('goals')
        ? ['un objectif prioritaire en retard', 'un bilan du soir à compléter']
        : []),
    ],
    'ou'
  )}.`

const failedSaid = ({ at, status }: NonNullable<CoachView['failed']>) =>
  status === null
    ? `Le message du ${when(at)} est resté sans réponse.`
    : `Le message du ${when(at)} a été refusé (réponse ${status}).`

const Status = <M>(h: Html.H<M>, icon: IconName, words: string) =>
  h.p
    .class('said-done')
    .attr('role', 'status')
    .children(Icon(h, icon, 18), words)

type Message = typeof PrefsMessage.Type
type H = Html.H<Message>

// Two of the ways take the focus when the browser has answered
const radioOf = (h: H, value: string) => {
  if (value === 'app') {
    return h.input.ref(InApp)
  }
  return value === 'push' ? h.input.ref(OnDevice) : h.input
}

const Options = <V extends string>(
  h: H,
  group: {
    readonly name: string
    readonly legend: string
    // The sheet's own title says it already
    readonly titled?: boolean
    readonly options: ReadonlyArray<OptionOf<V>>
    readonly value: V
    readonly picked: (value: V) => Message
  }
) =>
  h.fieldset.class('coach-options').children(
    h.legend
      .class(group.titled === true ? 'sr-only' : 'card-title coach-legend')
      .children(group.legend),
    Arr.map(group.options, ({ value, icon, name, about }) =>
      h.label
        .key(value)
        .class('coach-option')
        .children(
          radioOf(h, value)
            .class('sr-only')
            .attrs({ type: 'radio', name: group.name, value })
            .checked(group.value === value)
            .on('change', group.picked(value)),
          h.span.class('coach-dot').attr('aria-hidden', 'true'),
          h.span(h.strong(Icon(h, icon, 18), name), h.small(about))
        )
    )
  )

// The choices are not there yet, or never: their first sheet alone
const Waiting = <C extends View.Children<Message>>(h: H, inside: C) =>
  h.section.class('card').children(h.h2('Le coach'), ...inside)

// The same button whatever is said over it: it keeps the focus
const StayInApp = (h: H) =>
  h.button
    .key('stay')
    .class('link')
    .attr('type', 'button')
    .on('click', PrefsMessage.ClickedStay())
    .children('Rester dans l’app')

// Who relays the notifications, before the browser is asked
const Notice = (h: H, asking: boolean) =>
  h.div.class('coach-notice').children(
    h.p.class('kicker').children(Icon(h, 'shield-check', 18), 'Avant d’activer'),
    h.h3.class('card-title').children('Par où passent les alertes\u00A0?'),
    h.p
      .class('dose-text')
      .children(
        'Les notifications chiffrées passent par un service de relais, par exemple celui d’Apple ou de Google. Ce service peut voir quand elles sont envoyées. Leur contenu peut aussi s’afficher sur ton écran verrouillé.'
      ),
    h.p
      .class('sub')
      .children(
        'Si tu continues, ton navigateur te demandera ton autorisation. Tu peux aussi garder les messages dans l’app.'
      ),
    h.div.class('coach-actions').children(
      h.button
        .class('primary')
        .attrs({ type: 'button', 'aria-disabled': held(asking) })
        .on('click', PrefsMessage.ClickedAsk())
        .children('Demander l’autorisation'),
      StayInApp(h)
    )
  )

// In its place once the browser has them blocked: only its own settings can allow them
const Blocked = (h: H) =>
  h.div
    .class('coach-notice')
    .children(
      h.h3.class('card-title').children('Notifications bloquées dans ce navigateur.'),
      h.p
        .class('dose-text')
        .children('Pour les recevoir ici, autorise les notifications dans les réglages du site.'),
      h.div.class('coach-actions').children(StayInApp(h))
    )

// What the browser is to the notifications, under their choice
const PushState = (h: H, browser: Browser) => {
  switch (browser._tag) {
    case 'On': {
      return [
        Status(h, 'circle-check', 'Notifications activées sur cet appareil.'),
        h.div
          .class('coach-actions')
          .children(
            h.button
              .ref(Stop)
              .class('link')
              .attr('type', 'button')
              .on('click', PrefsMessage.ClickedStop())
              .children('Désactiver les notifications')
          ),
      ]
    }
    case 'Never': {
      return [
        Status(
          h,
          'info',
          'Les notifications ne passent pas ici. Sur iPhone, elles passent par Health ajouté à l’écran d’accueil depuis Safari.'
        ),
        h.div.class('coach-actions').children(StayInApp(h)),
      ]
    }
    case 'Asking':
    case 'Off': {
      return Notice(h, browser._tag === 'Asking')
    }
    case 'Blocked': {
      return Blocked(h)
    }
    case 'Refused':
    case 'Unread': {
      return false
    }
  }
}

const Frequency = (h: H, draft: Draft, quiet: boolean, wrong: Field | null) => {
  const changed = (some: Partial<Draft>) => PrefsMessage.Changed({ draft: { ...draft, ...some } })
  return h.div.class('card').children(
    h.h3('Fréquence'),
    h.label.class('dose-field').children(
      'Maximum de messages par jour',
      h.select
        .attr('name', 'max_per_day')
        .value(String(draft.max_per_day))
        .on('change', ({ value }) =>
          changed({
            max_per_day: Arr.findFirst(COUNTS, (count) => String(count) === value).pipe(
              Option.getOrElse(() => draft.max_per_day)
            ),
          })
        )
        .children(
          Arr.map(COUNTS, (count) =>
            h.option
              .key(String(count))
              .attr('value', String(count))
              .children(count === 0 ? '0 · Aucun message' : String(count))
          )
        )
    ),
    draft.max_per_day === 0 &&
      Status(h, 'bell-off', 'Avec cette limite, aucun message ne sera envoyé.'),
    h.div.class('coach-hours').children(
      h.label.class('dose-field').children(
        'Silence de',
        h.input
          .ref(From)
          .attrs({
            type: 'time',
            name: 'quiet_from',
            'aria-invalid': wrong === 'quiet_from' ? 'true' : undefined,
          })
          .value(draft.quiet_from)
          .on('input', ({ value }) => changed({ quiet_from: value }))
      ),
      h.label.class('dose-field').children(
        'Jusqu’à',
        h.input
          .ref(To)
          .attrs({
            type: 'time',
            name: 'quiet_to',
            'aria-invalid': wrong === 'quiet_to' ? 'true' : undefined,
          })
          .value(draft.quiet_to)
          .on('input', ({ value }) => changed({ quiet_to: value }))
      )
    ),
    h.p.class('sub').children('Heure de Paris. Les heures calmes peuvent passer minuit.'),
    quiet && Status(h, 'moon-star', 'Heures calmes en cours.')
  )
}

const Way = (
  h: H,
  draft: Draft,
  {
    browser,
    failed,
    wrong,
  }: {
    readonly browser: Browser
    readonly failed: CoachView['failed']
    readonly wrong: Field | null
  }
) =>
  h.div.class('card').children(
    Options(h, {
      name: 'coach-way',
      legend: 'Où recevoir les messages\u00A0?',
      options: WAYS,
      value: draft.way,
      picked: (way) => PrefsMessage.Changed({ draft: { ...draft, way } }),
    }),
    draft.way === 'ntfy' && [
      h.label.class('dose-field').children(
        'Adresse de ton serveur ntfy',
        h.input
          .ref(Address)
          .attrs({
            type: 'url',
            placeholder: 'https://ntfy.example/mon-coach',
            'aria-invalid': wrong === 'address' ? 'true' : undefined,
          })
          .value(draft.address)
          .on('input', ({ value }) => PrefsMessage.Changed({ draft: { ...draft, address: value } }))
      ),
      h.p
        .class('sub')
        .children(
          'Choisis une adresse que tu contrôles. Le serveur recevra le contenu des messages.'
        ),
    ],
    draft.way === 'push' && PushState(h, browser),
    browser._tag === 'Refused' &&
      Status(
        h,
        'info',
        draft.way === 'app'
          ? 'Autorisation refusée. Tes messages restent dans l’app.'
          : 'Autorisation refusée.'
      ),
    failed !== null && Status(h, 'info', failedSaid(failed))
  )

export const CoachPrefsForm = Html.component({
  name: 'CoachPrefs',
  props: Schema.Struct({ features: Schema.Array(Feature) }),
  model: Schema.Struct({
    // What was changed and not kept yet; null: the server's
    draft: Schema.NullOr(DraftJson),
    save: SaveJson,
    browser: BrowserJson,
  }),
  message: PrefsMessage,
  queries: { coach: { query: GetCoach, args: () => ({}) } },
  restore: false,
}).make({
  init: () => ({ draft: null, save: SaveJson.Idle(), browser: BrowserJson.Unread() }),
  update: ($, message) => {
    const { browser, save } = $.model
    const kept = Option.getOrUndefined(AsyncResult.value($.queries.coach))
    if (kept === undefined) {
      return $.model
    }
    const draft = $.model.draft ?? draftOf(kept.prefs)
    const inApp: Draft = { ...draft, way: 'app' }
    return PrefsMessage.match(message, {
      Changed: ({ draft: next }) =>
        $.evolve({
          draft: next,
          save: SaveJson.Idle(),
          // Refused stays said until the way changes: it is not to be asked again
          browser:
            browser._tag === 'Refused' && next.way !== draft.way ? BrowserJson.Blocked() : browser,
        }),
      Submitted: () => {
        if (save._tag === 'Saving') {
          return $.model
        }
        const prefs = draft.mode === 'off' ? { ...kept.prefs, mode: draft.mode } : prefsOf(draft)
        const lacking = lackingOf(prefs)
        return lacking === null
          ? $.evolve({ save: SaveJson.Saving() }).run(
              SaveCoach.make(prefs).pipe(
                Command.match({
                  onSuccess: () => PrefsMessage.SucceededSave(),
                  onFailure: (error) => PrefsMessage.Failed({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          : $.evolve({
              save: SaveJson.Failed({ field: lacking.field, reason: lacking.message }),
            }).run(FOCUS[lacking.field])
      },
      // What was changed while it was on its way is kept, and still to be saved
      SucceededSave: () =>
        save._tag === 'Saving' ? $.evolve({ draft: null, save: SaveJson.Saved() }) : $.model,
      CameBack: () => $.run(ReadBrowser.make()),
      // Not over its own question, nor over the no it was just told
      ReadBrowser: ({ browser: read }) =>
        browser._tag === 'Asking' || (browser._tag === 'Refused' && read._tag === 'Blocked')
          ? $.model
          : $.evolve({ browser: read }),
      ClickedAsk: () =>
        browser._tag === 'Asking'
          ? $.model
          : $.evolve({ browser: BrowserJson.Asking(), save: SaveJson.Idle() }).run(
              TurnOn.make().pipe(Command.afterRefetch(REFETCH_BUDGET))
            ),
      ClickedStay: () => $.evolve({ draft: inApp, save: SaveJson.Idle() }).run(focusInApp),
      ClickedStop: () =>
        browser._tag === 'On'
          ? $.evolve({ save: SaveJson.Idle() }).run(
              TurnOff.make({ endpoint: browser.endpoint }).pipe(
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          : $.model,
      // On: its way out is ready. Refused, or taken off: the app keeps the messages, unless another browser
      // has them. Put off: nothing changes
      Answered: ({ browser: next }) => {
        const told = $.evolve({ browser: next })
        if (next._tag === 'On') {
          return told.run(focusStop)
        }
        if (next._tag !== 'Refused' && browser._tag !== 'On') {
          return told
        }
        return kept.devices.length > 0
          ? told.run(focusOnDevice)
          : told.evolve({ draft: inApp }).run(focusInApp)
      },
      Failed: ({ reason }) =>
        $.evolve({
          save: SaveJson.Failed({ field: null, reason }),
          browser: browser._tag === 'Asking' ? BrowserJson.Off() : browser,
        }),
    })
  },
  // The browser is read once the choices are there, then each time the page is come back to: its settings may
  // allow them by then, or block them. Some open over a page that is never hidden
  subscriptions: ({ queries }) =>
    AsyncResult.isSuccess(queries.coach)
      ? [
          HtmlSubscription.onVisibility((visible) =>
            visible ? PrefsMessage.CameBack() : undefined
          ),
          HtmlSubscription.onWindow('focus', PrefsMessage.CameBack()),
        ]
      : [],
  view: (h, model) =>
    AsyncResult.match(h.queries.coach, {
      onInitial: () => Waiting(h, [h.div.class('skeleton')]),
      onFailure: () =>
        Waiting(h, [
          h.p.attr('role', 'alert').children('Les réglages du coach ne se chargent pas.'),
        ]),
      onSuccess: ({ value: { prefs, quiet, devices, failed } }) => {
        const { save } = model
        const wrong = save._tag === 'Failed' ? save.field : null
        const draft = model.draft ?? draftOf(prefs)
        const isOff = draft.mode === 'off'
        // Known to the server too, or it is to be asked for again
        const browser =
          model.browser._tag === 'On' && !devices.includes(model.browser.endpoint)
            ? BrowserJson.Off()
            : model.browser
        const nowhere = !isOff && draft.way === 'push' && devices.length === 0
        return h.form
          .class('coach-prefs')
          .attrs({ novalidate: '', 'data-off': isOff ? 'true' : undefined })
          .on('submit', PrefsMessage.Submitted())
          .children(
            h.div.children(
              h.div.class('card').children(
                h.h2('Le coach'),
                h.p
                  .class('dose-text')
                  .children(
                    isOff
                      ? 'Le coach est coupé. Tu peux toujours ouvrir le bilan du soir.'
                      : 'Choisis quand et comment le coach peut te prévenir.'
                  ),
                Options(h, {
                  name: 'coach-mode',
                  legend: 'Le coach',
                  titled: true,
                  options: MODES,
                  value: draft.mode,
                  picked: (mode) => PrefsMessage.Changed({ draft: { ...draft, mode } }),
                }),
                !isOff &&
                  Fold(h, { icon: null, words: 'Quand peut-il me prévenir\u00A0?' }, [
                    h.p.class('dose-text').children(reasonsSaid(h.props.features)),
                    h.p.class('sub').children('Un même rappel ne revient pas dans la journée.'),
                  ])
              ),
              !isOff && Frequency(h, draft, quiet, wrong)
            ),
            h.div.children(
              !isOff && Way(h, draft, { browser, failed, wrong }),
              ErrorLine(h, save._tag === 'Failed' ? save.reason : null),
              save._tag === 'Saved' && Status(h, 'circle-check', 'Réglages enregistrés.'),
              h.div.class('coach-actions').children(
                !nowhere &&
                  h.button
                    .class('primary')
                    .attrs({ type: 'submit', 'aria-disabled': held(save._tag === 'Saving') })
                    .children(Icon(h, 'check', 18), 'Enregistrer'),
                h.a
                  .class('back')
                  .attr('href', AppRoute.Home.href())
                  .children(Icon(h, 'arrow-left', 18), 'Retour à ma journée')
              )
            )
          )
      },
    }),
})
