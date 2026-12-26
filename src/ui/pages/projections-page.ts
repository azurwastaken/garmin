import { Layer, Schema, Array as Arr, Option } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { ProjectionsView } from '../../api/views.ts'
import { dayLabel, fmt, hours, longDay, sport, unbroken } from '../../format.ts'
import { SAFE_HIGH, SAFE_LOW } from '../../vision/load.ts'
import type { TargetRace } from '../../vision/projections.ts'
import { FIT_WEEKS, MAX_AHEAD_WEEKS, MIN_WEEKS } from '../../vision/trend.ts'
import type { Projection } from '../../vision/trend.ts'
import { LineChart } from '../charts/line-chart.ts'
import type { LinePoint } from '../charts/line-chart.ts'
import { shortDay } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import {
  changeSaid,
  distanceName,
  leversOf,
  raceDay,
  raceTime,
  timeLead,
  weightSaid,
} from '../projections/words.ts'
import type { Time } from '../projections/words.ts'
import { GetProjections } from '../queries/get-projections.ts'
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
      unbroken(
        `${race.name} est à plus de ${MAX_AHEAD_WEEKS} semaines, trop loin pour y prolonger ${FIT_WEEKS} semaines.`
      )
    )

const TooFew = (h: H, weeks: number, what: string) =>
  h.p
    .class('note muted')
    .children(
      unbroken(
        `Pas encore assez de recul. ${weeks} semaine${weeks > 1 ? 's' : ''} sur les ${MIN_WEEKS} qu’il faut, avec ${what}.`
      )
    )

const raceLink = (h: H, race: TargetRace, words: string) =>
  h.a.attr('href', AppRoute.Race.href({ params: { slug: race.slug } })).children(words)

// The course's own prediction is the page's sentence: the card leads to its race
const Course = (h: H, race: TargetRace | null) =>
  race !== null &&
  h.a
    .class('cta', 'quiet', 'proj-course')
    .attr('href', AppRoute.Race.href({ params: { slug: race.slug } }))
    .children('Voir le parcours de ta course', Icon(h, 'arrow-right', 18))

// The time that matters, on a flat road, how it moved, its band on race day, then its drawing, in
// the order of the page's sentence
const TimeHero = (h: H, time: Time & { readonly last: object }, race: TargetRace | null) => {
  const { projection } = time
  const ahead = raceDay(projection)
  const change = changeSaid(projection)
  return h.section
    .key('time')
    .class('card proj-hero')
    .children(
      h.h2(`${distanceName(time.label)}, selon ta montre`),
      h.p.class('hero').children(raceTime(time.last.value)),
      h.p
        .class('proj-against')
        .children(
          `Une estimation de Garmin, sur route plate.${change === null ? '' : ` ${change}`}`
        ),
      ahead !== null &&
        race !== null &&
        raceTime(ahead.low) !== raceTime(ahead.high) &&
        h.p
          .class('proj-against')
          .children(
            unbroken(
              `Le ${longDay(race.date)}, entre ${raceTime(ahead.low)} et ${raceTime(ahead.high)} si ça continue.`
            )
          ),
      projection.kind === 'too-few'
        ? TooFew(h, projection.weeks, 'une prédiction Garmin')
        : [
            LineChart(h, {
              key: 'time',
              props: {
                points: trendPoints(projection, race),
                color: 'var(--series-1)',
                // Under an hour, as the figure above writes it
                format: time.last.value < 3600 ? { kind: 'duration' } : { kind: 'hours' },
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
type Predictions = NonNullable<ProjectionsView['predictions']>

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
        h.p.class('note muted').children(unbroken(`Selon Garmin, le ${longDay(predictions.day)}.`))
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
              .children(
                Icon(h, lever.icon, 20),
                h.p.class('line-main').children(unbroken(lever.text))
              )
          )
        )
    )

type Sessions = ProjectionsView['load']['planned']

const SessionLines = (h: H, sessions: Sessions, label: string) =>
  h.ul
    .class('lines')
    .attr('aria-label', label)
    .children(
      Arr.map(sessions, (session, index) =>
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

// The next sessions of the calendar, the others one tap away
const SHOWN_SESSIONS = 3
const Planned = (h: H, planned: Sessions) => {
  const others = Arr.drop(planned, SHOWN_SESSIONS)
  return (
    planned.length > 0 &&
    h.section
      .key('planned')
      .class('card proj-planned')
      .children(
        h.h2('Séances prévues'),
        SessionLines(h, Arr.take(planned, SHOWN_SESSIONS), 'Séances prévues'),
        others.length > 0 &&
          h.details.children(
            h.summary(others.length === 1 ? 'La suivante' : `Les ${others.length} suivantes`),
            SessionLines(h, others, 'Les suivantes')
          )
      )
  )
}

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
          unbroken(
            `Ta charge des 7 derniers jours face à ton habitude, ta semaine moyenne des 4 dernières. À 1, c’est comme d’habitude. Entre ${fmt(SAFE_LOW, 1)} et ${fmt(SAFE_HIGH, 1)}, la forme se construit. Au-dessus, ça monte trop vite.`
          )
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
              h.div.class('label').children('Ton habitude'),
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
            title: 'Ta charge des 7 jours face à ton habitude',
            projectionLabel: 'avec les séances prévues',
            bandLabel: 'la forme se construit',
            rules: [
              { value: 1, label: 'comme d’habitude' },
              { value: SAFE_HIGH, label: 'ça monte trop vite' },
            ],
            height: 150,
          },
        })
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
      said !== null && h.p.class('proj-said').children(unbroken(said)),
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
      unbroken(
        `Où mènent les ${FIT_WEEKS} dernières semaines si rien ne change. Une tendance, pas une promesse.`
      )
    ),
    said.length > 0 && h.p(unbroken(`Sur ${FIT_WEEKS} semaines, ${Arr.join(said, ', ')}.`)),
    h.p(
      'La médiane de chaque semaine, puis la pente de Theil–Sen, la médiane des pentes entre toutes les paires de semaines, qu’une semaine à part ne fait pas pencher. La fourchette vient de l’intervalle à 80 % de cette pente. Le bruit d’une semaine à l’autre s’y ajoute.'
    ),
    h.p(
      `Ta charge face à ton habitude est le rapport de la charge aiguë, la somme des 7 derniers jours, à la charge chronique, la moyenne d’une semaine sur les 28 derniers jours (ratio aiguë / chronique). Entre ${fmt(SAFE_LOW, 1)} et ${fmt(SAFE_HIGH, 1)}, la forme se construit sans à-coup. Au-dessus, le risque de blessure grandit.`
    ),
    h.p(
      'La charge d’une séance prévue est sa durée fois la charge par minute de tes séances récentes du même sport. Les prédictions de Garmin valent pour une route plate. Celle du parcours de ta course ajoute son dénivelé.'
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

const Loaded = (h: H, view: ProjectionsView, nutrition: boolean) => {
  const { race, time, load, predictions } = view
  const lead = timeLead(time, race)
  const hasLoad = load.points.length > 0 || load.planned.length > 0
  const hasWeight = nutrition && view.weight.last !== null
  const empty = lead === null && predictions === null && !hasLoad && !hasWeight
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
            .key('panes')
            .class('with-pane', 'proj-page')
            .children(
              h.div.class('proj-main').children(hero, hasLoad && Load(h, load)),
              h.div
                .class('pane')
                .children(
                  Others(h, predictions, time?.last === null ? null : (time?.label ?? null)),
                  Levers(h, load),
                  Planned(h, load.planned),
                  hasWeight && Weight(h, view)
                )
            ),
        ],
    h.div
      .key('method')
      .class('card folds')
      .children(Method(h, view, nutrition)),
  ]
}

const ProjectionsPageNoDeps = Html.component({
  name: 'ProjectionsPage',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    projections: { query: GetProjections, args: () => ({}) },
    settings: { query: GetSettings, args: () => ({}) },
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
        onSuccess: ({ value }) => Loaded(h, value, nutrition),
      })
    )
  },
})

export const ProjectionsPage = ProjectionsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetProjections.layer, GetSettings.layer))
)
