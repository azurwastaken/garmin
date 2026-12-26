import { Array as Arr, DateTime, Layer, Option, Order, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, UiRpc, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { WebRpcs } from '../../api/rpcs.ts'
import type { GrantView } from '../../oauth/oauth.ts'
import { Icon } from '../kit/icons.ts'
import { GetAccess } from '../queries/get-access.ts'
import { AccessTag } from '../queries/tags.ts'
import { AppRoute } from '../routes.ts'
import { Api } from '../rpc.ts'

// The applications allowed on the MCP (OAuth): who reads, what an access can do, each revocable,
// and how to connect one

// The date and the time are written apart and joined here: what an ICU puts between them varies,
// and the server's HTML and the browser's render must agree
const PARIS = { locale: 'fr-FR', timeZone: 'Europe/Paris' } as const
const dayOf = DateTime.format({ ...PARIS, day: 'numeric', month: 'short', year: 'numeric' })
const dateOf = DateTime.format({ ...PARIS, day: 'numeric', month: 'short' })
const timeOf = DateTime.format({ ...PARIS, hour: '2-digit', minute: '2-digit' })

const day = (iso: string) => Option.match(DateTime.make(iso), { onNone: () => iso, onSome: dayOf })
// The last use, without its year: a grant unused for 30 days is gone
const when = (iso: string) =>
  Option.match(DateTime.make(iso), {
    onNone: () => iso,
    onSome: (at) => `${dateOf(at)} à ${timeOf(at)}`,
  })

// The last one in first
const byUse = Order.mapInput(Order.flip(Order.String), (grant: GrantView) => grant.used_at)

// Who reads the data, the last one in named
export const leadOf = (grants: ReadonlyArray<GrantView>) =>
  Arr.match(Arr.sort(grants, byUse), {
    onEmpty: () =>
      'Aucune application ne lit tes données pour l’instant. Trois gestes suffisent pour y brancher Claude.',
    onNonEmpty: ([last, ...rest]) =>
      rest.length === 0
        ? `${last.client_name} lit tes données, dernier accès le ${when(last.used_at)}.`
        : `${rest.length + 1} applications lisent tes données, ${last.client_name} en dernier, le ${when(last.used_at)}.`,
  })

const AccessPageMessage = UiSchema.TaggedEnum({
  ClickedRevoke: { id: Schema.String },
  SucceededRevokeAccess: {},
  FailedRevokeAccess: {},
})

// One run per grant, so that each row's button is held on its own
class RevokeAccess extends UiRpc.CommandService<RevokeAccess>()('access/RevokeAccess', {
  group: WebRpcs,
  client: Api,
  tag: 'RevokeAccess',
  runGroup: ['id'],
  invalidates: () => [AccessTag],
}) {}

const AccessPageNoDeps = Html.component({
  name: 'AccessPage',
  model: Schema.Struct({ failed: Schema.Boolean }),
  message: AccessPageMessage,
  queries: { access: { query: GetAccess, args: () => ({}) } },
}).make({
  init: () => ({ failed: false }),
  update: {
    // The answer waits for the list read again: the row's button stays held until the row is gone
    ClickedRevoke: ($, { id }) =>
      $.evolve({ failed: false }).run(
        RevokeAccess.make({ id }).pipe(
          Command.match({
            onSuccess: () => AccessPageMessage.SucceededRevokeAccess(),
            onFailure: () => AccessPageMessage.FailedRevokeAccess(),
          }),
          Command.afterRefetch('5 seconds')
        )
      ),
    SucceededRevokeAccess: ($) => $.model,
    FailedRevokeAccess: ($) => $.evolve({ failed: true }),
  },
  head: () => [Head.title('Accès pour Claude')],
  view: (h, model) => {
    const head = (lead: string | false) =>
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
            h.h1('Accès pour Claude'),
            lead !== false && h.p.class('lead').children(lead)
          )
        )
    // The command and the two gestures after it
    const flow = (mcp: string) =>
      h.ol
        .class('flow')
        .children(
          h.li(
            h.p('Dans un terminal, ajoute Health à Claude Code.'),
            h.pre.children(h.code(`claude mcp add --transport http health ${mcp}`))
          ),
          h.li(
            h.p(
              'Dans Claude Code, tape ',
              h.code('/mcp'),
              ', puis choisis « Authenticate » sur health.'
            )
          ),
          h.li(
            h.p(
              'Ton navigateur s’ouvre ici. Tu autorises, et l’application apparaît dans cette liste.'
            )
          )
        )
    const can = h.section
      .class('can')
      .children(
        h.h2('Ce qu’un accès permet'),
        h.ul(
          h.li(Icon(h, 'book-open'), 'Lire tes nuits, tes séances, tes repas et tes pesées.'),
          h.li(
            Icon(h, 'pencil'),
            'Noter ce que tu lui dis, au journal, aux repas ou dans ta mémoire.'
          ),
          h.li(
            Icon(h, 'watch'),
            'Envoyer une séance ou un parcours sur ta montre, quand tu le lui demandes.'
          ),
          h.li(
            Icon(h, 'lock'),
            h.span(
              'Ton mot de passe reste dans ton navigateur, Claude ne le voit pas. ',
              h.a.attr('href', AppRoute.Password.href()).children('Le changer'),
              ' coupe tous les accès d’un coup.'
            )
          )
        )
      )
    return h.main.class('accounts-page', 'access-page').children(
      AsyncResult.match(h.queries.access, {
        onInitial: () => [head(false), h.div.class('skeleton')],
        onFailure: () => [
          head(false),
          h.p.attr('role', 'alert').children('Les accès ne se chargent pas.'),
        ],
        onSuccess: ({ value: { grants, mcp } }) =>
          Arr.isReadonlyArrayEmpty(grants)
            ? [
                head(leadOf(grants)),
                h.section.class('card', 'connect').children(h.h2('Connecter Claude'), flow(mcp)),
                can,
              ]
            : [
                head(leadOf(grants)),
                h.ul.class('card', 'accounts', 'grants').children(
                  Arr.map(Arr.sort(grants, byUse), (grant) =>
                    h.li
                      .key(grant.id)
                      .class('grant')
                      .children(
                        h.span.class('account-mark').children(Icon(h, 'key-round')),
                        h.span
                          .class('account-name')
                          .children(
                            h.strong(grant.client_name),
                            h.small(`Dernier accès le ${when(grant.used_at)}`),
                            h.small(
                              `Autorisée le ${day(grant.created_at)} depuis ${grant.redirect_host}`
                            )
                          ),
                        h.button
                          .class('icon-button')
                          .attr('aria-label', `Révoquer ${grant.client_name}`)
                          .disabled(h.isRunning(RevokeAccess, { id: grant.id }))
                          .on('click', AccessPageMessage.ClickedRevoke({ id: grant.id }))
                          .children(Icon(h, 'trash-2'))
                      )
                  )
                ),
                model.failed &&
                  h.p.attr('role', 'alert').children('L’accès n’a pas pu être révoqué.'),
                can,
                h.details
                  .class('card', 'install')
                  .children(h.summary('Connecter une autre application'), flow(mcp)),
              ],
      })
    )
  },
})

export const AccessPage = AccessPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetAccess.layer, RevokeAccess.layer))
)
