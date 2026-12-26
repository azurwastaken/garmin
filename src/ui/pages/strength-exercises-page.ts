import { Schema, Array as Arr } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { fmt } from '../../format.ts'
import type { LibraryEntry } from '../../strength/strength.ts'
import { Icon } from '../kit/icons.ts'
import { GetStrengthLibrary } from '../queries/get-strength-library.ts'
import { AppRoute } from '../routes.ts'
import { Demonstration } from '../strength/demo-view.ts'
import { countWords, KIND_LABEL, KINDS, kindCounts, matching } from '../strength/exercises.ts'
import type { Kind } from '../strength/exercises.ts'
import { MoveVideoLink } from '../strength/move-video-link.ts'

// Every exercise the app runs, to see done before doing it: the programme's at the gym and at
// home, the home sessions', the warm-ups' and stretches', each with Garmin's animation or the
// studio mannequin. Found by a word or by where it is done; how to do it a tap away.

const StrengthExercisesPageMessage = UiSchema.TaggedEnum({
  ChangedText: { text: Schema.String },
  SelectedKind: { kind: Schema.NullOr(Schema.Literals(KINDS)) },
})

const Tile = <M>(h: Html.H<M>, entry: LibraryEntry) =>
  h.li
    .key(entry.id)
    .class('exercise')
    .children(
      Demonstration(h, { key: entry.id, demo: entry.demo, name: entry.name, lazy: true }),
      h.h2(entry.name),
      h.p.class('muted').children(Arr.join(entry.where, ', ')),
      h.details.children(
        h.summary('Comment le faire'),
        h.p.class('note').children(entry.cue),
        entry.video !== null && MoveVideoLink(h, { url: entry.video, name: entry.name })
      )
    )

const Kinds = <M>(
  h: Html.H<M>,
  entries: ReadonlyArray<LibraryEntry>,
  kind: Kind | null,
  onSelect: (kind: Kind | null) => M
) => {
  const counts = kindCounts(entries)
  const choice = (value: Kind | null, label: string, count: number) =>
    h.button
      .key(value ?? 'all')
      .attrs({ type: 'button', 'aria-pressed': `${value === kind}` })
      .on('click', onSelect(value))
      .children(label, h.span.class('muted').children(` ${fmt(count)}`))
  return h.div
    .class('periods exercises-kinds')
    .attrs({ role: 'group', 'aria-label': 'Où elles se font' })
    .children(
      choice(null, 'Tous', entries.length),
      Arr.flatMap(KINDS, (each) =>
        counts[each] === 0 ? [] : [choice(each, KIND_LABEL[each], counts[each])]
      )
    )
}

const StrengthExercisesPageNoDeps = Html.component({
  name: 'StrengthExercisesPage',
  model: Schema.Struct({ text: Schema.String, kind: Schema.NullOr(Schema.Literals(KINDS)) }),
  message: StrengthExercisesPageMessage,
  queries: { library: { query: GetStrengthLibrary, args: () => ({}) } },
}).make({
  init: () => ({ text: '', kind: null }),
  update: {
    ChangedText: ($, { text }) => $.evolve({ text }),
    SelectedKind: ($, { kind }) => $.evolve({ kind }),
  },
  head: () => [Head.title('Exercices')],
  view: (h, model) =>
    h.main.class('exercises-page').children(
      h.a
        .class('back')
        .attr('href', AppRoute.Strength.href())
        .children(Icon(h, 'chevron-left', 20), 'Renfo'),
      AsyncResult.match(h.queries.library, {
        onInitial: () => [
          h.h1('Exercices'),
          h.div.class('skeleton').children(h.span.class('sr-only').children('Chargement…')),
        ],
        onFailure: () => [
          h.h1('Exercices'),
          h.p.attr('role', 'alert').children('Les exercices ne se chargent pas.'),
        ],
        onSuccess: ({ value: entries }) => {
          const found = matching(entries, model.text, model.kind)
          return [
            h.header
              .class('page-head')
              .children(
                h.div(
                  h.h1('Exercices'),
                  h.p
                    .class('lead')
                    .children(
                      `Les ${fmt(entries.length)} exercices de tes séances, à voir bouger avant de les faire.`
                    )
                )
              ),
            h.div.class('exercises-find').children(
              h.label.class('exercises-search').children(
                Icon(h, 'search', 20),
                h.span.class('sr-only').children('Chercher un exercice'),
                h.input
                  .attrs({
                    type: 'search',
                    enterkeyhint: 'search',
                    maxlength: '80',
                    placeholder: 'fente, mollets, gainage…',
                  })
                  .value(model.text)
                  .on('input', ({ value }) =>
                    StrengthExercisesPageMessage.ChangedText({ text: value })
                  )
              ),
              Kinds(h, entries, model.kind, (kind) =>
                StrengthExercisesPageMessage.SelectedKind({ kind })
              )
            ),
            h.p
              .class('sub exercises-count')
              .attr('role', 'status')
              .children(countWords(found.length, entries.length)),
            found.length > 0 &&
              h.ul.class('exercises-grid').children(Arr.map(found, (entry) => Tile(h, entry))),
            h.p
              .class('note exercises-how')
              .children(
                'L’animation Garmin quand elle existe, sinon notre mannequin 3D de studio. Glisse pour tourner autour, cinq angles, ralenti 0,5×.'
              ),
            h.a
              .class('cta quiet')
              .attr('href', AppRoute.StrengthMoves.href())
              .children(Icon(h, 'search', 18), 'Un autre exercice, dans la bibliothèque'),
          ]
        },
      })
    ),
})

export const StrengthExercisesPage = StrengthExercisesPageNoDeps.pipe(
  Component.provide(GetStrengthLibrary.layer)
)
