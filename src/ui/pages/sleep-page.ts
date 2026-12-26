import { Layer, Schema, Array as Arr } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { INSIGHT_MIN_DAYS, SLEEP_PERIODS } from '../../api/periods.ts'
import { dayLabel, fmt, hours, hrvStatus, plural, unbroken } from '../../format.ts'
import type { SleepNight, SleepSpan, SleepView, UsualNight } from '../../stats.ts'
import { LineChart } from '../charts/line-chart.ts'
import { shortDay } from '../charts/shared.ts'
import { StackedColumns } from '../charts/stacked-columns.ts'
import { GetSettings } from '../queries/get-settings.ts'
import { GetSleep } from '../queries/get-sleep.ts'
import { AppRoute } from '../routes.ts'
import { AssociationItem } from '../sleep/association-view.ts'
import { associationsOf } from '../sleep/associations.ts'
import { columns } from '../sleep/columns.ts'
import { Insights } from '../sleep/insights.ts'
import { NightStrip, STAGE_RAMP, Stages } from '../sleep/night.ts'
import { Schedule } from '../sleep/schedule.ts'
import {
  hrvPlace,
  nightLead,
  nightName,
  periodSentence,
  scheduleSentence,
  usualWords,
} from '../sleep/words.ts'

// Sleep, read half awake: the lead says last night against the usual one and what it asks of
// today; the night itself is the figure (its length, its shape on the clock, its stages); the body
// that night beside it. Then the period (one switch for the schedule and the trends), with the
// sleep part on (see features.ts) what goes with a better night and tonight's advice with the meal
// card; the stages and the other measures night by night, and the method, folded.

const PERIOD_LABEL: Record<SleepSpan, string> = {
  30: '30 nuits',
  90: '90 nuits',
  365: '1 an',
  all: 'Tout',
}
const PERIOD_TITLE: Record<SleepSpan, string> = {
  30: 'Tes 30 dernières nuits',
  90: 'Tes 90 dernières nuits',
  365: 'Ta dernière année',
  all: 'Toutes tes nuits',
}

const PageHead = <M>(h: Html.H<M>, lead: string | null) =>
  h.div
    .class('page-head')
    .children(h.div(h.h1('Sommeil'), lead !== null && h.p.class('lead').children(unbroken(lead))))

const Periods = <M>(h: Html.H<M>, days: SleepSpan) =>
  h.nav
    .class('periods')
    .attr('aria-label', 'Période')
    .children(
      Arr.map(SLEEP_PERIODS, (period) =>
        h.a
          .key(String(period))
          .attr('href', AppRoute.Sleep.href({ search: { days: period } }))
          .class(period === days && 'on')
          .attr('aria-current', period === days ? 'page' : undefined)
          .children(PERIOD_LABEL[period])
      )
    )

// The period's title and its switch, over everything the period changes
const PeriodHead = <M>(h: Html.H<M>, days: SleepSpan) =>
  h.div.class('heading').children(h.h2(PERIOD_TITLE[days]), Periods(h, days))

// The night: its name, its length against the usual one, its shape, its stages
const NightHero = <M>(h: Html.H<M>, night: SleepNight, usual: UsualNight, today: string) =>
  h.section
    .key('night')
    .class('card night')
    .children(
      h.h2(nightName(night.day, today)),
      h.div.class('hero').children(hours(night.sleep_s), h.small('de sommeil')),
      usual.sleep_s !== null &&
        h.p
          .class('sub usual-line')
          .children(
            usual.bed_min !== null && usual.wake_min !== null && h.i.attr('aria-hidden', 'true'),
            usualWords(usual)
          ),
      NightStrip(h, night, usual),
      Stages(h, night)
    )

// « 62 ms », and where it sits against Garmin's usual range
const hrvWords = (night: SleepNight) => {
  const { hrv_baseline_low: low, hrv_baseline_high: high } = night
  const place = hrvPlace(night)
  return place === null || low === null || high === null
    ? hrvStatus(night.hrv_status)
    : `${place} ${fmt(low)} à ${fmt(high)}`
}

// The body that night, one line a measure
const NightBody = <M>(h: Html.H<M>, night: SleepNight) => {
  const line = (label: string, value: string, note?: string) =>
    h.li
      .key(label)
      .children(
        h.div.class('line-main').children(label, note !== undefined && h.small(note)),
        h.span.class('line-side').children(value)
      )
  return h.section
    .key('body')
    .class('night-body')
    .children(
      h.h2('Ton corps cette nuit'),
      h.ul
        .class('lines')
        .children(
          line('Variabilité du cœur (HRV)', `${fmt(night.hrv)} ms`, hrvWords(night)),
          line('Cœur au repos', `${fmt(night.resting_hr)} bpm`),
          line('Score de sommeil', `${fmt(night.sleep_score)} / 100`),
          line('Body Battery au réveil', `${fmt(night.body_battery_wake)} / 100`),
          line('Respiration', `${fmt(night.respiration_avg)} par min`),
          line('Oxygène du sang (SpO2)', `${fmt(night.spo2_avg)} %`),
          night.nap_s !== null && night.nap_s > 0 && line('Siestes', hours(night.nap_s))
        )
    )
}

// One measure night by night
const Trend = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string
    readonly heading: string
    readonly title: string
    readonly nights: ReadonlyArray<SleepNight>
    readonly value: (night: SleepNight) => number | null
    readonly hours?: boolean
    // Garmin's usual range behind the line, and its name
    readonly band?: string
  }
) =>
  h.div
    .key(options.key)
    .class('trend')
    .children(
      h.h3(options.heading),
      LineChart(h, {
        key: options.key,
        props: {
          points: Arr.map(options.nights, (night) => ({
            key: night.day,
            label: dayLabel(night.day),
            tick: shortDay(night.day),
            value: options.value(night),
            ...(options.band === undefined
              ? {}
              : { lo: night.hrv_baseline_low, hi: night.hrv_baseline_high }),
          })),
          color: 'var(--series-1)',
          format: options.hours === true ? { kind: 'hours' } : { kind: 'number' },
          title: options.title,
          ...(options.band === undefined ? {} : { bandLabel: options.band }),
          height: 140,
        },
      })
    )

// The period's mean score, against the period before when there is one
const scoreWords = (now: number | null, before: number | null) => {
  if (now === null) {
    return 'Aucun score sur la période.'
  }
  const mean = `Score moyen ${fmt(now)} sur 100`
  const gap = before === null ? null : Math.round(now - before)
  if (gap === null) {
    return `${mean}.`
  }
  return gap === 0
    ? `${mean}, autant que la période d’avant.`
    : `${mean}, ${plural(Math.abs(gap), 'point')} de ${gap > 0 ? 'plus' : 'moins'} que la période d’avant.`
}

// The period: its length against the one before, the schedule, the length and the heart; the
// stages and the other measures night by night folded
const PeriodSection = <M>(h: Html.H<M>, view: SleepView) => {
  const weekly = view.days > 120
  const cols = columns(view.nights, weekly)
  const { deep_pct: deep, rem_pct: rem } = view.averages
  return h.section
    .key('period')
    .class('period')
    .children(
      PeriodHead(h, view.span),
      h.p
        .class('period-sentence')
        .children(unbroken(periodSentence(view.span, view.averages, view.previous))),
      h.div.class('card period-schedule').children(
        h.h3('Horaires'),
        h.p.class('sub').children(unbroken(scheduleSentence(view.averages))),
        Schedule(h, {
          key: 'schedule',
          props: {
            columns: cols,
            usual: { bed_min: view.averages.bed_min, wake_min: view.averages.wake_min },
          },
        })
      ),
      h.div.class('grid cols-2').children(
        h.div.class('card').children(
          Trend(h, {
            key: 'length',
            heading: 'Durée',
            title: 'Durée',
            nights: view.nights,
            value: (n) => n.sleep_s,
            hours: true,
          })
        ),
        h.div.class('card').children(
          Trend(h, {
            key: 'hrv',
            heading: 'Variabilité du cœur (HRV, ms)',
            title: 'HRV',
            nights: view.nights,
            value: (n) => n.hrv,
            band: 'ta plage habituelle',
          })
        )
      ),
      h.div.class('card folds').children(
        h.details.children(
          h.summary(`Les phases, ${weekly ? 'semaine par semaine' : 'nuit par nuit'}`),
          h.p
            .class('note')
            .children(
              deep === null || rem === null
                ? 'Pas de phase mesurée sur la période.'
                : `En moyenne, ${fmt(deep)} % de profond et ${fmt(rem)} % de paradoxal, sur ${view.averages.nights} nuits.`
            ),
          StackedColumns(h, {
            key: 'stages',
            props: {
              columns: Arr.map(cols, (column) => ({
                key: column.key,
                label: column.label,
                values: Arr.map(STAGE_RAMP, (stage) => column[`${stage.key}_s`] / 3600),
              })),
              series: Arr.map(STAGE_RAMP, ({ key, label }) => ({
                key,
                label,
                color: `var(--stage-${key})`,
              })),
              unit: 'h',
              title: weekly ? 'Phases par semaine, moyenne par nuit' : 'Phases par nuit',
            },
          })
        ),
        h.details.children(
          h.summary('Score, cœur au repos et Body Battery'),
          h.p
            .class('note')
            .children(unbroken(scoreWords(view.averages.sleep_score, view.previous.sleep_score))),
          Trend(h, {
            key: 'score',
            heading: 'Score de sommeil, sur 100',
            title: 'Score',
            nights: view.nights,
            value: (n) => n.sleep_score,
          }),
          Trend(h, {
            key: 'resting-hr',
            heading: 'Cœur au repos (bpm), plus bas quand tu récupères',
            title: 'Cœur au repos',
            nights: view.nights,
            value: (n) => n.resting_hr,
          }),
          Trend(h, {
            key: 'body-battery',
            heading: 'Body Battery au réveil, sur 100',
            title: 'Body Battery au réveil',
            nights: view.nights,
            value: (n) => n.body_battery_wake,
          })
        )
      )
    )
}

// What goes with a better night, the strongest three as sentences, their numbers folded
const HelpsSection = <M>(h: Html.H<M>, view: SleepView) => {
  const { found } = associationsOf(view.insights, null)
  const shown = Arr.take(
    Arr.filter(found, (a) => a.strength !== 'faible'),
    3
  )
  return h.section
    .key('helps')
    .class('helps')
    .children(
      h.h2('Ce qui joue sur ton sommeil'),
      h.p
        .class('sub')
        .children(
          `Sur tes ${view.insights.nights} dernières nuits. Une association n’est pas une cause.`
        ),
      shown.length === 0
        ? h.p
            .class('note')
            .children('Rien ne ressort encore. Les liens se dessinent après quelques semaines.')
        : h.div
            .class('helps-list')
            .children(Arr.map(shown, (a) => AssociationItem(h, a, { drawing: false }))),
      h.a.class('more').attr('href', AppRoute.Analyses.href()).children('Toutes les associations')
    )
}

const Method = <M>(h: Html.H<M>, analysis: boolean) =>
  h.details.children(
    h.summary('Comment c’est calculé'),
    h.p(
      'La nuit compte pour le jour où elle finit, comme dans Garmin Connect. D’habitude, c’est la médiane des 30 nuits mesurées avant la dernière.'
    ),
    h.p(
      'La montre donne le total de chaque phase, pas l’heure où elle vient. Le dessin les met bout à bout, de la plus profonde à l’éveil.'
    ),
    h.p(
      'La plage habituelle de la variabilité du cœur (HRV) est celle que Garmin calcule sur tes dernières semaines. Sous elle, le corps récupère encore. Au-delà de 120 nuits, une colonne est la moyenne d’une semaine.'
    ),
    analysis &&
      h.p(
        `Ce qui t’aide compare le score de tes nuits par tranches de 5 nuits au moins, sur ${INSIGHT_MIN_DAYS} jours au moins. Un lien est net quand l’écart dépasse l’incertitude des deux moyennes, possible quand il en fait la moitié. Le détail est dans Analyses.`
      )
  )

const Loaded = <M>(
  h: Html.H<M>,
  view: SleepView,
  parts: { readonly analysis: boolean; readonly diary: boolean }
) => {
  const { analysis, diary } = parts
  const night = view.last
  if (night === null) {
    return [
      PageHead(h, null),
      h.div
        .class('empty')
        .children(
          h.p(
            'Tes nuits viendront ici dès que ta montre les aura envoyées. Leur durée, leurs phases, et ce qu’elles demandent à ta journée.'
          ),
          h.a.class('cta').attr('href', AppRoute.Garmin.href()).children('Connecter Garmin')
        ),
    ]
  }
  return [
    PageHead(h, nightLead(night, view.usual, view.today)),
    h.div.class('sleep-layout').children(
      h.div
        .class('sleep-main')
        .children(
          NightHero(h, night, view.usual, view.today),
          PeriodSection(h, view),
          analysis && HelpsSection(h, view)
        ),
      h.div.class('sleep-pane').children(
        NightBody(h, night),
        ...(analysis
          ? Insights(h, {
              insights: view.insights,
              floored: view.days < INSIGHT_MIN_DAYS,
              today: view.today,
              meals: view.meals,
              diary,
            })
          : [])
      )
    ),
    h.div.key('method').class('card folds').children(Method(h, analysis)),
  ]
}

const SleepPageNoDeps = Html.component({
  name: 'SleepPage',
  props: Schema.Struct({ route: AppRoute.subset(['Sleep']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    sleep: { query: GetSleep, args: ({ props }) => ({ days: props.route.search.days }) },
    settings: { query: GetSettings, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Sommeil')],
  view: (h) => {
    const { days } = h.props.route.search
    // Off until the settings say so, as the shell's nav
    const features = AsyncResult.isSuccess(h.queries.settings)
      ? h.queries.settings.value.features
      : []
    const parts = { analysis: features.includes('sleep'), diary: features.includes('nutrition') }
    return h.main.class('sleep-page').children(
      AsyncResult.match(h.queries.sleep, {
        // The period switch does not wait for the nights
        onInitial: () => [
          PageHead(h, null),
          h.div.class('skeleton').children(h.span.class('sr-only').children('Chargement…')),
          PeriodHead(h, days),
        ],
        onFailure: () => [
          PageHead(h, null),
          h.p.attr('role', 'alert').children('Le sommeil ne se charge pas.'),
        ],
        onSuccess: ({ value }) => Loaded(h, value, parts),
      })
    )
  },
})

export const SleepPage = SleepPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetSleep.layer, GetSettings.layer))
)
