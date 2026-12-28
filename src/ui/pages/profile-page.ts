import { Array as Arr, Layer, Option, Result, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema, UiStruct } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import type { ProfileView } from '../../api/views.ts'
import { InstantSchema } from '../../caffeine/intake.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { FactCategoryJson, factText, waitingOf } from '../../profile/fact.ts'
import type { Fact, FactCategory, Facts, FactWords } from '../../profile/fact.ts'
import { Icon } from '../kit/icons.ts'
import { lastRead, TitleAlone } from '../last-read.ts'
import { DeleteFact, KeepFact, SaveFact } from '../memory/commands.ts'
import {
  Add,
  Bin,
  EraseFact,
  FactForm,
  Field,
  Help,
  isSending,
  Nothing,
  NothingKept,
  Pencil,
  RefusalLine,
  Sheet,
  Stay,
  Categories,
  WriteJson,
} from '../memory/profile-parts.ts'
import type { Write } from '../memory/profile-parts.ts'
import {
  erasedSaid,
  keptSaid,
  profileLead,
  savedSaid,
  screenOf,
  categoriesOf,
  titleOf,
} from '../memory/profile-words.ts'
import type { Screen, Writing } from '../memory/profile-words.ts'
import { MemoryTabs, Tab } from '../memory/tabs.ts'
import { GetProfile } from '../queries/get-profile.ts'
import { AppRoute } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'

// « À mon sujet », the second tab of « Mémoire »: what Claude proposes to keep of the owner, one sheet at a
// time, then what is kept, by category. A form, or the question before a fact goes, takes their place and has
// its address: a link opens it, Back closes it. The memory part's.

const TITLE = 'Mémoire'
const ProfileRoute = AppRoute.subset(['Profile'])
type Asked = (typeof ProfileRoute.Type)['search']

const WordsJson = Schema.Struct({ category: FactCategoryJson, text: Schema.String })

const ProfileMessage = UiSchema.TaggedEnum({
  Moved: { route: ProfileRoute },
  Toggled: { category: FactCategoryJson, open: Schema.Boolean },
  Typed: { words: WordsJson },
  Submitted: {},
  ClickedKeep: { id: InstantSchema },
  ClickedErase: {},
  ClickedCancel: {},
  // shown: the category it went to, then the only one open
  Wrote: { said: Schema.String, shown: Schema.NullOr(FactCategoryJson) },
  Failed: { reason: Schema.String, about: Schema.NullOr(InstantSchema) },
  // The facts were read again
  Read: {},
})
type H = Html.H<typeof ProfileMessage.Type>

const Said = Html.ref('Said', 'p')
const silent = () => Component.noop
// Into the form an address opens
const enter = ({ form }: Asked) =>
  form === 'erase' ? HtmlCommand.focus(Stay, silent) : HtmlCommand.focus(Field, silent)
// Back to what opened it
const back = ({ form, id }: Asked) => {
  if (form === 'add' || id === undefined) {
    return HtmlCommand.focus(Add, silent)
  }
  return HtmlCommand.focus((form === 'edit' ? Pencil : Bin).at(id), silent)
}
// The list in place of the form, in its history entry; nothing once another page was asked for
const leave = (route: typeof ProfileRoute.Type) =>
  Router.patchSearch(AppRoute, route, { form: undefined, id: undefined }).pipe(Command.asNoop)

const wordsOf = (typed: FactWords | null, screen: Writing): FactWords =>
  typed ?? (screen._tag === 'Edit' ? screen.fact : { category: 'schedule', text: '' })

// The categories open: those the owner left so, at first the first one that holds something
const openOf = (open: ReadonlyArray<FactCategory> | null, facts: Facts) =>
  open ?? Arr.map(Arr.take(categoriesOf(facts), 1), ({ category }) => category)

const factsOf = (read: AsyncResult.AsyncResult<ProfileView, unknown>): Facts =>
  Option.match(AsyncResult.value(read), { onNone: () => [], onSome: ({ facts }) => facts })

// What a move leaves of it: what is done stays said on the list
const movedTo = (write: Write, { form }: Asked): Write => {
  if (isSending(write)) {
    return WriteJson.Left()
  }
  return write._tag === 'Done' && form === undefined ? write : WriteJson.None()
}

const ModelJson = Schema.Struct({
  // Where one is, and so where one comes from when it changes
  route: ProfileRoute,
  // The words of the form open; null: as they are kept
  typed: Schema.NullOr(WordsJson),
  open: Schema.NullOr(Schema.Array(FactCategoryJson)),
  write: WriteJson,
})
type Model = typeof ModelJson.Type

const Listed = (h: H, { facts, today }: ProfileView, { open, write }: Model) => {
  const waiting = waitingOf(facts)
  const categories = categoriesOf(facts)
  if (categories.length === 0 && waiting.length === 0) {
    return [Nothing(h)]
  }
  return [
    Arr.isReadonlyArrayNonEmpty(waiting) &&
      Sheet(h, {
        waiting,
        today,
        write,
        kept: (id) => ProfileMessage.ClickedKeep({ id }),
      }),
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

// The list, or what takes its place
const Shown = (h: H, screen: Screen, view: ProfileView, model: Model) => {
  const { write, typed } = model
  switch (screen._tag) {
    case 'List': {
      return Listed(h, view, model)
    }
    case 'Add':
    case 'Edit': {
      return [
        FactForm(h, {
          screen,
          write,
          words: wordsOf(typed, screen),
          today: view.today,
          typed: (words) => ProfileMessage.Typed({ words }),
          submitted: ProfileMessage.Submitted(),
          cancelled: ProfileMessage.ClickedCancel(),
        }),
      ]
    }
    case 'Erase': {
      return [
        EraseFact(h, {
          screen,
          write,
          erased: ProfileMessage.ClickedErase(),
          cancelled: ProfileMessage.ClickedCancel(),
        }),
      ]
    }
  }
}

const Loaded = (h: H, view: ProfileView, model: Model) => {
  const { write } = model
  const screen = screenOf(model.route.search, view.facts)
  return [
    h.header
      .key('head')
      .class('page-head')
      .children(h.div(h.h1(TITLE), h.p.class('lead').children(profileLead(screen, view.facts)))),
    MemoryTabs(h, 'Profile'),
    write._tag === 'Done' &&
      h.p
        .key('said')
        .ref(Said)
        .class('profile-said')
        .attrs({ role: 'status', tabindex: '-1' })
        .children(Icon(h, 'circle-check', 18), write.said),
    // « Garder » refused: its sheet may be gone
    screen._tag === 'List' && RefusalLine(h, write),
    h.div
      .key('board')
      .class('profile-board')
      .children(
        h.div.class('profile-main').children(Shown(h, screen, view, model)),
        Help(h, view.features)
      ),
  ]
}
const ProfilePageNoDeps = Html.component({
  name: 'ProfilePage',
  props: Schema.Struct({ route: ProfileRoute }),
  model: ModelJson,
  message: ProfileMessage,
  queries: {
    profile: { query: GetProfile, args: () => ({}), onChange: () => ProfileMessage.Read() },
  },
  restore: (model) => UiStruct.evolve(model, { write: WriteJson.None() }),
}).make({
  init: ($) => ({ route: $.props.route, typed: null, open: null, write: WriteJson.None() }),
  update: ($, message) => {
    const { route, typed, open, write } = $.model
    const facts = factsOf($.queries.profile)
    const screen = screenOf(route.search, facts)
    const isPending = isSending(write)
    // The answer of a form left before it came, another one open: the list will say it
    const isLate = write._tag === 'Left' && route.search.form !== undefined
    const sending = $.evolve({ write: WriteJson.Pending() })
    // Said of the fact as the server has it: the page's copy may be older
    const answered = (
      about: Instant | null,
      wrote: (fact: Fact) => { readonly said: string; readonly shown: FactCategory | null }
    ) => ({
      onSuccess: (fact: Fact) => ProfileMessage.Wrote(wrote(fact)),
      onFailure: (error: { readonly _tag: string; readonly message: string }) =>
        ProfileMessage.Failed({ reason: failureOf(error), about }),
    })
    // The button pressed goes with its fact: the focus it had goes to the tab shown, once
    const refused = (reason: string, about: Instant | null) => {
      const isGone =
        about !== null &&
        screen._tag === 'List' &&
        !Arr.some(waitingOf(facts), ({ id }) => id === about)
      const failed = $.evolve({ write: WriteJson.Failed({ reason, about: isGone ? null : about }) })
      return isGone ? failed.run(HtmlCommand.focus(Tab.at('Profile'), silent)) : failed
    }
    return ProfileMessage.match(message, {
      Moved: ({ route: to }) => {
        // Back before the other page took this one's place: it goes on as it was
        if (AppRoute.print(to) === AppRoute.print(route)) {
          return $.model
        }
        const moved = $.evolve({ route: to, typed: null, write: movedTo(write, to.search) })
        if (to.search.form !== undefined) {
          return moved.run(enter(to.search))
        }
        // Once done, the focus is on what was
        return write._tag === 'Done' || route.search.form === undefined
          ? moved
          : moved.run(back(route.search))
      },
      Toggled: ({ category, open: isOpen }) => {
        const now = openOf(open, facts)
        if (Arr.contains(now, category) === isOpen) {
          return $.model
        }
        return $.evolve({
          open: isOpen ? Arr.append(now, category) : Arr.filter(now, (one) => one !== category),
        })
      },
      Typed: ({ words }) => $.evolve({ typed: words, write: isPending ? write : WriteJson.None() }),
      Submitted: () => {
        if (isPending || screen._tag === 'List' || screen._tag === 'Erase') {
          return $.model
        }
        const { category, text } = wordsOf(typed, screen)
        const id = screen._tag === 'Edit' ? screen.fact.id : null
        return Result.match(factText(text), {
          onFailure: (reason) =>
            $.evolve({ write: WriteJson.Failed({ reason, about: null }) }).run(
              HtmlCommand.focus(Field, silent)
            ),
          onSuccess: (words) =>
            sending.run(
              SaveFact.make({ id, category, text: words }).pipe(
                Command.match(
                  answered(id, (fact) => ({
                    said: savedSaid(screen, fact.category),
                    shown: fact.category,
                  }))
                ),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
        })
      },
      ClickedKeep: ({ id }) =>
        isPending
          ? $.model
          : sending.run(
              KeepFact.make({ id }).pipe(
                Command.match(
                  answered(id, ({ category }) => ({ said: keptSaid(category), shown: category }))
                ),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      ClickedErase: () =>
        isPending || screen._tag !== 'Erase'
          ? $.model
          : sending.run(
              DeleteFact.make({ id: screen.fact.id }).pipe(
                Command.match(
                  answered(screen.fact.id, (fact) => ({ said: erasedSaid(fact), shown: null }))
                ),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            ),
      ClickedCancel: () => (isPending ? $.model : $.run(leave(route))),
      Wrote: ({ said, shown }) =>
        isLate
          ? $.evolve({ write: WriteJson.None() })
          : $.evolve({
              write: WriteJson.Done({ said }),
              open: shown === null ? open : [shown],
            }).run(leave(route), HtmlCommand.focus(Said, silent)),
      Failed: ({ reason, about }) =>
        isLate ? $.evolve({ write: WriteJson.None() }) : refused(reason, about),
      Read: () => (write._tag === 'Failed' ? refused(write.reason, write.about) : $.model),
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

export const ProfilePage = ProfilePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(DeleteFact.layer, KeepFact.layer, SaveFact.layer))
)
