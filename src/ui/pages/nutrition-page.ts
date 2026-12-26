import { Option, Schema, pipe, Array as Arr } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { NUTRITION_SPANS } from '../../api/periods.ts'
import { dayLabel, fmt, fullDate, unbroken } from '../../format.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { LEAN_WINDOW_DAYS } from '../../nutrition/peak.ts'
import { MIN_SLOPE_SPAN_DAYS, MIN_SLOPE_WEIGH_INS } from '../../nutrition/trend.ts'
import { LineChart } from '../charts/line-chart.ts'
import { shortDay } from '../charts/shared.ts'
import { IdeasSection } from '../nutrition/ideas-section.ts'
import { LeversCard, PeakCard } from '../nutrition/peak-section.ts'
import { NutrientsFold, SupplementsToday } from '../nutrition/supplements-section.ts'
import { DayNeed, PlanCard } from '../nutrition/today-cards.ts'
import { WeightChart } from '../nutrition/weight-chart.ts'
import { kg, statusText, trendLine, weightLead } from '../nutrition/words.ts'
import { GetNutrition } from '../queries/get-nutrition.ts'
import { AppRoute } from '../routes.ts'

// The weight, as a trend: the sentence says the pace against the plan agreed with the coach, the
// hero draws the 7-day mean large over the weigh-ins with the target. Beside it, what today needs
// from its type of day, the plan and its phases (a race's), today's supplements to tick; under
// it a day of meal ideas; then, folded, the peak weight and its levers, fat and muscle, the
// supplements' nutrients and how it is all computed. The plan is data/nutrition/plan.json (the
// MCP's set_nutrition_plan), the supplements data/nutrition/supplements.json (set_supplements)

type Span = (typeof NUTRITION_SPANS)[number]

const SPAN_LABEL: Record<Span, string> = { 90: '90 jours', 365: '1 an' }

const ONE_DECIMAL = { kind: 'number', digits: 1 } as const

const lastMeanOf = (view: NutritionView) =>
  Option.getOrNull(Arr.findLast(view.days, (day) => Option.fromNullOr(day.mean)))

// The weight in words, for the hero's label
const summaryOf = (view: NutritionView) => {
  const { latest } = view
  const lastMean = lastMeanOf(view)
  return pipe(
    [
      `Poids sur ${SPAN_LABEL[view.span]}`,
      latest === null
        ? 'aucune pesée'
        : `dernière pesée ${kg(latest.weight_kg)} le ${dayLabel(latest.day)}`,
      lastMean === null ? null : `moyenne sur 7 jours ${kg(lastMean)}`,
      `tendance : ${trendLine(view.trend)}`,
      `statut : ${statusText(view.status, view.plan).label}`,
    ],
    Arr.filter((part) => part !== null),
    Arr.join(', ')
  )
}

// What is left to the plan's target, from the mean
const toTarget = (mean: number, target: number) => {
  const gap = mean - target
  if (Math.abs(gap) < 0.05) {
    return `pile sur ta cible de ${kg(target, 1)}`
  }
  return gap > 0
    ? `encore ${kg(gap)} jusqu’à ${kg(target, 1)}`
    : `${kg(-gap)} sous ta cible de ${kg(target, 1)}`
}

const Hero = <M>(h: Html.H<M>, view: NutritionView) => {
  const mean = lastMeanOf(view)
  const status = statusText(view.status, view.plan)
  return (
    h.section
      // Nothing to draw: the empty block alone, no card around it
      .class(mean === null ? 'weight-hero' : 'card weight-hero')
      .attr('aria-label', summaryOf(view))
      .children(
        h.h2.class('sr-only').children('Ta tendance'),
        mean === null
          ? h.div
              .class('empty')
              .children(
                h.p(
                  'Pas encore de pesée sur cette période. Monte sur la balance le matin, la tendance viendra.'
                )
              )
          : [
              h.div
                .class('weight-figure')
                .children(
                  h.p.class('hero').children(fmt(mean, 1), h.small('kg')),
                  h.p
                    .class('weight-figure-words')
                    .children(
                      h.span('moyenne sur 7 jours, '),
                      h.span(unbroken(toTarget(mean, view.plan.target_kg)))
                    ),
                  h.span.class('status', status.tone).children(status.label)
                ),
              WeightChart(h, {
                key: `weight ${view.span}`,
                props: { days: view.days, target: view.plan.target_kg },
              }),
              h.ul
                .class('weight-legend')
                .attr('aria-label', 'Légende')
                .children(
                  h.li.class('is-mean').children('ta moyenne sur 7 jours'),
                  h.li.class('is-reading').children('une pesée'),
                  Arr.some(view.days, (day) => day.lo !== null) &&
                    h.li.class('is-corridor').children('le rythme du plan'),
                  h.li.class('is-target').children('ta cible')
                ),
            ],
        // A loss too fast is the one the coach warns of: said beside the drawing
        status.tone === 'bad' && h.p.class('tip').children(unbroken(status.advice))
      )
  )
}

// One measure of the weigh-ins, a point a day
const pointsOf = (
  days: NutritionView['days'],
  pick: (day: NutritionView['days'][number]) => number | null
) =>
  Arr.map(days, (day) => ({
    key: day.day,
    label: dayLabel(day.day),
    tick: shortDay(day.day),
    value: pick(day),
  }))

const Composition = <M>(h: Html.H<M>, days: NutritionView['days']) =>
  h.details.children(
    h.summary('Masse grasse et muscle'),
    h.p.class('sub').children('Balance Withings, la première pesée du matin.'),
    h.div.class('weight-composition').children(
      h.div(
        h.h3('Masse grasse (%)'),
        LineChart(h, {
          key: 'fat',
          props: {
            points: pointsOf(days, (day) => day.body_fat_pct),
            color: 'var(--series-2)',
            format: ONE_DECIMAL,
            title: 'Masse grasse',
            dots: true,
          },
        })
      ),
      h.div(
        h.h3('Masse musculaire (kg)'),
        LineChart(h, {
          key: 'muscle',
          props: {
            points: pointsOf(days, (day) => day.muscle_mass_kg),
            color: 'var(--series-3)',
            format: ONE_DECIMAL,
            title: 'Masse musculaire',
            dots: true,
          },
        })
      )
    )
  )

const Peak = <M>(h: Html.H<M>, view: NutritionView) =>
  h.details.children(
    h.summary('Poids de forme et leviers'),
    h.p
      .class('sub')
      .children(
        `Estimé depuis la masse maigre des pesées des ${LEAN_WINDOW_DAYS} derniers jours, en la gardant. La cible du plan reste l’étape proche.`
      ),
    h.div.class('weight-peak-levers').children(PeakCard(h, view), LeversCard(h, view.levers))
  )

const Method = <M>(h: Html.H<M>, view: NutritionView) => {
  const { trend, latest, plan } = view
  const loss = plan.loss_kg_per_week
  return h.details.children(
    h.summary('Comment c’est calculé'),
    h.p(
      unbroken(
        `La ligne est la moyenne de tes pesées sur 7 jours, qui lisse l’eau et le sel d’un jour. Sa pente, du ${fullDate(trend.from)} au ${fullDate(trend.to)}, donne ton rythme, sur ${trend.weigh_ins} pesée${trend.weigh_ins > 1 ? 's' : ''}. Il en faut au moins ${MIN_SLOPE_WEIGH_INS}, sur ${MIN_SLOPE_SPAN_DAYS} jours.`
      )
    ),
    h.p(
      unbroken(
        `En déficit, la bande part de ta moyenne au début de la phase et descend de ${fmt(loss.min, 2)} à ${fmt(loss.max, 2)} kg par semaine, le rythme convenu.`
      )
    ),
    h.p(unbroken(statusText(view.status, plan).advice)),
    h.p(
      latest === null
        ? 'Aucune pesée.'
        : unbroken(
            `Dernière pesée, ${kg(latest.weight_kg)} le ${dayLabel(latest.day)}${latest.body_fat_pct === null ? '' : `, ${fmt(latest.body_fat_pct, 1)} % de graisse`}${latest.muscle_mass_kg === null ? '' : `, ${kg(latest.muscle_mass_kg)} de muscle`}.`
          )
    ),
    h.p(
      'La cible du jour vient de ta séance, faite ou prévue. Les idées de repas comptent kcal et protéines d’après la table CIQUAL de l’ANSES.'
    )
  )
}

const Loaded = <M>(h: Html.H<M>, view: NutritionView) =>
  h.div
    .class('with-pane weight-page')
    .children(
      h.div
        .class('weight-main')
        .children(
          Hero(h, view),
          IdeasSection(h, { ideas: view.ideas, target: view.target, type: view.day.type }),
          h.div
            .class('card folds')
            .children(
              Peak(h, view),
              Composition(h, view.days),
              NutrientsFold(h, view.supplements),
              Method(h, view)
            )
        ),
      h.div
        .class('pane weight-pane')
        .children(
          DayNeed(h, view),
          PlanCard(h, view),
          SupplementsToday(h, { key: view.today, props: { day: view.supplements } })
        )
    )

const NutritionPageNoDeps = Html.component({
  name: 'NutritionPage',
  props: Schema.Struct({ route: AppRoute.subset(['Nutrition']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    nutrition: { query: GetNutrition, args: ({ props }) => ({ span: props.route.search.days }) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Poids')],
  view: (h) => {
    const span = h.props.route.search.days
    const result = h.queries.nutrition
    return h.main(
      h.div.class('page-head').children(
        h.div(
          h.h1('Poids'),
          AsyncResult.isSuccess(result) &&
            h.p
              .class('lead')
              .children(
                unbroken(weightLead(result.value.status, result.value.trend, result.value.plan))
              )
        ),
        h.nav
          .class('periods')
          .attr('aria-label', 'Période')
          .children(
            Arr.map(NUTRITION_SPANS, (period) =>
              h.a
                .key(String(period))
                .attr('href', AppRoute.Nutrition.href({ search: { days: period } }))
                .attr('aria-current', period === span ? 'page' : undefined)
                .class(period === span && 'on')
                .children(SPAN_LABEL[period])
            )
          )
      ),
      AsyncResult.match(result, {
        onInitial: () => h.p.class('muted').children('Chargement…'),
        onFailure: () => h.p.attr('role', 'alert').children('Le poids ne se charge pas.'),
        onSuccess: ({ value }) => Loaded(h, value),
      })
    )
  },
})

export const NutritionPage = NutritionPageNoDeps.pipe(Component.provide(GetNutrition.layer))
