import { Effect, Option, Schema, Array as Arr, pipe } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Head, UiSchema, UiStruct } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { fmt, shortDate, unbroken } from '../../format.ts'
import type { StrengthView } from '../../strength/strength.ts'
import { catalogState, GetCatalog } from '../catalog.ts'
import type { CatalogState } from '../catalog.ts'
import { Icon } from '../kit/icons.ts'
import { GetSettings } from '../queries/get-settings.ts'
import { GetStrength } from '../queries/get-strength.ts'
import { AppRoute } from '../routes.ts'
import { Device } from '../strength/device.ts'
import { FREE_KEY, keptIn } from '../strength/free.ts'
import { RowLink } from '../strength/gym-parts.ts'
import { BodySection } from '../strength/page/body-section.ts'
import { HistorySection } from '../strength/page/history-section.ts'
import { HomeSection } from '../strength/page/home-section.ts'
import { NextCard, WeekSection } from '../strength/page/next-card.ts'
import { PainSection } from '../strength/page/pain-section.ts'
import { Evidence, ProgramSection } from '../strength/page/program-section.ts'
import { ProgressSection } from '../strength/page/progress-section.ts'
import { VolumeSection } from '../strength/page/volume-section.ts'
import { leadOf } from '../strength/page/words.ts'

// Strength training for a runner: the next session, to follow here set after set (the session
// player, /renfo/seance) or on the watch; the week placed around the runs, the pain rule against
// the journal's pains, the muscles the week works on the body map, the home sessions with a chair,
// the sessions done and each exercise's progression, the programme of the phase with each exercise's
// next load, and the ways to the logbook and to Hevy's import. The programme is
// data/strength/program.json (the MCP's set_strength_program); schedule_strength pushes the week to
// the watch.

const StrengthPageMessage = UiSchema.TaggedEnum({
  FoundFree: { free: Schema.Boolean },
})

// Whether a free session is open in this browser, asked each time the page shows
const FindFree = Command.make('FindFree', {}, () =>
  Effect.flatMap(Device, (device) => device.read(FREE_KEY)).pipe(
    Effect.map((stored) => {
      const kept = keptIn(stored, null)
      return StrengthPageMessage.FoundFree({ free: kept._tag === 'Open' && kept.draft !== null })
    })
  )
)

// The pages under this one, each with what it is about, then the exercises
const Further = <M>(h: Html.H<M>, { program }: StrengthView) => {
  const row = (href: string, title: string, about: string) =>
    h.li.children(RowLink(h, { href, title, about }))
  // « Demandées », where a week is held to what it can hold
  const asked = `séance${program.sessions_per_week > 1 ? 's demandées' : ' demandée'} par semaine`
  return h.div.class('renfo-links').children(
    h.nav
      .class('card')
      .attr('aria-label', 'Programme et carnet')
      .children(
        h.ul
          .class('choices')
          .children(
            row(
              AppRoute.StrengthWeekly.href(),
              'Programme',
              `${fmt(program.sessions_per_week)} ${asked}`
            ),
            row(AppRoute.StrengthLog.href(), 'Carnet', 'Les séances notées, série par série.'),
            row(AppRoute.StrengthHevy.href(), 'Importer depuis Hevy', 'Un fichier CSV')
          )
      ),
    h.nav
      .class('row')
      .attr('aria-label', 'Exercices')
      .children(
        h.a
          .class('cta quiet')
          .attr('href', AppRoute.StrengthExercises.href())
          .children(Icon(h, 'play', 18), 'Les exercices en animation'),
        h.a
          .class('cta quiet')
          .attr('href', AppRoute.StrengthMoves.href())
          .children(Icon(h, 'search', 18), 'La bibliothèque')
      )
  )
}

const Loaded = <M>(
  h: Html.H<M>,
  options: {
    readonly view: StrengthView
    readonly free: boolean
    readonly catalog: CatalogState
    readonly bodyMap: boolean
  }
) => {
  const { view } = options
  return [
    h.div.class('with-pane renfo-layout').children(
      h.div
        .class('renfo-main')
        .children(
          NextCard(h, view, options.free),
          WeekSection(h, view),
          ProgressSection(h, view),
          Further(h, view)
        ),
      h.aside
        .class('pane')
        .attr('aria-label', 'Volume, douleurs, maison et muscles')
        .children(
          VolumeSection(h, view.history.sets),
          PainSection(h, { view, bodyMap: options.bodyMap }),
          HomeSection(h, view.home),
          BodySection(h, { view, catalog: options.catalog })
        )
    ),
    h.div
      .class('card folds')
      .children(ProgramSection(h, view), HistorySection(h, view), Evidence(h, view.program)),
  ]
}

// The coach's sentence, from the next session, the week and the pains
const leadFor = (view: StrengthView) => {
  const { next } = view
  const name =
    next?.session === null || next === null
      ? null
      : pipe(
          view.plans,
          Arr.findFirst((plan) => plan.session.id === next.session),
          Option.match({ onNone: () => null, onSome: (plan) => plan.session.name })
        )
  return leadOf({
    inPhase: view.phase !== null,
    next,
    name,
    today: view.today,
    done: view.history.weeks.at(-1)?.sessions ?? 0,
    target: view.history.target,
    flags: view.flags.length,
  })
}

export const StrengthPage = Html.component({
  name: 'StrengthPage',
  props: Schema.Struct({ route: AppRoute.subset(['Strength']) }),
  model: Schema.Struct({
    // A free session to take up again
    free: Schema.Boolean,
    // Whether the programme was just changed, said once
    said: Schema.Boolean,
  }),
  message: StrengthPageMessage,
  queries: {
    strength: {
      query: GetStrength,
      args: ({ props }) => ({ variant: props.route.search.variant }),
    },
    // The link to the body map exists while that part of the app is on
    settings: { query: GetSettings, args: () => ({}) },
    catalog: { query: GetCatalog, args: () => ({}) },
  },
  // Come back to, it says nothing of what was done before
  restore: (model) => UiStruct.evolve(model, { said: false }),
}).make({
  init: ($) =>
    $.set({
      free: false,
      said: $.props.route.search.said === 'program',
    }).run(FindFree.make()),
  update: {
    FoundFree: ($, found) => $.evolve({ free: found.free }),
  },
  head: () => [Head.title('Renfo')],
  view: (h, model) => {
    const { strength, settings } = h.queries
    const view = AsyncResult.isSuccess(strength) ? strength.value : undefined
    return h.main.class('renfo-page').children(
      h.header
        .class('page-head')
        .children(
          h.div(
            view !== undefined &&
              h.p
                .class('kicker')
                .children(
                  view.phase === null
                    ? 'Hors phase'
                    : `${view.phase.label}, jusqu’au ${shortDate(view.phase.to)}`
                ),
            h.h1('Renfo'),
            view !== undefined && h.p.class('lead').children(unbroken(leadFor(view)))
          )
        ),
      model.said &&
        h.p
          .key('said')
          .class('status renfo-said')
          .attr('role', 'status')
          .children(Icon(h, 'circle-check', 18), 'Programme mis à jour.'),
      AsyncResult.match(strength, {
        onInitial: () =>
          h.div.class('skeleton').children(h.span.class('sr-only').children('Chargement…')),
        onFailure: () => h.p.attr('role', 'alert').children('Le renfo ne se charge pas.'),
        onSuccess: ({ value }) =>
          Loaded(h, {
            view: value,
            free: model.free,
            catalog: catalogState(h.queries.catalog),
            bodyMap: AsyncResult.isSuccess(settings) && settings.value.features.includes('body'),
          }),
      })
    )
  },
})
