import { Array as Arr, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head, Router, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { ProfileView } from '../../api/views.ts'
import { FactCategoryJson } from '../../profile/fact.ts'
import type { FactCategory, Facts } from '../../profile/fact.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { Categories, Help, Nothing, NothingKept } from '../memory/profile-parts.ts'
import { categoriesOf, profileLead, screenOf, titleOf } from '../memory/profile-words.ts'
import { MemoryTabs } from '../memory/tabs.ts'
import { GetProfile } from '../queries/get-profile.ts'
import { AppRoute } from '../routes.ts'

// « À mon sujet », the second tab of « Mémoire »: what is kept of the owner, by category. The memory part's.

const TITLE = 'Mémoire'
const ProfileRoute = AppRoute.subset(['Profile'])

const ProfileMessage = UiSchema.TaggedEnum({
  Moved: { route: ProfileRoute },
  Toggled: { category: FactCategoryJson, open: Schema.Boolean },
})
type H = Html.H<typeof ProfileMessage.Type>

// The categories open: those the owner left so, at first the first one that holds something
const openOf = (open: ReadonlyArray<FactCategory> | null, facts: Facts) =>
  open ?? Arr.map(Arr.take(categoriesOf(facts), 1), ({ category }) => category)

const factsOf = (read: AsyncResult.AsyncResult<ProfileView, unknown>): Facts =>
  Option.match(AsyncResult.value(read), { onNone: () => [], onSome: ({ facts }) => facts })

const ModelJson = Schema.Struct({
  route: ProfileRoute,
  open: Schema.NullOr(Schema.Array(FactCategoryJson)),
})
type Model = typeof ModelJson.Type

const Listed = (h: H, { facts, today }: ProfileView, { open }: Model) => {
  const categories = categoriesOf(facts)
  if (facts.length === 0) {
    return [Nothing(h)]
  }
  return [
    categories.length === 0
      ? NothingKept(h)
      : Categories(h, {
          categories,
          today,
          open: openOf(open, facts),
          toggled: (category, isOpen) => ProfileMessage.Toggled({ category, open: isOpen }),
        }),
  ]
}

const Loaded = (h: H, view: ProfileView, model: Model) => {
  const screen = screenOf(model.route.search, view.facts)
  return [
    h.header
      .key('head')
      .class('page-head')
      .children(h.div(h.h1(TITLE), h.p.class('lead').children(profileLead(screen, view.facts)))),
    MemoryTabs(h, 'Profile'),
    h.div
      .key('board')
      .class('profile-board')
      .children(
        h.div.class('profile-main').children(Listed(h, view, model)),
        Help(h, view.features)
      ),
  ]
}

export const ProfilePage = Html.component({
  name: 'ProfilePage',
  props: Schema.Struct({ route: ProfileRoute }),
  model: ModelJson,
  message: ProfileMessage,
  queries: { profile: { query: GetProfile, args: () => ({}) } },
}).make({
  init: ($) => ({ route: $.props.route, open: null }),
  update: ($, message) => {
    const { open } = $.model
    return ProfileMessage.match(message, {
      Moved: ({ route }) => $.evolve({ route }),
      Toggled: ({ category, open: isOpen }) => {
        const now = openOf(open, factsOf($.queries.profile))
        if (Arr.contains(now, category) === isOpen) {
          return $.model
        }
        return $.evolve({
          open: isOpen ? Arr.append(now, category) : Arr.filter(now, (one) => one !== category),
        })
      },
    })
  },
  subscriptions: ({ model }) => [
    Router.subscription(ProfileRoute, model.route, (route) => ProfileMessage.Moved({ route })),
  ],
  head: ({ model, queries }) => [
    Head.title(titleOf(screenOf(model.route.search, factsOf(queries.profile)))),
  ],
  view: (h, model) => {
    const isFirst = Option.isNone(AsyncResult.value(h.queries.profile))
    return h.main.class('profile-page').children(
      isFirst && TitleAlone(h, TITLE),
      isFirst && MemoryTabs(h, 'Profile'),
      lastRead(h, h.queries.profile, 'Ce que le coach sait de toi ne se charge pas.', (view) =>
        Loaded(h, view, model)
      )
    )
  },
})
