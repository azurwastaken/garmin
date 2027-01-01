import { Array as Arr, Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { SeasonsView } from '../../game/seasons.ts'
import { PROGRESSION } from '../game/parts.ts'
import { SeasonForm } from '../game/season-form.ts'
import { SAID } from '../game/season-words.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { GoTo, Leave } from '../leave.ts'
import { GetSeasons } from '../queries/get-seasons.ts'
import { AppRoute } from '../routes.ts'
import { Nowhere } from '../sub-page.ts'

// A season's form: a new one's, or the one its address names. Done, it gives its place in the history to the
// page that shows what became of it. The game part's (see features.ts).

const SeasonPageMessage = UiSchema.TaggedEnum({
  Saved: { href: Schema.String },
  Deleted: {},
  Left: {},
})

const titleOf = (id: string | undefined) =>
  id === undefined ? 'Créer une saison' : 'Modifier la saison'

const everyOf = ({ head, ahead, past }: SeasonsView) => [
  ...Arr.map(Arr.fromNullishOr(head), ({ season }) => season),
  ...ahead,
  ...past,
]

const goTo = (from: AppRoute, to: string) =>
  GoTo.make({ from, to, replace: true }).pipe(Command.asNoop)

const SeasonPageNoDeps = Html.component({
  name: 'SeasonPage',
  props: Schema.Struct({ route: AppRoute.subset(['Season']) }),
  // Its season is no longer on file once deleted here: the page is on its way. Keyed by its season
  // (app.ts), so that it is never said of another's
  model: Schema.Struct({ isDeleted: Schema.Boolean }),
  message: SeasonPageMessage,
  queries: { seasons: { query: GetSeasons, args: () => ({}) } },
}).make({
  init: () => ({ isDeleted: false }),
  update: {
    Saved: ($, { href }) => $.run(goTo($.props.route, href)),
    Deleted: ($) =>
      $.evolve({ isDeleted: true }).run(
        goTo($.props.route, AppRoute.Progression.href({ search: { said: 'deleted' } }))
      ),
    Left: ($) =>
      $.run(
        Leave.make({ from: $.props.route, to: AppRoute.Progression.href() }).pipe(Command.asNoop)
      ),
  },
  head: ({ props }) => [Head.title(titleOf(props.route.search.id))],
  view: (h, { isDeleted }) => {
    const { id, boss, from } = h.props.route.search
    const title = titleOf(id)
    return h.main.children(
      Option.isNone(AsyncResult.value(h.queries.seasons)) && TitleAlone(h, title),
      lastRead(h, h.queries.seasons, 'Les saisons ne se chargent pas.', (view) => {
        if (isDeleted) {
          return Nowhere(h, { title: SAID.deleted, lead: null, home: PROGRESSION })
        }
        const every = everyOf(view)
        const season = Option.getOrNull(Arr.findFirst(every, (one) => one.id === id))
        if (id !== undefined && season === null) {
          return Nowhere(h, {
            title: 'Saison introuvable',
            lead: 'Pas de saison à cette adresse. Elle a peut-être été supprimée.',
            home: PROGRESSION,
          })
        }
        return [
          h.header
            .key('head')
            .class('page-head')
            .children(
              h.div(
                h.h1(title),
                h.p.class('lead').children('De 4 à 16 semaines, sans chevaucher une autre saison.')
              )
            ),
          SeasonForm(h, {
            props: {
              season,
              others: Arr.filter(every, (one) => one.id !== id),
              choices: view.choices,
              today: view.today,
              boss: boss === true,
              from: from ?? null,
            },
            onEmit: {
              Saved: ({ href }) => SeasonPageMessage.Saved({ href }),
              Deleted: () => SeasonPageMessage.Deleted(),
              Left: () => SeasonPageMessage.Left(),
            },
          }),
        ]
      })
    )
  },
})

export const SeasonPage = SeasonPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(Leave.layer, GoTo.layer))
)
