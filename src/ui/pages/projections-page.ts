import { Layer, Schema, Array as Arr, Option } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { ProjectionsView, RunsView } from '../../api/views.ts'
import { dayLabel, duration, fmt, hours, longDay, sport, unbroken } from '../../format.ts'
import { SAFE_HIGH, SAFE_LOW } from '../../vision/load.ts'
import type { TargetRace } from '../../vision/projections.ts'
import { FIT_WEEKS, MAX_AHEAD_WEEKS, MIN_WEEKS } from '../../vision/trend.ts'
import type { Projection } from '../../vision/trend.ts'
import { LineChart } from '../charts/line-chart.ts'
import type { LinePoint } from '../charts/line-chart.ts'
import { shortDay } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import {
  changeOf,
  distanceName,
  leversOf,
  raceDay,
  timeLead,
  weightSaid,
} from '../projections/words.ts'
import type { Time } from '../projections/words.ts'
import { GetProjections } from '../queries/get-projections.ts'
import { GetRuns } from '../queries/get-runs.ts'
import { GetSettings } from '../queries/get-settings.ts'
import { AppRoute } from '../routes.ts'

// « Qu'est-ce que je vaux aujourd'hui ? » Garmin's predicted time for the next race's distance, how
// it moved and where its last weeks lead by race day, in its band; the other distances; what the
// training load says of the weeks to come, as sentences; then the load and the weight drawn, and
// the method folded. Trends, not forecasts. The race is the races part's (see features.ts), the
// weight the nutrition part's: each shows while its part is on.

type Trend = Extract<Projection, { readonly kind: 'trend' }>
type H = Html.H<never>

// The weeks read, then the weeks ahead, dashed, in their band: the band opens at the last week
const trendPoints = (trend: Trend, race: TargetRace | null): Array<LinePoint> => {
  const last = trend.weeks.length - 1
  return [
    ...Arr.map(trend.weeks, (week, index) => ({
      key: week.day,
      label: `Semaine au ${shortDay(week.day)}`,
      tick: shortDay(week.day),
      value: week.value,
      ...(index === last ? { lo: week.value, hi: week.value } : {}),
    })),
    ...Arr.map(trend.ahead, (point) => ({
      key: point.day,
      label:
        race !== null && point.day === race.date
          ? `${race.name}, ${shortDay(point.day)}`
          : shortDay(point.day),
      tick: shortDay(point.day),
      value: point.value,
      lo: point.low,
      hi: point.high,
      projected: true,
    })),
  ]
}

// Why a trend carries nowhere: a race too far for the weeks read. Without a race, nothing to say.
const TooFar = (h: H, race: TargetRace | null) =>
  race !== null &&
  h.p
    .class('note muted')
    .children(
      `${race.name} est à plus de ${MAX_AHEAD_WEEKS} semaines, trop loin pour y prolonger ${FIT_WEEKS} semaines.`
    )

const TooFew = (h: H, weeks: number, what: string) =>
  h.p
    .class('note muted')
    .children(
      `Pas encore assez de recul. ${weeks} semaine${weeks > 1 ? 's' : ''} sur les ${MIN_WEEKS} qu’il faut, avec ${what}.`
    )

const raceLink = (h: H, race: TargetRace, words: string) =>
  h.a.attr('href', AppRoute.Race.href({ params: { slug: race.slug } })).children(words)

// The course's own prediction, beside Garmin's flat one
const Course = (h: H, race: TargetRace | null) =>
  race !== null &&
  race.predicted_s !== null &&
  h.p
    .class('note proj-course')
    .children(
      `Sur son parcours, avec le dénivelé, la prévision de la course dit ${hours(race.predicted_s)}. `,
      raceLink(h, race, 'Voir la course')
    )

// The time that matters: today's, how it moved, where it leads in its band, then its drawing
const TimeHero = (h: H, time: Time & { readonly last: object }, race: TargetRace | null) => {
  const { projection } = time
  const change = projection.kind === 'trend' ? changeOf(projection) : null
  const ahead = raceDay(projection)
  return h.section
    .key('time')
    .class('card proj-hero')
    .children(
      h.h2(`${distanceName(time.label)}, selon ta montre`),
      h.p.class('hero').children(hours(time.last.value)),
      h.p
        .class('proj-against')
        .children(
          change !== null && [h.strong(change.gain), ` ${change.since}. `],
          h.span.class('muted').children('Une estimation de Garmin, sur route plate.')
        ),
      ahead !== null &&
        race !== null &&
        h.p
          .class('proj-ahead')
          .children(
            `Le ${longDay(race.date)}, si ça continue, `,
            h.strong(hours(ahead.value)),
            hours(ahead.low) === hours(ahead.high)
              ? '.'
              : `, entre ${hours(ahead.low)} et ${hours(ahead.high)}.`
          ),
      projection.kind === 'too-few'
        ? TooFew(h, projection.weeks, 'une prédiction Garmin')
        : [
            LineChart(h, {
              key: 'time',
              props: {
                points: trendPoints(projection, race),
                color: 'var(--series-1)',
                format: { kind: 'hours' },
                title: 'Prédiction Garmin',
                projectionLabel: 'si la tendance continue',
                bandLabel: 'fourchette à 80 %',
                invert: true,
                height: 200,
              },
            }),
            ahead === null && TooFar(h, race),
          ],
      Course(h, race)
    )
}

// A trail: Garmin's flat predictions do not hold, the course's own does
const TrailHero = (h: H, race: TargetRace | null) =>
  h.section
    .key('time')
    .class('card proj-hero')
    .children(
      h.h2(race === null ? 'La prochaine course' : race.name),
      race?.predicted_s !== null && race?.predicted_s !== undefined
        ? [
            h.p.class('hero').children(hours(race.predicted_s)),
            h.p
              .class('proj-against')
              .children(
                'La prévision du parcours, avec son dénivelé. ',
                raceLink(h, race, 'Voir la course')
              ),
          ]
        : h.p
            .class('note')
            .children(
              'La prévision du parcours est sur sa ',
              race === null ? 'page' : raceLink(h, race, 'page'),
              '.'
            )
    )

// Garmin's predictions, by the column of each distance
const DISTANCES = [
  { label: '5 km', name: '5 km', of: (p: Predictions) => p.race_5k_s },
  { label: '10 km', name: '10 km', of: (p: Predictions) => p.race_10k_s },
  { label: 'semi-marathon', name: 'Semi', of: (p: Predictions) => p.race_half_s },
  { label: 'marathon', name: 'Marathon', of: (p: Predictions) => p.race_marathon_s },
] as const
type Predictions = NonNullable<RunsView['predictions']>

// Under an hour as a watch writes it, 19:42; else 1 h 31
const raceTime = (seconds: number) => (seconds < 3600 ? duration(seconds) : hours(seconds))

// The distances other than the race's, as Garmin predicts them today
const Others = (h: H, predictions: Predictions | null, shown: string | null) => {
  const others = Arr.filter(
    DISTANCES,
    (distance) =>
      distance.label !== shown && predictions !== null && distance.of(predictions) !== null
  )
  return (
    predictions !== null &&
    others.length > 0 &&
    h.section
      .key('others')
      .class('card proj-others')
      .children(
        h.h2(shown === null ? 'Tes distances' : 'Tes autres distances'),
        h.div
          .class('facts')
          .children(
            Arr.map(others, (distance) =>
              h.div
                .key(distance.label)
                .children(
                  h.div.class('label').children(distance.name),
                  h.div.class('value').children(raceTime(distance.of(predictions) ?? 0))
                )
            )
          ),
        h.p.class('note muted').children(`Selon Garmin, le ${longDay(predictions.day)}.`)
      )
  )
}

const Levers = (h: H, load: ProjectionsView['load']) =>
  h.section
    .key('levers')
    .class('card proj-levers')
    .children(
      h.h2('Ce qui le ferait bouger'),
      h.ul
        .class('lines')
        .children(
          Arr.map(leversOf(load), (lever, index) =>
            h.li
              .key(String(index))
              .children(Icon(h, lever.icon, 20), h.p.class('line-main').children(lever.text))
          )
        )
    )

const Planned = (h: H, planned: ProjectionsView['load']['planned']) =>
  planned.length > 0 &&
  h.details.class('proj-planned').children(
    h.summary(`Les séances prévues (${planned.length})`),
    h.ul
      .class('lines')
      .attr('aria-label', 'Séances prévues')
      .children(
        Arr.map(planned, (session, index) =>
          h.li
            .key(`${session.day}-${index}`)
            .children(
              h.div
                .class('line-main')
                .children(
                  session.name,
                  ' ',
                  h.small(
                    session.load === null
                      ? `${dayLabel(session.day)}, non estimée, pas de séance récente de ${session.sport === null ? 'ce sport' : sport(session.sport)}`
                      : dayLabel(session.day)
                  )
                ),
              session.load !== null &&
                h.div.class('line-side').children(`charge ${fmt(session.load)}`)
            )
        )
      )
  )

const Load = (h: H, load: ProjectionsView['load']) => {
  const today = Option.getOrUndefined(Arr.findLast(load.points, (point) => !point.projected))
  return h.section
    .key('load')
    .class('card proj-load')
    .children(
      h.h2('Charge et forme'),
      h.p
        .class('note')
        .children(
          `Ta charge des 7 derniers jours sur ta semaine moyenne des 28. Entre ${fmt(SAFE_LOW, 1)} et ${fmt(SAFE_HIGH, 1)}, la forme se construit sans à-coup.`
        ),
      today !== undefined &&
        h.div
          .class('facts')
          .children(
            h.div(
              h.div.class('label').children('7 derniers jours'),
              h.div.class('value').children(fmt(today.acute))
            ),
            h.div(
              h.div.class('label').children('Semaine moyenne'),
              h.div.class('value').children(fmt(today.chronic))
            )
          ),
      today !== undefined &&
        LineChart(h, {
          key: 'load',
          props: {
            points: Arr.map(load.points, (point) => ({
              key: point.day,
              label: dayLabel(point.day),
              tick: shortDay(point.day),
              value: point.ratio,
              lo: SAFE_LOW,
              hi: SAFE_HIGH,
              projected: point.projected,
            })),
            color: 'var(--series-1)',
            format: { kind: 'number', digits: 2 },
            title: 'Ratio aiguë / chronique',
            projectionLabel: 'avec les séances prévues',
            bandLabel: `zone ${fmt(SAFE_LOW, 1)}–${fmt(SAFE_HIGH, 1)}`,
            height: 150,
          },
        }),
      Planned(h, load.planned)
    )
}

const Weight = (h: H, view: ProjectionsView) => {
  const { weight, race } = view
  const said = weightSaid(weight, race)
  const { projection } = weight
  return h.section
    .key('weight')
    .class('card proj-weight')
    .children(
      h.h2('Poids'),
      said !== null && h.p.class('proj-said').children(said),
      projection.kind === 'too-few'
        ? TooFew(h, projection.weeks, 'une pesée')
        : [
            LineChart(h, {
              key: 'weight',
              props: {
                points: trendPoints(projection, race),
                color: 'var(--series-1)',
                format: { kind: 'number', digits: 1, unit: 'kg' },
                title: 'Poids',
                projectionLabel: 'si la tendance continue',
                bandLabel: 'fourchette à 80 %',
                height: 150,
              },
            }),
            raceDay(projection) === null && TooFar(h, race),
          ]
    )
}

// A slope with its sign, none on one that reads zero: −29 s, +0,2 kg
const signed = (value: number, text: (magnitude: number) => string) => {
  const magnitude = text(Math.abs(value))
  if (magnitude === text(0)) {
    return magnitude
  }
  return `${value < 0 ? '−' : '+'}${magnitude}`
}
const seconds = (value: number) => `${Math.round(value)} s`
const kg = (value: number) => `${fmt(value, 1)} kg`

const Method = (h: H, view: ProjectionsView, nutrition: boolean) => {
  const slopes = [
    view.time?.projection.kind === 'trend' &&
      `ta prédiction ${signed(view.time.projection.slope, seconds)} par semaine`,
    nutrition &&
      view.weight.projection.kind === 'trend' &&
      `ton poids ${signed(view.weight.projection.slope, kg)} par semaine`,
  ]
  const said = Arr.filter(slopes, (slope): slope is string => typeof slope === 'string')
  return h.details.children(
    h.summary('Comment c’est calculé'),
    h.p(
      `Où mènent les ${FIT_WEEKS} dernières semaines si rien ne change. Une tendance, pas une promesse.`
    ),
    said.length > 0 && h.p(`Sur ${FIT_WEEKS} semaines, ${Arr.join(said, ', ')}.`),
    h.p(
      'La médiane de chaque semaine, puis la pente de Theil–Sen, la médiane des pentes entre toutes les paires de semaines, qu’une semaine à part ne fait pas pencher. La fourchette vient de l’intervalle à 80 % de cette pente. Le bruit d’une semaine à l’autre s’y ajoute.'
    ),
    h.p(
      'La charge d’une séance prévue est sa durée fois la charge par minute de tes séances récentes du même sport. Les prédictions de Garmin valent pour une route plate.'
    )
  )
}

// Nothing to say yet: what will come here, and the one thing to do
const Empty = (h: H) =>
  h.div
    .key('empty')
    .class('empty')
    .children(
      h.p(
        'Ici, ce que tu vaux sur 5 km, 10 km, semi et marathon, et où ça mène le jour de ta course. Ta montre le calcule après quelques sorties avec le cardio.'
      ),
      h.a
        .class('cta')
        .attr('href', AppRoute.Garmin.href({ search: {} }))
        .children('Relier ma montre')
    )

const predictionsOf = (runs: AsyncResult.AsyncResult<RunsView, unknown>) =>
  Option.getOrNull(Option.map(AsyncResult.value(runs), (view) => view.predictions))

const Loaded = (
  h: H,
  view: ProjectionsView,
  parts: {
    readonly nutrition: boolean
    readonly predictions: Predictions | null
  }
) => {
  const { race, time, load } = view
  const lead = timeLead(time, race)
  const hasLoad = load.points.length > 0 || load.planned.length > 0
  const hasWeight = parts.nutrition && view.weight.last !== null
  const empty = lead === null && parts.predictions === null && !hasLoad && !hasWeight
  const hero =
    time === null
      ? TrailHero(h, race)
      : time.last !== null && TimeHero(h, { ...time, last: time.last }, race)
  return [
    h.header
      .key('head')
      .class('page-head')
      .children(
        h.div(
          h.h1('Projections'),
          h.p.class('lead').children(unbroken(lead ?? 'Ta montre n’a pas encore de prédiction.'))
        )
      ),
    empty
      ? Empty(h)
      : [
          h.div
            .key('top')
            .class('proj-top')
            .children(
              hero,
              h.div
                .class('proj-pane')
                .children(
                  Others(h, parts.predictions, time?.last === null ? null : (time?.label ?? null)),
                  Levers(h, load)
                )
            ),
          (hasLoad || hasWeight) &&
            h.div
              .key('more')
              .class('proj-more')
              .children(hasLoad && Load(h, load), parts.nutrition && Weight(h, view)),
        ],
    h.div
      .key('method')
      .class('card folds')
      .children(Method(h, view, parts.nutrition)),
  ]
}

const ProjectionsPageNoDeps = Html.component({
  name: 'ProjectionsPage',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    projections: { query: GetProjections, args: () => ({}) },
    settings: { query: GetSettings, args: () => ({}) },
    // Garmin's prediction for every distance, the latest
    runs: { query: GetRuns, args: () => ({ span: 26 as const }) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Projections')],
  view: (h) => {
    // Off until the settings say so, as the shell's nav
    const nutrition =
      AsyncResult.isSuccess(h.queries.settings) &&
      h.queries.settings.value.features.includes('nutrition')
    return h.main.class('projections').children(
      ...AsyncResult.match(h.queries.projections, {
        onInitial: () => [
          h.h1('Projections'),
          h.div
            .class('skeleton proj-waiting')
            .children(h.span.class('sr-only').children('Chargement…')),
        ],
        onFailure: () => [
          h.h1('Projections'),
          h.p.attr('role', 'alert').children('Les projections ne se chargent pas.'),
        ],
        onSuccess: ({ value }) =>
          Loaded(h, value, { nutrition, predictions: predictionsOf(h.queries.runs) }),
      })
    )
  },
})

export const ProjectionsPage = ProjectionsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetProjections.layer, GetSettings.layer, GetRuns.layer))
)
