import { Layer, Schema, Array as Arr, Number as Num } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { CaffeineView } from '../../api/views.ts'
import {
  BEDTIME_LEFT_MG,
  DAY_LIMIT_MG,
  HALF_LIFE_H,
  RULE_HOURS,
  STANDARD_COFFEE_MG,
} from '../../caffeine/kinetics.ts'
import { clock, dayLabel, fmt } from '../../format.ts'
import { CafeCard } from '../caffeine/cafe-card.ts'
import { CaffeineCurve } from '../caffeine/curve.ts'
import { SleepComparison } from '../caffeine/sleep-comparison.ts'
import { cafeLead } from '../caffeine/words.ts'
import { LineChart } from '../charts/line-chart.ts'
import { shortDay } from '../charts/shared.ts'
import { StackedColumns } from '../charts/stacked-columns.ts'
import { GetCaffeine } from '../queries/get-caffeine.ts'
import { GetSettings } from '../queries/get-settings.ts'
import { AppRoute } from '../routes.ts'

// Caffeine: whether one more coffee fits today, in one sentence; the curve of what is in the body
// until bedtime against the threshold for sleeping; the drinks to add and today's; the nights
// compared; 30 days folded. The mg left are estimates (caffeine/kinetics.ts). The nights compared, an
// association (caffeine/sleep.ts), are on /analyses beside the rest of the nights' analysis while
// the sleep part is on, here otherwise.

// Minutes after midnight as 13:52 (format.ts's clock counts from noon)
const atMinute = (minutes: number) => clock(minutes - 720)

const DAY_SERIES = [{ key: 'mg', label: 'Caféine', color: 'var(--series-1)' }]

// The drawing, and under it the two figures it does not say: the day's mg and bedtime's
const Hero = <M>(h: Html.H<M>, page: CaffeineView) => {
  const { today } = page
  return h.section
    .class('card cafe-hero')
    .children(
      h.h2.class('sr-only').children("Aujourd'hui dans le corps"),
      CaffeineCurve(h, { key: 'curve', props: { curve: page.curve, today } }),
      h.dl
        .class('facts cafe-facts')
        .children(
          h.div(
            h.dt.class('label').children(`Au coucher, ${today.bedtime.clock}`),
            h.dd
              .class('value')
              .children(`~${fmt(today.bedtime_mg)}`, h.small(`mg, seuil ${BEDTIME_LEFT_MG}`))
          ),
          h.div(
            h.dt.class('label').children("Bu aujourd'hui"),
            h.dd.class('value').children(fmt(today.total_mg), h.small(`mg sur ${DAY_LIMIT_MG}`))
          )
        )
    )
}

// The 30 days, folded: each day's mg, and the hour of its last coffee against the cut-off
const History = <M>(h: Html.H<M>, page: CaffeineView) => {
  const lastDays = Arr.filter(page.days, (day) => day.last_min !== null)
  const late = Arr.filter(lastDays, (day) => (day.last_min ?? 0) > page.cutoff_min).length
  return h.details.class('card cafe-history').children(
    h.summary('Les 30 derniers jours'),
    h.figure(
      h.figcaption
        .class('note')
        .children(
          `${fmt(Num.sumAll(Arr.map(page.days, (day) => day.mg)))} mg en 30 jours. Dernier café après le seuil (${atMinute(page.cutoff_min)}) ${late} jour${late > 1 ? 's' : ''} sur ${lastDays.length}.`
        ),
      StackedColumns(h, {
        key: 'days',
        props: {
          columns: Arr.map(page.days, (day) => ({
            key: day.day,
            label: dayLabel(day.day),
            tick: shortDay(day.day),
            values: [day.mg],
          })),
          series: DAY_SERIES,
          unit: 'mg',
          title: 'Caféine par jour (mg)',
          digits: 0,
          height: 160,
        },
      })
    ),
    h.figure(
      h.figcaption
        .class('note')
        .children("L'heure du dernier café de chaque jour. La bande, après le seuil."),
      LineChart(h, {
        key: 'last',
        props: {
          dots: true,
          points: Arr.map(page.days, (day) => ({
            key: day.day,
            label: dayLabel(day.day),
            tick: shortDay(day.day),
            value: day.last_min,
            lo: page.cutoff_min,
            hi: page.bedtime_min,
          })),
          color: 'var(--series-3)',
          format: { kind: 'minuteOfDay' },
          title: 'Dernière prise',
          bandLabel: `après le seuil (${atMinute(page.cutoff_min)}–${atMinute(page.bedtime_min)})`,
          height: 140,
        },
      })
    )
  )
}

// How the curve and the cut-off are found, folded at the end
const Method = <M>(h: Html.H<M>, page: CaffeineView) => {
  const { today } = page
  return h.details
    .class('card cafe-method')
    .children(
      h.summary('Comment c’est calculé'),
      h.p
        .class('note')
        .children(
          `Les mg dans le corps sont une estimation, pas une mesure. La caféine diminue de moitié en ${HALF_LIFE_H} h en moyenne (EFSA 2015), entre ~2 et ~10 h selon les personnes.`
        ),
      h.p
        .class('note')
        .children(
          `Le dernier café conseillé est à ${today.cutoff.clock}. Un café filtre (${STANDARD_COFFEE_MG} mg) bu avant n’en laisse que ${BEDTIME_LEFT_MG} mg au coucher. Repère des études, ${fmt(RULE_HOURS, 1)} h avant le coucher, soit ${today.rule_cutoff.clock} (Gardiner et al. 2023). La limite de ${DAY_LIMIT_MG} mg par jour est celle de l’EFSA.`
        ),
      h.p
        .class('note')
        .children(
          today.bedtime_source.kind === 'tonight'
            ? `Le coucher de ${today.bedtime.clock} vient du conseil sommeil de ce soir.`
            : `Le coucher de ${today.bedtime.clock} est celui par défaut, faute d’assez de nuits pour le conseil sommeil.`
        )
    )
}

const Loaded = <M>(h: Html.H<M>, page: CaffeineView, analyses: boolean) => [
  h.div
    .class('page-head')
    .children(h.div(h.h1('Café'), h.p.class('lead').children(cafeLead(page.today)))),
  h.div
    .class('cafe-layout')
    .children(
      Hero(h, page),
      CafeCard(h, { props: { today: page.today } }),
      h.div
        .class('cafe-rest')
        .children(
          analyses
            ? h.p
                .key('analyses')
                .class('note')
                .children(
                  h.a.attr('href', AppRoute.Analyses.href()).children('Caféine et sommeil'),
                  ', tes nuits avec et sans caféine au coucher, dans Analyses.'
                )
            : SleepComparison(h, page.sleep),
          History(h, page),
          Method(h, page)
        )
    ),
]

const CaffeinePageNoDeps = Html.component({
  name: 'CaffeinePage',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    page: { query: GetCaffeine, args: () => ({}) },
    settings: { query: GetSettings, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Café')],
  view: (h) => {
    // The nights compared are on /analyses while the sleep part is on (see the shell's nav)
    const analyses =
      AsyncResult.isSuccess(h.queries.settings) &&
      h.queries.settings.value.features.includes('sleep')
    return h.main.class('cafe-page').children(
      AsyncResult.match(h.queries.page, {
        onInitial: () => [h.h1('Café'), h.p.class('muted').children('Chargement…')],
        onFailure: () => [
          h.h1('Café'),
          h.p.attr('role', 'alert').children('Le suivi de la caféine ne se charge pas.'),
        ],
        onSuccess: ({ value }) => Loaded(h, value, analyses),
      })
    )
  },
})

export const CaffeinePage = CaffeinePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetCaffeine.layer, GetSettings.layer))
)
