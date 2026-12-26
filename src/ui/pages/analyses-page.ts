import { Layer, Schema, Array as Arr } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { ANALYSIS_PERIODS, INSIGHT_MIN_DAYS, MIN_NIGHTS } from '../../api/periods.ts'
import type { AnalysesView } from '../../api/views.ts'
import { HIGH_MG } from '../../caffeine/sleep.ts'
import { shortDate, unbroken } from '../../format.ts'
import { GetAnalyses } from '../queries/get-analyses.ts'
import { GetSettings } from '../queries/get-settings.ts'
import { AppRoute } from '../routes.ts'
import { AssociationItem, DotsKey, WaitingLines } from '../sleep/association-view.ts'
import { analysesLead, associationsOf } from '../sleep/associations.ts'
import { RegularitySection, TaggedSection } from '../sleep/insights.ts'

// What the days say about the nights, as sentences: each association with its strength in words,
// the strongest first and drawn large, a small drawing beside the others, their numbers on demand,
// the weak ones folded. How regular the nights are and the nights a note tags beside them. The
// page is the sleep part's (see routes.ts); the caffeine's comparison joins while its part is on.

type Period = (typeof ANALYSIS_PERIODS)[number]

const PERIOD_LABEL: Record<Period, string> = {
  90: '90 jours',
  365: '1 an',
  all: 'Tout',
}

const PageHead = <M>(h: Html.H<M>, days: Period, lead: string | null) =>
  h.div.class('page-head').children(
    h.div(
      h.h1('Analyses'),
      lead !== null && h.p.class('lead').children(unbroken(lead)),
      h.p.class('note muted').children('Une association n’est pas une cause.')
    ),
    h.nav
      .class('periods')
      .attr('aria-label', 'Période')
      .children(
        Arr.map(ANALYSIS_PERIODS, (period) =>
          h.a
            .key(String(period))
            .attr('href', AppRoute.Analyses.href({ search: { days: period } }))
            .class(period === days && 'on')
            .attr('aria-current', period === days ? 'page' : undefined)
            .children(PERIOD_LABEL[period])
        )
      )
  )

const Method = <M>(h: Html.H<M>, view: AnalysesView, caffeine: boolean) =>
  h.details.children(
    h.summary('Comment c’est calculé'),
    h.p(
      `Lu sur les ${view.sleep.nights} nuits mesurées depuis le ${shortDate(view.sleep.from)}, ${INSIGHT_MIN_DAYS} jours au moins. Les nuits sont rangées par tranches, et une tranche de moins de ${MIN_NIGHTS} nuits ne dit rien. Chaque phrase met la meilleure tranche face à la moins bonne, sur le score de sommeil, avec l’intervalle à 95 % de chaque moyenne.`
    ),
    h.p(
      'Un lien est net quand l’écart dépasse l’incertitude des deux moyennes et fait 2 points au moins, possible quand il en fait la moitié, faible en dessous. Le score de Garmin compte déjà la durée de la nuit, son lien avec elle est attendu.'
    ),
    caffeine &&
      h.p(
        `La caféine compare les nuits avec plus de ${HIGH_MG} mg encore dans le corps au début de la nuit, une estimation, avec les autres. Sans écart type, son lien n’est jamais dit net. Le temps pour s’endormir n’est pas dans les données de Garmin, il n’est pas comparé.`
      )
  )

const Loaded = <M>(h: Html.H<M>, days: Period, view: AnalysesView, caffeine: boolean) => {
  const { found, waiting } = associationsOf(view.sleep, caffeine ? view.caffeine : null)
  const [first, ...rest] = found
  const shown = Arr.filter(rest, (a) => a.strength !== 'faible')
  const weak = Arr.filter(rest, (a) => a.strength === 'faible')
  if (view.sleep.nights === 0) {
    return [
      PageHead(h, days, null),
      h.div
        .key('empty')
        .class('empty')
        .children(
          h.p(
            'Ce qui va avec tes meilleures nuits viendra ici. Il faut quelques semaines de nuits mesurées par ta montre.'
          ),
          h.a.class('cta').attr('href', AppRoute.Garmin.href()).children('Connecter Garmin')
        ),
    ]
  }
  return [
    PageHead(h, days, analysesLead(view.sleep.nights, found)),
    h.div
      .key('layout')
      .class('with-pane')
      .children(
        h.div.class('assoc-main').children(
          first !== undefined && DotsKey(h),
          first === undefined
            ? h.p
                .class('note')
                .children(
                  'Aucun lien ne se dessine encore. Il faut 5 nuits au moins dans deux tranches.'
                )
            : h.section
                .key('strongest')
                .class('card assoc-first')
                .children(
                  h.h2.class('sr-only').children('Le lien le plus net'),
                  AssociationItem(h, first, { drawing: true })
                ),
          shown.length > 0 &&
            h.section
              .key('others')
              .class('assoc-list')
              .children(
                h.h2('Les autres liens'),
                Arr.map(shown, (a) => AssociationItem(h, a, { drawing: true }))
              ),
          weak.length > 0 &&
            h.details
              .key('weak')
              .class('card assoc-list')
              .children(
                h.summary(weak.length === 1 ? 'Un lien faible' : `${weak.length} liens faibles`),
                Arr.map(weak, (a) => AssociationItem(h, a, { drawing: true }))
              ),
          waiting.length > 0 &&
            h.section
              .key('waiting')
              .class('assoc-waiting')
              .children(h.h2('En attente de nuits'), WaitingLines(h, waiting))
        ),
        h.div
          .class('pane')
          .children(RegularitySection(h, view.sleep.regularity), TaggedSection(h, view.sleep.tags))
      ),
    h.div
      .key('method')
      .class('card folds')
      .children(Method(h, view, caffeine)),
  ]
}

const AnalysesPageNoDeps = Html.component({
  name: 'AnalysesPage',
  props: Schema.Struct({ route: AppRoute.subset(['Analyses']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    analyses: { query: GetAnalyses, args: ({ props }) => ({ days: props.route.search.days }) },
    settings: { query: GetSettings, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Analyses')],
  view: (h) => {
    const { days } = h.props.route.search
    // Off until the settings say so, as the shell's nav
    const caffeine =
      AsyncResult.isSuccess(h.queries.settings) &&
      h.queries.settings.value.features.includes('caffeine')
    return h.main.class('analyses-page').children(
      AsyncResult.match(h.queries.analyses, {
        onInitial: () => [
          PageHead(h, days, null),
          h.div.class('skeleton').children(h.span.class('sr-only').children('Chargement…')),
        ],
        onFailure: () => [
          PageHead(h, days, null),
          h.p.attr('role', 'alert').children('Les analyses ne se chargent pas.'),
        ],
        onSuccess: ({ value }) => Loaded(h, days, value, caffeine),
      })
    )
  },
})

export const AnalysesPage = AnalysesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetAnalyses.layer, GetSettings.layer))
)
