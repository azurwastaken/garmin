import { Schema, Record as Rec } from 'effect'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'

// A new app password, for the current one: a plain form posted to /auth/password, which answers
// with a redirect back here (see server/session.ts)

const ERRORS: Record<string, string> = {
  empty: 'Choisis un nouveau mot de passe.',
  mismatch: 'Les deux nouveaux mots de passe diffèrent.',
  wrong: 'Mot de passe actuel refusé.',
  throttled: 'Trop d’essais : réessaie dans une minute.',
}

export const PasswordPage = Html.component({
  name: 'PasswordPage',
  props: Schema.Struct({ route: AppRoute.subset(['Password']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Mot de passe')],
  view: (h) => {
    const { changed, error } = h.props.route.search
    // Own keys only: not `__proto__` and the like
    const message = error !== undefined && Rec.has(ERRORS, error) ? ERRORS[error] : undefined
    return h.main.class('password-page').children(
      h.header
        .class('page-head')
        .children(
          h.div(
            h.p
              .class('kicker', 'settings-back')
              .children(
                h.a
                  .attr('href', AppRoute.Settings.href())
                  .children(Icon(h, 'chevron-left', 16), 'Réglages')
              ),
            h.h1('Mot de passe'),
            h.p
              .class('lead')
              .children(
                'Celui de Health et de Claude. Le changer déconnecte tes autres navigateurs, et Claude devra se reconnecter.'
              )
          )
        ),
      h.section.class('card').children(
        h.form
          .class('stack')
          .attrs({ method: 'post', action: '/auth/password' })
          .children(
            h.label(
              'Mot de passe actuel',
              h.input.attrs({
                type: 'password',
                name: 'current',
                autocomplete: 'current-password',
                required: '',
              })
            ),
            h.label(
              'Nouveau',
              h.input.attrs({
                type: 'password',
                name: 'password',
                autocomplete: 'new-password',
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
            changed !== undefined &&
              h.p
                .class('note')
                .attr('role', 'status')
                .children(h.span.class('status', 'good').children('Mot de passe changé.')),
            h.button.class('primary').attr('type', 'submit').children('Changer')
          )
      )
    )
  },
})
