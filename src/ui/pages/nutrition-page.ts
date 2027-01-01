import { Option, Schema, pipe, Array as Arr } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { NUTRITION_SPANS } from '../../api/periods.ts'
import { dayLabel, fmt, fullDate, unbroken } from '../../format.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { LEAN_WINDOW_DAYS } from '../../nutrition/peak.ts'
import { aimOf, targetOn } from '../../nutrition/plan.ts'
import type { Target } from '../../nutrition/plan.ts'
import { MIN_SLOPE_SPAN_DAYS, MIN_SLOPE_WEIGH_INS } from '../../nutrition/trend.ts'
import { LineChart } from '../charts/line-chart.ts'
import { shortDay } from '../charts/shared.ts'
import { LeversCard, PeakCard } from '../nutrition/peak-section.ts'
import { LastWeighIn, PlanCard } from '../nutrition/today-cards.ts'
import { WeightChart } from '../nutrition/weight-chart.ts'
import { kg, statusText, trendLine, weightLead } from '../nutrition/words.ts'
import { GetMeasurements } from '../queries/get-measurements.ts'
import { GetNutrition } from '../queries/get-nutrition.ts'
import { AppRoute } from '../routes.ts'

// The weight, as a trend: the sentence says the pace against the plan agreed with the coach, the
// hero draws the 7-day mean large over the weigh-ins with the target. Beside it the plan and its
// phases (a race's), the last weigh-in, the body's measurements and the protein eaten; then, folded,
// the peak weight and its levers, fat and muscle, and how it is all computed. What to eat and take
// today is /repas'. The plan is data/nutrition/plan.json (the MCP's set_nutrition_plan)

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
      `statut : ${statusText(view.status, view.plan, view.phase).label}`,
    ],
    Arr.filter((part) => part !== null),
    Arr.join(', ')
  )
}

// What is left to the day's target from the mean, or by how much it is past it
const toTarget = (mean: number, target: Target) => {
  const goal = kg(target.kg, 1)
  const left = target.way === 'up' ? target.kg - mean : mean - target.kg
  if (Math.abs(left) < 0.05) {
    return `pile sur ta cible de ${goal}`
  }
  return left > 0
    ? `encore ${kg(left)} jusqu’à ${goal}`
    : `${kg(-left)} ${target.way === 'up' ? 'au-dessus de' : 'sous'} ta cible de ${goal}`
}

const Hero = <M>(h: Html.H<M>, view: NutritionView) => {
  const mean = lastMeanOf(view)
  const status = statusText(view.status, view.plan, view.phase)
  const target = targetOn(view.plan, view.today)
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
              h.div.class('weight-figure').children(
                h.p.class('hero').children(fmt(mean, 1), h.small('kg')),
                h.p.class('weight-figure-words').children(
                  h.span('moyenne sur 7 jours,'),
                  // Where the line may break: inside either, it never does
                  ' ',
                  h.span(unbroken(toTarget(mean, target)))
                ),
                // A gain's paper says it
                view.phase?.kind !== 'surplus' &&
                  h.span.class('status', status.tone).children(status.label)
              ),
              WeightChart(h, {
                key: `weight ${view.span}`,
                props: { days: view.days, target: target.kg },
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
  const { trend, latest, plan, phase } = view
  const { way, pace } = aimOf(plan, phase) ?? { way: 'down', pace: plan.loss_kg_per_week }
  return h.details.children(
    h.summary('Comment c’est calculé'),
    h.p(
      unbroken(
        `La ligne est la moyenne de tes pesées sur 7 jours, qui lisse l’eau et le sel d’un jour. Sa pente, du ${fullDate(trend.from)} au ${fullDate(trend.to)}, donne ton rythme, sur ${trend.weigh_ins} pesée${trend.weigh_ins > 1 ? 's' : ''}. Il en faut au moins ${MIN_SLOPE_WEIGH_INS}, sur ${MIN_SLOPE_SPAN_DAYS} jours.`
      )
    ),
    h.p(
      unbroken(
        `En ${way === 'up' ? 'prise de poids' : 'déficit'}, la bande part de ta moyenne au début de la phase et ${way === 'up' ? 'monte' : 'descend'} de ${fmt(pace.min, 2)} à ${fmt(pace.max, 2)} kg par semaine, le rythme convenu.`
      )
    ),
    h.p(unbroken(statusText(view.status, plan, phase).advice)),
    h.p(
      latest === null
        ? 'Aucune pesée.'
        : unbroken(
            `Dernière pesée, ${kg(latest.weight_kg)} le ${dayLabel(latest.day)}${latest.body_fat_pct === null ? '' : `, ${fmt(latest.body_fat_pct, 1)} % de graisse`}${latest.muscle_mass_kg === null ? '' : `, ${kg(latest.muscle_mass_kg)} de muscle`}.`
          )
    )
  )
}

const Loaded = <M>(
  h: Html.H<M>,
  view: NutritionView,
  measured: Parameters<typeof LastWeighIn>[2]
) =>
  h.div
    .class('with-pane weight-page')
    .children(
      h.div
        .class('weight-main')
        .children(
          Hero(h, view),
          h.div
            .class('card folds')
            .children(Peak(h, view), Composition(h, view.days), Method(h, view))
        ),
      h.div.class('pane weight-pane').children(PlanCard(h, view), LastWeighIn(h, view, measured))
    )

export const NutritionPage = Html.component({
  name: 'NutritionPage',
  props: Schema.Struct({ route: AppRoute.subset(['Nutrition']) }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    nutrition: { query: GetNutrition, args: ({ props }) => ({ span: props.route.search.days }) },
    measurements: { query: GetMeasurements, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Poids')],
  view: (h) => {
    const span = h.props.route.search.days
    const result = h.queries.nutrition
    const view = AsyncResult.isSuccess(result) ? result.value : null
    return h.main(
      h.div.class('page-head').children(
        h.div(
          h.h1('Poids'),
          view !== null &&
            h.p
              .class('lead')
              .children(unbroken(weightLead(view.status, view.trend, view.plan, view.phase)))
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
        onSuccess: ({ value }) => Loaded(h, value, h.queries.measurements),
      })
    )
  },
})
