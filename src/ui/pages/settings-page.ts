import { Effect, Schema, Array as Arr, pipe } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Head, UiRpc, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import {
  Feature,
  FEATURE_LABELS,
  FEATURES,
  Home,
  homeOf,
  HOMES,
  SettingsJson,
  Theme,
  THEMES,
} from '../../features.ts'
import { CoachPrefsForm, hasCoach } from '../coach/prefs-form.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { TitleAlone } from '../last-read.ts'
import type { PlaceKey } from '../nav.ts'
import { GetSettings, SettingsTag } from '../queries/get-settings.ts'
import { AppRoute } from '../routes.ts'
import { Api, REFETCH_BUDGET } from '../rpc.ts'
import { WeatherCard } from '../weather/weather-card.ts'

// The settings, the most fun first: how the app looks, what it follows, then the account. Each
// change is saved at once, and the page says how the save went.

const HOME_LABELS: Record<Home, { readonly name: string; readonly about: string }> = {
  dial: { name: 'Cadran', about: 'Ta journée comme une horloge.' },
  thread: { name: 'Fil', about: 'Le coach te parle, puis la journée défile.' },
  board: { name: 'Tableau', about: 'Tous tes chiffres d’un coup d’œil.' },
}

// `classic` is the app's own look, named after it
const THEME_LABELS: Record<Theme, { readonly name: string; readonly about: string }> = {
  classic: { name: 'Health', about: 'Papier chaud et cartes blanches.' },
  paper: { name: 'Papier', about: 'Encre, filets et angles droits.' },
  pastel: { name: 'Pastel', about: 'Tout en rondeurs, une couleur par page.' },
  track: { name: 'Piste', about: 'Titres de dossard et jaune fluo.' },
  aurora: { name: 'Aurore', about: 'Toujours la nuit, lueurs du nord.' },
  hologram: { name: 'Hologramme', about: 'Toujours noir, traits de glace.' },
  refuge: { name: 'Refuge', about: 'Un lac dans les sapins, à la lumière de l’heure.' },
}

// What makes someone want each part, in the order of the five places
const WANT: Record<Feature, string> = {
  today: 'L’accueil s’ouvre sur ta journée, de la nuit passée à la séance qui vient.',
  memory: 'Tout ce qu’il ne faut pas oublier, rappelé le bon jour.',
  journal: 'Une douleur, un ressenti, notés pour que Claude s’en souvienne.',
  strength: 'Un programme de renfo, ses séances guidées et ton carnet.',
  nutrition: 'Tes repas en photo ou en une phrase, ton poids lissé, tes compléments.',
  caffeine: 'Chaque café compté, et l’heure où il commence à te coûter ta nuit.',
  sleep: 'Ce qui va avec tes meilleures nuits, et ce qui les abîme.',
  body: 'Une douleur posée sur un corps en 3D, suivie jour après jour.',
  blood: 'Tes prises de sang lues pour toi, et ce qui a vraiment changé.',
  goals: 'Un but, une méthode proposée par Claude, tes jours tenus.',
  game: 'Un niveau par domaine, tes records et tes hauts faits, calculés sur ce que tu fais.',
  experiments: 'Un changement à la fois, comparé à tes propres mesures.',
  races: 'Tes courses en 3D, l’allure à tenir, le parcours sur ta montre.',
}

interface Group {
  readonly place: PlaceKey
  readonly label: string
  readonly icon: IconName
  readonly features: Arr.NonEmptyReadonlyArray<Feature>
}

// The parts grouped as the places that show them
export const GROUPS: ReadonlyArray<Group> = [
  { place: 'day', label: 'Jour', icon: 'sun', features: ['today', 'memory', 'journal'] },
  { place: 'sport', label: 'Sport', icon: 'activity', features: ['strength'] },
  { place: 'meals', label: 'Repas', icon: 'utensils', features: ['nutrition', 'caffeine'] },
  { place: 'health', label: 'Santé', icon: 'heart-pulse', features: ['sleep', 'body', 'blood'] },
  {
    place: 'ahead',
    label: 'Cap',
    icon: 'compass',
    features: ['goals', 'game', 'experiments', 'races'],
  },
]

const HOME_WORDS: Record<Home, string> = {
  dial: 'en cadran',
  thread: 'en fil',
  board: 'en tableau',
}

// What the settings come to today, in the coach's words
export const leadOf = (settings: SettingsJson) => {
  const look = `Ta journée s’ouvre ${HOME_WORDS[homeOf(settings)]}, dans le thème ${
    THEME_LABELS[settings.theme].name
  }.`
  const on = Arr.filter(FEATURES, (feature) => settings.features.includes(feature)).length
  if (on === 0) {
    return `${look} Pour l’instant, Health ne suit que ta montre.`
  }
  if (on === FEATURES.length) {
    return `${look} Health suit tout pour toi.`
  }
  return `${look} Health suit ${on === 1 ? 'une partie' : `${on} parties`} sur ${FEATURES.length} pour toi.`
}

const SettingsPageMessage = UiSchema.TaggedEnum({
  SelectedTheme: { theme: Theme },
  SelectedHome: { home: Home },
  ToggledFeature: { feature: Feature, on: Schema.Boolean },
  SucceededSaveSettings: {},
  FailedSaveSettings: {},
  FadedSaved: {},
})

// Every page reads the settings again once they are saved: the nav, the stylesheet
export class SaveSettings extends UiRpc.CommandService<SaveSettings>()('settings/SaveSettings', {
  group: WebRpcs,
  client: Api,
  tag: 'SaveSettings',
  invalidates: () => [SettingsTag],
}) {}

// « Enregistré » stays a moment, then goes
const Fade = Command.make('Fade', {}, () =>
  Effect.as(Effect.sleep('2500 millis'), SettingsPageMessage.FadedSaved())
)

// How the saves go: none under way (`idle`, `saved` a moment, `failed`), one in flight with what is
// wanted (`sending`), or one in flight and the settings tapped since to send once it is back
// (`behind`)
const Save = Schema.Literals(['idle', 'sending', 'behind', 'saved', 'failed'])
const inFlight = (save: typeof Save.Type) => save === 'sending' || save === 'behind'

// A home's arrangement drawn small: the dial, the thread, the board
const HomeArt = <M>(h: Html.H<M>, home: Home) => {
  const art = h.svg.class('pick-art').attrs({ viewBox: '0 0 120 76', 'aria-hidden': 'true' })
  switch (home) {
    case 'dial': {
      return art.children(
        h.circle.class('art-track').attrs({ cx: '60', cy: '38', r: '25' }),
        h.path.class('art-mark').attrs({ d: 'M38.3 50.5 A25 25 0 0 1 47.5 16.3' }),
        h.circle.class('art-face').attrs({ cx: '60', cy: '38', r: '15' }),
        h.rect.class('art-ink').attrs({ x: '52', y: '34', width: '16', height: '3', rx: '1.5' }),
        h.rect.class('art-soft').attrs({ x: '54', y: '40', width: '12', height: '3', rx: '1.5' }),
        h.circle.class('art-sun').attrs({ cx: '60', cy: '13', r: '3.5' })
      )
    }
    case 'thread': {
      return art.children(
        h.rect.class('art-ink').attrs({ x: '14', y: '12', width: '78', height: '5', rx: '2.5' }),
        h.rect.class('art-ink').attrs({ x: '14', y: '21', width: '56', height: '5', rx: '2.5' }),
        h.line.class('art-thread').attrs({ x1: '18', y1: '38', x2: '18', y2: '68' }),
        h.circle.class('art-sun').attrs({ cx: '18', cy: '40', r: '4' }),
        h.circle.class('art-dot').attrs({ cx: '18', cy: '53', r: '3.5' }),
        h.circle.class('art-dot').attrs({ cx: '18', cy: '66', r: '3.5' }),
        h.rect.class('art-soft').attrs({ x: '30', y: '38.5', width: '60', height: '3', rx: '1.5' }),
        h.rect.class('art-soft').attrs({ x: '30', y: '51.5', width: '46', height: '3', rx: '1.5' }),
        h.rect.class('art-soft').attrs({ x: '30', y: '64.5', width: '54', height: '3', rx: '1.5' })
      )
    }
    case 'board': {
      return art.children(
        h.rect.class('art-tile').attrs({ x: '12', y: '10', width: '46', height: '26', rx: '5' }),
        h.rect.class('art-tile').attrs({ x: '62', y: '10', width: '46', height: '26', rx: '5' }),
        h.rect.class('art-tile').attrs({ x: '12', y: '40', width: '46', height: '26', rx: '5' }),
        h.rect.class('art-tile').attrs({ x: '62', y: '40', width: '46', height: '26', rx: '5' }),
        h.rect.class('art-ink').attrs({ x: '18', y: '17', width: '20', height: '6', rx: '2' }),
        h.rect.class('art-ink').attrs({ x: '68', y: '17', width: '14', height: '6', rx: '2' }),
        h.path.class('art-line').attrs({ d: 'M68 31 L76 27 L84 29 L92 23 L102 25' }),
        h.rect.class('art-mark-fill').attrs({ x: '18', y: '56', width: '4', height: '5' }),
        h.rect.class('art-mark-fill').attrs({ x: '25', y: '51', width: '4', height: '10' }),
        h.rect.class('art-mark-fill').attrs({ x: '32', y: '47', width: '4', height: '14' }),
        h.rect.class('art-ink').attrs({ x: '68', y: '47', width: '24', height: '6', rx: '2' })
      )
    }
  }
}

// A theme as it looks: its own page, ink and mark. Its colours are the theme's own, not the
// current theme's tokens, which would draw every miniature alike (values of public/themes/*.css).
const PREVIEW: Record<
  Theme,
  {
    readonly page: string
    readonly card: string
    readonly edge: string
    readonly ink: string
    readonly soft: string
    readonly mark: string
    readonly face: string
    // The outline of its card: rounded, square, or two corners cut
    readonly panel: string
  }
> = {
  classic: {
    page: '#f3f0e8',
    card: '#ffffff',
    edge: '#ffffff',
    ink: '#17160f',
    soft: '#e9e5da',
    mark: '#e54f1a',
    face: 'Newsreader, Georgia, serif',
    panel: 'M19 32 H101 Q108 32 108 39 V59 Q108 66 101 66 H19 Q12 66 12 59 V39 Q12 32 19 32 Z',
  },
  paper: {
    page: '#f5f5f3',
    card: '#f5f5f3',
    edge: '#0a0a0a',
    ink: '#0a0a0a',
    soft: '#c9c9c5',
    mark: '#0a0a0a',
    face: 'Newsreader, Georgia, serif',
    panel: 'M12 32 H108 V66 H12 Z',
  },
  pastel: {
    page: '#faf5fd',
    card: '#fedfd1',
    edge: '#fedfd1',
    ink: '#241a35',
    soft: '#ffffff',
    mark: '#d90d63',
    face: 'SN Pro, ui-rounded, system-ui, sans-serif',
    panel: 'M23 32 H97 Q108 32 108 43 V55 Q108 66 97 66 H23 Q12 66 12 55 V43 Q12 32 23 32 Z',
  },
  track: {
    page: '#dbfc1e',
    card: '#ffffff',
    edge: '#ffffff',
    ink: '#0b0c0e',
    soft: '#e0e2e4',
    mark: '#0b0c0e',
    face: 'Big Shoulders, Archivo, system-ui, sans-serif',
    panel: 'M14 32 H106 Q108 32 108 34 V64 Q108 66 106 66 H14 Q12 66 12 64 V34 Q12 32 14 32 Z',
  },
  aurora: {
    page: '#0b0b21',
    card: '#161734',
    edge: '#2e3151',
    ink: '#f2f3fb',
    soft: '#414575',
    mark: '#76f4d0',
    face: 'Mona Sans Expanded, Mona Sans, system-ui, sans-serif',
    panel: 'M20 32 H100 Q108 32 108 40 V58 Q108 66 100 66 H20 Q12 66 12 58 V40 Q12 32 20 32 Z',
  },
  hologram: {
    page: '#05080a',
    card: '#0b1115',
    edge: '#2c3b42',
    ink: '#eaf5f9',
    soft: '#2c3b42',
    mark: '#9fdcf0',
    face: 'D-DIN, Bahnschrift, system-ui, sans-serif',
    panel: 'M18 32 H108 V60 L102 66 H12 V38 Z',
  },
  refuge: {
    page: '#0c251e',
    card: '#16352b',
    edge: '#365245',
    ink: '#ffedc5',
    soft: '#365245',
    mark: '#ffcf88',
    face: 'Newsreader, Georgia, serif',
    panel: 'M18 32 H102 Q108 32 108 38 V60 Q108 66 102 66 H18 Q12 66 12 60 V38 Q12 32 18 32 Z',
  },
}

// The themes whose lines end square
const SQUARE: ReadonlyArray<Theme> = ['paper', 'track', 'hologram']

const ThemeArt = <M>(h: Html.H<M>, theme: Theme) => {
  const look = PREVIEW[theme]
  return h.svg
    .class('pick-art')
    .attrs({ viewBox: '0 0 120 76', 'aria-hidden': 'true' })
    .children(
      h.rect.attrs({ width: '120', height: '76', fill: look.page }),
      h.svgText
        .attrs({ x: '12', y: '24', fill: look.ink, 'font-family': look.face, 'font-size': '18' })
        .children('Aa'),
      h.path.attrs({
        d: look.panel,
        fill: look.card,
        stroke: look.edge,
        'stroke-width': '1',
      }),
      h.circle.attrs({
        cx: '30',
        cy: '49',
        r: '9',
        fill: 'none',
        stroke: look.soft,
        'stroke-width': '3.5',
      }),
      h.path.attrs({
        d: 'M21 49 A9 9 0 0 1 36.4 42.6',
        fill: 'none',
        stroke: look.mark,
        'stroke-width': '3.5',
        'stroke-linecap': Arr.contains(SQUARE, theme) ? 'butt' : 'round',
      }),
      h.rect.attrs({ x: '46', y: '43', width: '50', height: '3', fill: look.ink }),
      h.rect.attrs({ x: '46', y: '51', width: '34', height: '3', fill: look.soft })
    )
}

// One choice of a few, drawn: the radio stays a radio, hidden behind its picture
const Pick = <M>(
  h: Html.H<M>,
  choice: {
    readonly name: string
    readonly value: string
    readonly checked: boolean
    readonly label: { readonly name: string; readonly about: string }
    readonly art: ReturnType<typeof ThemeArt<M>>
    readonly message: M
  }
) =>
  h.label
    .key(choice.value)
    .class('pick')
    .children(
      h.input
        .class('sr-only')
        .attrs({ type: 'radio', name: choice.name, value: choice.value })
        .checked(choice.checked)
        .on('change', choice.message),
      choice.art,
      h.span.class('pick-words').children(h.strong(choice.label.name), h.small(choice.label.about)),
      h.span.class('pick-check').children(Icon(h, 'check', 16))
    )

export const SettingsPage = Html.component({
  name: 'SettingsPage',
  model: Schema.Struct({
    save: Save,
    // The settings tapped and not yet saved, drawn instead of the server's; none: the server's
    wanted: Schema.NullOr(SettingsJson),
  }),
  message: SettingsPageMessage,
  queries: { settings: { query: GetSettings, args: () => ({}) } },
  // Back on the page, how the last save went is no longer told
  restore: false,
}).make({
  init: () => ({ save: 'idle' as const, wanted: null }),
  update: ($, message) => {
    const held = AsyncResult.isSuccess($.queries.settings) ? $.queries.settings.value : undefined
    const settings = $.model.wanted ?? held
    // The success waits for the settings read again, so the page never draws the old ones
    const send = (next: SettingsJson) =>
      SaveSettings.make(next).pipe(
        Command.match({
          onSuccess: () => SettingsPageMessage.SucceededSaveSettings(),
          onFailure: () => SettingsPageMessage.FailedSaveSettings(),
        }),
        Command.afterRefetch(REFETCH_BUDGET)
      )
    // One save at a time: what is tapped meanwhile waits for it, and only the latest leaves
    const save = (next: SettingsJson) =>
      inFlight($.model.save)
        ? $.evolve({ save: 'behind', wanted: next })
        : $.evolve({ save: 'sending', wanted: next }).run(send(next))
    return SettingsPageMessage.match(message, {
      SelectedTheme: ({ theme }) =>
        settings === undefined ? $.model : save({ ...settings, theme }),
      SelectedHome: ({ home }) => (settings === undefined ? $.model : save({ ...settings, home })),
      ToggledFeature: ({ feature, on }) =>
        settings === undefined
          ? $.model
          : save({
              ...settings,
              features: Arr.filter(FEATURES, (known) =>
                known === feature ? on : settings.features.includes(known)
              ),
            }),
      SucceededSaveSettings: () =>
        $.model.save === 'behind' && $.model.wanted !== null
          ? $.evolve({ save: 'sending' }).run(send($.model.wanted))
          : $.evolve({ save: 'saved', wanted: null }).run(Fade.make()),
      // The page goes back to what the server holds
      FailedSaveSettings: () => $.evolve({ save: 'failed', wanted: null }),
      // A later save that failed is still told
      FadedSaved: () => ($.model.save === 'saved' ? $.evolve({ save: 'idle' }) : $.model),
    })
  },
  head: () => [Head.title('Réglages')],
  view: (h, model) => {
    const saving = inFlight(model.save)
    // What was tapped is drawn at once, before it is saved
    const shown = pipe(
      h.queries.settings,
      AsyncResult.map((held) => model.wanted ?? held)
    )
    return h.main.class('settings-page').children(
      AsyncResult.match(shown, {
        onInitial: () => [TitleAlone(h, 'Réglages'), h.div.class('skeleton')],
        onFailure: () => [
          TitleAlone(h, 'Réglages'),
          h.p.attr('role', 'alert').children('Les réglages ne se chargent pas.'),
        ],
        onSuccess: ({ value: settings }) => [
          h.header
            .class('page-head')
            .children(h.div(h.h1('Réglages'), h.p.class('lead').children(leadOf(settings)))),
          h.section.class('settings-group').children(
            h.div
              .class('group-head')
              .children(
                h.h2('L’apparence'),
                h.p.class('sub').children('Change quand tu veux, c’est enregistré aussitôt.')
              ),
            h.div.class('group-body').children(
              h.fieldset.class('picks').children(
                h.legend('Ta page d’accueil'),
                Arr.map(HOMES, (home) =>
                  Pick(h, {
                    name: 'home',
                    value: home,
                    checked: homeOf(settings) === home,
                    label: HOME_LABELS[home],
                    art: HomeArt(h, home),
                    message: SettingsPageMessage.SelectedHome({ home }),
                  })
                )
              ),
              h.fieldset.class('picks').children(
                h.legend('Le thème'),
                Arr.map(THEMES, (theme) =>
                  Pick(h, {
                    name: 'theme',
                    value: theme,
                    checked: settings.theme === theme,
                    label: THEME_LABELS[theme],
                    art: ThemeArt(h, theme),
                    message: SettingsPageMessage.SelectedTheme({ theme }),
                  })
                )
              )
            )
          ),
          h.section.class('settings-group').children(
            h.div
              .class('group-head')
              .children(
                h.h2('Ce que Health suit pour toi'),
                h.p
                  .class('sub')
                  .children(
                    'Chaque partie ajoute ses pages et ses outils pour Claude. Éteinte, elle disparaît, ses données restent.'
                  )
              ),
            h.div.class('group-body', 'card', 'switch-board').children(
              Arr.map(GROUPS, (group) =>
                h.div
                  .key(group.place)
                  .class('switch-group')
                  .attr('data-place', group.place)
                  .children(
                    h.h3(Icon(h, group.icon, 18), group.label),
                    h.ul.class('switches').children(
                      Arr.map(group.features, (feature) =>
                        h.li.key(feature).children(
                          h.label.class('switch').children(
                            h.span
                              .class('switch-words')
                              .children(
                                h.strong(FEATURE_LABELS[feature].name),
                                h.small(WANT[feature])
                              ),
                            h.input
                              .attrs({ type: 'checkbox', role: 'switch', name: feature })
                              .checked(settings.features.includes(feature))
                              .on('change', ({ checked }) =>
                                SettingsPageMessage.ToggledFeature({ feature, on: checked })
                              )
                          )
                        )
                      )
                    )
                  )
              )
            )
          ),
          settings.features.includes('today') && WeatherCard(h, { key: 'weather' }),
          hasCoach(settings.features) &&
            CoachPrefsForm(h, { key: 'coach', props: { features: settings.features } }),
          h.section.class('settings-group').children(
            h.div.class('group-head').children(h.h2('Ton compte')),
            h.ul.class('group-body', 'card', 'settings-links').children(
              h.li(
                h.a
                  .attr('href', AppRoute.Garmin.href())
                  .children(
                    Icon(h, 'watch'),
                    h.span(h.strong('Tes comptes'), h.small('Garmin, Withings, Strava et Yazio')),
                    Icon(h, 'chevron-right', 18)
                  )
              ),
              h.li(
                h.a
                  .attr('href', AppRoute.Access.href())
                  .children(
                    Icon(h, 'key-round'),
                    h.span(
                      h.strong('Accès pour Claude'),
                      h.small('Les applications qui lisent tes données')
                    ),
                    Icon(h, 'chevron-right', 18)
                  )
              ),
              h.li(
                h.a
                  .attr('href', AppRoute.Password.href())
                  .children(
                    Icon(h, 'lock'),
                    h.span(h.strong('Mot de passe'), h.small('Celui de Health et de Claude')),
                    Icon(h, 'chevron-right', 18)
                  )
              ),
              // A plain form: the server ends the session and redirects (see server/session.ts)
              h.li(
                h.form
                  .attrs({ method: 'post', action: '/auth/logout' })
                  .children(
                    h.button
                      .attr('type', 'submit')
                      .children(
                        Icon(h, 'log-out'),
                        h.span(h.strong('Se déconnecter'), h.small('Sur ce navigateur'))
                      )
                  )
              )
            )
          ),
        ],
      }),
      // How the last change went, over the bar: being kept, kept (a moment), or not kept. The
      // status is always there, so a reader is told what comes into it.
      h.div
        .class('save-live')
        .attr('role', 'status')
        .children(
          (saving || model.save === 'saved') &&
            h.p
              .class('toast')
              .children(saving ? 'Enregistrement…' : [Icon(h, 'check', 18), h.span('Enregistré.')])
        ),
      model.save === 'failed' &&
        h.p
          .class('toast', 'failed')
          .attr('role', 'alert')
          .children('Les réglages n’ont pas pu être enregistrés.')
    )
  },
})
