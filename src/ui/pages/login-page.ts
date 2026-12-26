import { Schema } from 'effect'
import { Head } from 'effect/ui'
import type { View } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { AppRoute } from '../routes.ts'

// The app's password (the MCP's too): a plain form posted to /auth/login, which sets the session
// and redirects (see server/session.ts)

// The frame of the pages before a session (the first visit's too): the morning's sky, a sun
// rising over its line, the hello in the voice, one form
const Sunrise = <M>(h: Html.H<M>) =>
  h.svg
    .class('sunrise')
    .attrs({ viewBox: '0 0 120 64', 'aria-hidden': 'true' })
    .children(
      h.g.class('sun').children(
        h.circle.class('sun-disc').attrs({ cx: '60', cy: '56', r: '20' }),
        h.path.class('sun-rays').attrs({
          d: 'M60 22v-12M36 32l-8-8M84 32l8-8M26 52h-12M94 52h12',
        })
      ),
      h.line.class('sun-line').attrs({ x1: '4', y1: '56', x2: '116', y2: '56' })
    )

export const Bare = <M, Children extends View.Children<M>>(
  h: Html.H<M>,
  words: { readonly page: 'login' | 'setup'; readonly title: string; readonly lead: string },
  children: Children
) =>
  h.div
    .class('bare')
    .attr('data-page', words.page)
    .children(
      h.header.class('bare-brand').children('Health'),
      h.main
        .class('bare-body')
        .children(
          Sunrise(h),
          h.div(h.h1(words.title), h.p.class('lead').children(words.lead)),
          children
        )
    )

// What the server refused the last try for: too many of them, or anything else a wrong password
const refusalOf = (error: string | undefined) => {
  if (error === undefined) {
    return
  }
  return error === 'busy' ? 'Trop d’essais : réessaie dans une minute.' : 'Mot de passe refusé.'
}

export const LoginPage = Html.component({
  name: 'LoginPage',
  props: Schema.Struct({ route: AppRoute.subset(['Login']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Connexion')],
  view: (h) => {
    const { error, next } = h.props.route.search
    const refusal = refusalOf(error)
    return Bare(
      h,
      { page: 'login', title: 'Bonjour.', lead: 'Ton mot de passe, et ta journée est là.' },
      [
        h.form
          .class('stack')
          .attrs({ method: 'post', action: '/auth/login' })
          .children(
            h.input.attrs({ type: 'hidden', name: 'next', value: next ?? '/' }),
            h.label(
              'Mot de passe',
              h.input.attrs({
                type: 'password',
                name: 'password',
                autocomplete: 'current-password',
                autofocus: '',
                required: '',
              })
            ),
            refusal !== undefined && h.div.class('error').attr('role', 'alert').children(refusal),
            h.button.class('primary').attr('type', 'submit').children('Entrer')
          ),
        h.p.class('note').children('Le même que celui donné à Claude.'),
      ]
    )
  },
})
