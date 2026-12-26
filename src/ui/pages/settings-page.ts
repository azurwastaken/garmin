import { Schema, Layer, Array as Arr } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, UiRpc, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import {
  DEFAULT_HOME,
  Feature,
  FEATURE_LABELS,
  FEATURES,
  Home,
  HOMES,
  Theme,
  THEMES,
} from '../../features.ts'
import type { SettingsJson } from '../../features.ts'
import { GetSettings, SettingsTag } from '../queries/get-settings.ts'
import { Api } from '../rpc.ts'

// The settings: the app's look and its optional parts, saved on each change

const THEME_LABELS: Record<Theme, { readonly name: string; readonly about: string }> = {
  classic: { name: 'Classique', about: 'Clair ou sombre selon le système, coins arrondis.' },
  paper: {
    name: 'Papier',
    about:
      'Encre sur papier, clair ou sombre selon le système : titres en serif, filets, angles droits.',
  },
  hologram: {
    name: 'Hologramme',
    about:
      'Toujours sombre : noir, traits de glace, grands chiffres, et un seul rouge pour ce qui cloche.',
  },
}

const HOME_LABELS: Record<Home, { readonly name: string; readonly about: string }> = {
  dial: { name: 'Cadran', about: 'Ta journée en horloge, l’action du moment au centre.' },
  thread: { name: 'Fil', about: 'Le coach te parle, puis ta journée se lit de haut en bas.' },
  board: { name: 'Tableau', about: 'Tes chiffres et leurs tendances d’un coup d’œil.' },
}

const SettingsPageMessage = UiSchema.TaggedEnum({
  SelectedTheme: { theme: Theme },
  SelectedHome: { home: Home },
  ToggledFeature: { feature: Feature, on: Schema.Boolean },
  SucceededSaveSettings: {},
  FailedSaveSettings: {},
})

// Every page reads the settings again once they are saved: the nav, the stylesheet
class SaveSettings extends UiRpc.CommandService<SaveSettings>()('settings/SaveSettings', {
  group: WebRpcs,
  client: Api,
  tag: 'SaveSettings',
  invalidates: () => [SettingsTag],
}) {}

const SettingsPageNoDeps = Html.component({
  name: 'SettingsPage',
  model: Schema.Struct({ failed: Schema.Boolean }),
  message: SettingsPageMessage,
  queries: { settings: { query: GetSettings, args: () => ({}) } },
}).make({
  init: () => ({ failed: false }),
  update: ($, message) => {
    const settings = AsyncResult.isSuccess($.queries.settings)
      ? $.queries.settings.value
      : undefined
    const save = (next: SettingsJson) =>
      $.evolve({ failed: false }).run(
        SaveSettings.make(next).pipe(
          Command.match({
            onSuccess: () => SettingsPageMessage.SucceededSaveSettings(),
            onFailure: () => SettingsPageMessage.FailedSaveSettings(),
          })
        )
      )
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
      SucceededSaveSettings: () => $.model,
      FailedSaveSettings: () => $.evolve({ failed: true }),
    })
  },
  head: () => [Head.title('Réglages')],
  view: (h, model) =>
    h.main(
      h.h1('Réglages'),
      AsyncResult.match(h.queries.settings, {
        onInitial: () => h.p.class('muted').children('Chargement…'),
        onFailure: () => h.p.attr('role', 'alert').children('Les réglages ne se chargent pas.'),
        onSuccess: ({ value: settings }) =>
          h.div.class('settings').children(
            h.section.class('card').children(
              h.h2('Apparence'),
              h.fieldset.class('choices').children(
                h.legend('Thème'),
                Arr.map(THEMES, (theme) =>
                  h.label
                    .key(theme)
                    .class('choice')
                    .children(
                      h.input
                        .attrs({ type: 'radio', name: 'theme', value: theme })
                        .checked(settings.theme === theme)
                        .on('change', SettingsPageMessage.SelectedTheme({ theme })),
                      h.span(
                        h.strong(THEME_LABELS[theme].name),
                        h.small.class('muted').children(THEME_LABELS[theme].about)
                      )
                    )
                )
              )
            ),
            h.section.class('card').children(
              h.h2('Page d’accueil'),
              h.fieldset.class('choices').children(
                h.legend('Disposition'),
                Arr.map(HOMES, (home) =>
                  h.label
                    .key(home)
                    .class('choice')
                    .children(
                      h.input
                        .attrs({ type: 'radio', name: 'home', value: home })
                        .checked((settings.home ?? DEFAULT_HOME) === home)
                        .on('change', SettingsPageMessage.SelectedHome({ home })),
                      h.span(
                        h.strong(HOME_LABELS[home].name),
                        h.small.class('muted').children(HOME_LABELS[home].about)
                      )
                    )
                )
              )
            ),
            h.section.class('card').children(
              h.h2('Fonctions'),
              h.p
                .class('muted')
                .children(
                  'Chacune ajoute ses pages et ses outils MCP. Éteinte, elle disparaît des deux ; ses données restent.'
                ),
              h.fieldset.class('choices').children(
                h.legend('Fonctions optionnelles'),
                Arr.map(FEATURES, (feature) =>
                  h.label
                    .key(feature)
                    .class('choice')
                    .children(
                      h.input
                        .attrs({ type: 'checkbox', name: feature })
                        .checked(settings.features.includes(feature))
                        .on('change', ({ checked }) =>
                          SettingsPageMessage.ToggledFeature({ feature, on: checked })
                        ),
                      h.span(
                        h.strong(FEATURE_LABELS[feature].name),
                        h.small.class('muted').children(FEATURE_LABELS[feature].about)
                      )
                    )
                )
              )
            ),
            model.failed &&
              h.p.attr('role', 'alert').children('Les réglages n’ont pas pu être enregistrés.')
          ),
      })
    ),
})

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetSettings.layer, SaveSettings.layer))
)
