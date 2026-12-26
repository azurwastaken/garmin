import { Schema, Array as Arr, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { fmt } from '../../format.ts'
import type { Choice, LibraryMove, MoveLibrary } from '../../strength/library.ts'
import { Icon } from '../kit/icons.ts'
import { GetStrengthMoves } from '../queries/get-strength-moves.ts'
import { AppRoute } from '../routes.ts'
import { Demonstration } from '../strength/demo-view.ts'
import { foundWords, workedWords } from '../strength/exercises.ts'
import { MoveVideoLink } from '../strength/move-video-link.ts'

// The exercise library: MoveKit's open data (strength/library.ts), by muscle, equipment and name,
// what is asked kept in the address. The app's own animation when it has the movement; its video a
// tap away on MoveKit's site.

const StrengthMovesPageMessage = UiSchema.TaggedEnum({
  SubmittedName: { name: Schema.String },
  SelectedMuscle: { muscle: Schema.String },
  SelectedEquipment: { equipment: Schema.String },
})

// A field left empty is no filter
const given = (value: string) => (Str.isEmpty(value) ? undefined : value)

// A filter's choices, each with how many exercises it would leave: none, and it is not offered
const Filter = <M>(
  h: Html.H<M>,
  options: {
    readonly name: string
    readonly label: string
    readonly any: string
    readonly value: string | undefined
    readonly choices: ReadonlyArray<Choice>
    readonly onSelect: (id: string) => M
  }
) =>
  h.label(
    options.label,
    h.select
      .attr('name', options.name)
      .value(options.value ?? '')
      .on('change', ({ value }) => options.onSelect(value))
      .children(
        h.option.attr('value', '').children(options.any),
        Arr.map(options.choices, ({ id, label, count }) =>
          h.option
            .key(id)
            .attr('value', id)
            .disabled(count === 0 && id !== options.value)
            .children(`${label} (${fmt(count)})`)
        )
      )
  )

// Before anything is asked: the muscles as an index, and what a chair at home is enough for
const Index = <M>(h: Html.H<M>, { muscles, home }: MoveLibrary) =>
  h.nav.attr('aria-label', 'Muscles').children(
    h.ul
      .class('library-index')
      .children(
        Arr.map(muscles, ({ id, label, count }) =>
          h.li
            .key(id)
            .children(
              h.a
                .attr('href', AppRoute.StrengthMoves.href({ search: { muscle: id } }))
                .children(label, ' ', h.span.class('muted').children(fmt(count)))
            )
        )
      ),
    h.a
      .class('cta quiet')
      .attr('href', AppRoute.StrengthMoves.href({ search: { equipment: home.id } }))
      .children(
        Icon(h, 'house', 18),
        `Les ${fmt(home.count)} exercices à faire à la maison, avec une chaise`
      )
  )

// An exercise as a row: its figure when the app has the movement, what it works and needs, how
// to do it and its video a tap away
const Move = <M>(h: Html.H<M>, move: LibraryMove) =>
  h.li
    .key(move.slug)
    .children(
      Demonstration(h, { key: move.slug, demo: move.demo, name: move.name, lazy: true }),
      h.div
        .class('library-text')
        .children(
          h.h2(move.name),
          h.p.class('library-worked').children(workedWords(move.muscles, move.secondary)),
          h.p
            .class('muted', 'library-needs')
            .children(`${Arr.join(move.equipment, ', ')} · ${move.level}`),
          h.details.children(
            h.summary('Comment le faire'),
            h.p.class('note').children(move.how),
            MoveVideoLink(h, move)
          )
        )
    )

const Found = <M>(h: Html.H<M>, { count, moves }: NonNullable<MoveLibrary['found']>) => [
  h.p
    .class('sub', 'library-count')
    .attr('role', 'status')
    .children(
      foundWords(count, moves.length),
      ' · ',
      h.a.attr('href', AppRoute.StrengthMoves.href()).children('Tout effacer')
    ),
  count > 0 && h.ul.class('library-moves').children(Arr.map(moves, (move) => Move(h, move))),
]

// The data's licence asks for its author, its name and what was changed
const Credit = <M>(h: Html.H<M>) => {
  const Source = (href: string, label: string) =>
    h.a.attrs({ href, target: '_blank', rel: 'noopener noreferrer' }).children(label)
  return h.p
    .class('note', 'muted')
    .children(
      'Données : ',
      Source('https://movekit.com', 'MoveKit'),
      ', ',
      Source('https://creativecommons.org/licenses/by/4.0/deed.fr', 'CC BY 4.0'),
      ', abrégées. Les vidéos restent sur leur site.'
    )
}

const StrengthMovesPageNoDeps = Html.component({
  name: 'StrengthMovesPage',
  props: Schema.Struct({ route: AppRoute.subset(['StrengthMoves']) }),
  model: Schema.Struct({}),
  message: StrengthMovesPageMessage,
  queries: {
    library: {
      query: GetStrengthMoves,
      args: ({ props }) => {
        const { muscle, equipment, q } = props.route.search
        return { muscle: muscle ?? null, equipment: equipment ?? null, text: q ?? null }
      },
    },
  },
}).make({
  init: () => ({}),
  update: ($, message) => {
    // Each search is a step of its own, which the browser's Back undoes
    const ask = (search: Router.SearchPatch<typeof $.props.route>) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, search, { history: 'push' }).pipe(
          Command.asNoop
        )
      )
    return StrengthMovesPageMessage.match(message, {
      SubmittedName: ({ name }) => ask({ q: given(Str.trim(name)) }),
      SelectedMuscle: ({ muscle }) => ask({ muscle: given(muscle) }),
      SelectedEquipment: ({ equipment }) => ask({ equipment: given(equipment) }),
    })
  },
  head: () => [Head.title('Bibliothèque')],
  view: (h) => {
    const { muscle, equipment, q = '' } = h.props.route.search
    return h.main.class('library-page').children(
      h.a
        .class('back')
        .attr('href', AppRoute.Strength.href())
        .children(Icon(h, 'chevron-left', 20), 'Renfo'),
      AsyncResult.match(h.queries.library, {
        onInitial: () => [
          h.h1('Bibliothèque'),
          h.div.class('skeleton').children(h.span.class('sr-only').children('Chargement…')),
        ],
        onFailure: () => [
          h.h1('Bibliothèque'),
          h.p.attr('role', 'alert').children('La bibliothèque ne se charge pas.'),
        ],
        onSuccess: ({ value: library }) => [
          h.header
            .class('page-head')
            .children(
              h.div(
                h.h1('Bibliothèque'),
                h.p
                  .class('lead')
                  .children(
                    `${fmt(library.total)} exercices à chercher par nom, par muscle ou par matériel.`
                  )
              )
            ),
          h.form
            .class('library-asked')
            .attr('role', 'search')
            .on('submit', ({ fields }) =>
              StrengthMovesPageMessage.SubmittedName({ name: fields['q'] ?? '' })
            )
            .children(
              h.div.class('library-name').children(
                h.label.class('library-search').children(
                  Icon(h, 'search', 20),
                  h.span.class('sr-only').children('Nom'),
                  // A new field for new words in the address (a Back, « Tout effacer »); after a
                  // search it leaves the focus with the old one, which closes a phone's keyboard
                  h.input.key(q).attrs({
                    type: 'search',
                    name: 'q',
                    enterkeyhint: 'search',
                    maxlength: '80',
                    placeholder: 'fente, pompe, mollets…',
                    value: q,
                  })
                ),
                h.button.attr('type', 'submit').class('secondary').children('Chercher')
              ),
              Filter(h, {
                name: 'muscle',
                label: 'Muscle',
                any: 'Tous les muscles',
                value: muscle,
                choices: library.muscles,
                onSelect: (id) => StrengthMovesPageMessage.SelectedMuscle({ muscle: id }),
              }),
              Filter(h, {
                name: 'equipment',
                label: 'Matériel',
                any: 'Tout le matériel',
                value: equipment,
                choices: [library.home, ...library.equipment],
                onSelect: (id) => StrengthMovesPageMessage.SelectedEquipment({ equipment: id }),
              })
            ),
          ...(library.found === null ? [Index(h, library)] : Found(h, library.found)),
        ],
      }),
      Credit(h)
    )
  },
})

export const StrengthMovesPage = StrengthMovesPageNoDeps.pipe(
  Component.provide(GetStrengthMoves.layer)
)
