import { Schema, Record as Rec } from 'effect'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { AppRoute } from '../routes.ts'

import { Bare } from './login-page.ts'

// The first visit: choose the app's password (the MCP's too). Only while there is none (see
// server/gate.ts); a plain form posted to /auth/setup (see server/session.ts).

const ERRORS: Record<string, string> = {
  empty: 'Choisis un mot de passe.',
  mismatch: 'Les deux mots de passe diffèrent.',
}

export const SetupPage = Html.component({
  name: 'SetupPage',
  props: Schema.Struct({ route: AppRoute.subset(['Setup']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Mot de passe')],
  view: (h) => {
    const { error } = h.props.route.search
    // Own keys only: not `__proto__` and the like
    const message = error !== undefined && Rec.has(ERRORS, error) ? ERRORS[error] : undefined
    return Bare(
      h,
      {
        page: 'setup',
        title: 'Bienvenue.',
        lead: 'Choisis le mot de passe de Health. Il protège tes données, et Claude s’en sert pour les lire.',
      },
      [
        h.form
          .class('stack')
          .attrs({ method: 'post', action: '/auth/setup' })
          .children(
            h.label(
              'Mot de passe',
              h.input.attrs({
                type: 'password',
                name: 'password',
                autocomplete: 'new-password',
                autofocus: '',
                required: '',
              })
            ),
            h.label(
              'Encore',
              h.input.attrs({
                type: 'password',
                name: 'again',
                autocomplete: 'new-password',
                required: '',
              })
            ),
            message !== undefined && h.div.class('error').attr('role', 'alert').children(message),
            h.button.class('primary').attr('type', 'submit').children('Choisir')
          ),
        h.p
          .class('note')
          .children(
            'Seule son empreinte est gardée, sur le serveur. Ensuite, tu connectes ta montre Garmin.'
          ),
      ]
    )
  },
})
