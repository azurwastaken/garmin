import { Layer, Schema, Array as Arr, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { ActivityView, StrengthView } from '../../api/views.ts'
import {
  duration,
  fmt,
  localTime,
  longDay,
  pace,
  plural,
  sessionName,
  sport,
  unbroken,
} from '../../format.ts'
import { LineChart } from '../charts/line-chart.ts'
import { zoneParts } from '../charts/parts.ts'
import { RouteMap } from '../charts/route-map.ts'
import { SegmentedBar } from '../charts/segmented-bar.ts'
import { minuteMark, minuteMarks } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import { AreaDownload, AreaDownloadLayer, AreaStatus } from '../map/area-download.ts'
import { PointHint, RaceMap, RaceMapHint } from '../map/race-map.ts'
import { minuteIndexAt, pointAtTime } from '../map/track-time.ts'
import { GetActivity } from '../queries/get-activity.ts'
import { GetSettings } from '../queries/get-settings.ts'
import { GetStrength } from '../queries/get-strength.ts'
import { AppRoute } from '../routes.ts'
import { listed } from '../strength/words.ts'

import { sportIcon, timeSaid } from './activities-page.ts'

// One session, as the coach reads it: what it was in one or two sentences, its main figure, its
// route large, its pace, heart and climb on one time axis with one cursor (the map's too), its
// intensity as one bar with words; beside it from 1024px, under it before, every other figure,
// the kilometres and the laps, folded. A strength session shows the exercises the logbook holds
// for its day, while that part of the app is on.
//
// The route is drawn flat with no tiles at all, so nothing about where you run leaves the app.
// With the races on (an optional part, see features.ts) it stands in 3D on this server's own tiles:
// at once when a local area holds the route (a race's, an earlier run's). Elsewhere « Voir en 3D »
// asks the server to download the area's IGN relief and photos (races/areas.ts): IGN then
// receives a rectangle around the run, from the server, never from the browser. Each new place is
// asked for by its own click.

type Activity = NonNullable<ActivityView>
type Lap = Activity['laps'][number]
type Zones = NonNullable<Activity['zones']>

const INTENSITY: Record<string, string> = {
  active: 'effort',
  rest: 'repos',
  warmup: 'échauffement',
  cooldown: 'retour au calme',
  recovery: 'récup',
  interval: 'fractionné',
}

// An activity has no segments, aid stations or cutoffs to mark on its map
const NONE: ReadonlyArray<never> = []

// Over this share of the time in zones 1 and 2, easy; over HARD_SHARE in zones 4 and 5, hard (the
// app's own rule, after the polarised model's 80 % easy)
const EASY_SHARE = 0.8
const HARD_SHARE = 0.2
// Under this decoupling the heart held steady, the effort stayed aerobic (Friel's 5 %)
const STEADY_DECOUPLING = 5
// A climb worth a word on foot: the app's own rule
const CLIMB_M = 300

const ActivityPageMessage = UiSchema.TaggedEnum({
  HoveredChart: { index: Schema.NullOr(Schema.Finite) },
  HoveredMap: { index: Schema.NullOr(Schema.Finite) },
})

// The activity's id, null for an address that cannot be one (as the server would refuse it)
const idOf = (route: { readonly params: { readonly id: string } }) => {
  const id = Number(route.params.id)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

const hasDistance = (a: Pick<Activity, 'distance_km'>) =>
  a.distance_km !== null && a.distance_km >= 0.05

// « 52 des 58 minutes », « 1 h 40 sur 2 h 05 », « 45 min » without the whole
const partOf = (part: number, whole: number | null) => {
  if (whole === null) {
    return timeSaid(part)
  }
  return whole < 3600
    ? `${fmt(Math.round(part / 60))} des ${fmt(Math.round(whole / 60))} minutes`
    : `${timeSaid(part)} sur ${timeSaid(whole)}`
}

// The zones in three: easy (1, 2), tempo (3), hard (4, 5)
const zoneThirds = (zones: Zones) => ({
  easy: zones.z1_s + zones.z2_s,
  tempo: zones.z3_s,
  hard: zones.z4_s + zones.z5_s,
})

const isStrength = (a: Pick<Activity, 'sport'>) => Str.includes(a.sport, 'strength')

type StrengthFigures = Pick<Activity, 'sport' | 'moving_s' | 'rpe'>
type Exercise = { readonly name: string; readonly summary: string }

// A strength session says nothing of endurance: its exercises and their sets when they are known,
// else its time and its effort
export const strengthLead = (a: StrengthFigures, exercises: ReadonlyArray<Exercise>) => {
  const noun = `Une séance de ${Str.toLowerCase(sport(a.sport))}`
  if (exercises.length > 0) {
    return `${noun}, ${listed(Arr.map(exercises, (exercise) => `${exercise.name} (${exercise.summary})`))}.`
  }
  const time = a.moving_s === null ? noun : `${noun} de ${timeSaid(a.moving_s)}`
  return a.rpe === null ? `${time}.` : `${time}, effort ressenti ${fmt(a.rpe)} sur 10.`
}

// What the session was, from its time in each zone, else from its figures
const character = (a: Activity) => {
  const noun = hasDistance(a) ? 'Une sortie' : 'Une séance'
  const thirds = a.zones === null ? null : zoneThirds(a.zones)
  // The zones say which kind; the whole is the session's own time, the zones may cover less
  const total = thirds === null ? 0 : thirds.easy + thirds.tempo + thirds.hard
  if (thirds !== null && total > 0) {
    if (thirds.easy / total >= EASY_SHARE) {
      return `${noun} facile, ${partOf(thirds.easy, a.moving_s)} en endurance.`
    }
    if (thirds.hard / total >= HARD_SHARE) {
      return `${noun} dure, ${timeSaid(thirds.hard)} au seuil ou au-delà.`
    }
    return `${noun} soutenue, ${timeSaid(thirds.tempo + thirds.hard)} au-dessus de l’endurance.`
  }
  if (!hasDistance(a)) {
    return `Une séance de ${Str.toLowerCase(sport(a.sport))}.`
  }
  return a.moving_s === null
    ? null
    : `${fmt(a.distance_km, 1)} km en ${timeSaid(a.moving_s)}, ${speedSaid(a)}.`
}

const speedSaid = (a: Pick<Activity, 'on_foot' | 'pace_s' | 'speed_kmh'>) =>
  a.on_foot ? `à ${pace(a.pace_s)} /km` : `à ${fmt(a.speed_kmh, 1)} km/h`

// The efforts of a session of intervals: its active laps, when rests or recoveries part them
export const effortsOf = (laps: ReadonlyArray<Lap>) => {
  const parted = Arr.some(laps, (lap) => lap.intensity === 'rest' || lap.intensity === 'recovery')
  return Arr.filter(
    laps,
    (lap) => lap.intensity === 'interval' || (parted && lap.intensity === 'active')
  )
}

// The one thing worth saying after it: the efforts, the heart's drift, the climb
const notable = (a: Activity) => {
  const efforts = effortsOf(a.laps)
  if (efforts.length >= 2) {
    const metres = Arr.reduce(efforts, 0, (sum, lap) => sum + (lap.distance_m ?? 0))
    const seconds = Arr.reduce(efforts, 0, (sum, lap) => sum + (lap.moving_s ?? 0))
    if (!a.on_foot || metres === 0 || seconds === 0) {
      return `${fmt(efforts.length)} efforts.`
    }
    return `${fmt(efforts.length)} efforts, à ${pace(seconds / (metres / 1000))} /km en moyenne.`
  }
  if (a.decoupling_pct !== null) {
    return a.decoupling_pct < STEADY_DECOUPLING
      ? 'Ton cœur est resté stable d’une moitié à l’autre.'
      : `Ton cœur a monté à effort égal en seconde moitié (dérive de ${fmt(a.decoupling_pct, 1)} %), souvent la fatigue ou la chaleur.`
  }
  if (a.on_foot && (a.ascent_m ?? 0) >= CLIMB_M) {
    return `${fmt(a.ascent_m)} m de montée.`
  }
  return null
}

// The coach's one or two sentences
export const sessionLead = (a: Activity) =>
  isStrength(a)
    ? strengthLead(a, [])
    : Arr.join(
        Arr.filter([character(a), notable(a)], (part) => part !== null),
        ' '
      )

// The zones in words: « 52 min facile, 4 min au tempo, 2 min au seuil et au-delà. »
export const zonesSaid = (zones: Zones) => {
  const { easy, tempo, hard } = zoneThirds(zones)
  const parts = Arr.filter(
    [
      [easy, 'facile'],
      [tempo, 'au tempo'],
      [hard, 'au seuil et au-delà'],
    ] as const,
    ([seconds]) => seconds >= 30
  )
  return parts.length === 0
    ? null
    : `${Str.capitalize(
        Arr.join(
          Arr.map(parts, ([seconds, word]) => `${timeSaid(seconds)} ${word}`),
          ', '
        )
      )}.`
}

const Fact = <M>(h: Html.H<M>, label: string, value: string, unit?: string) =>
  h.div(
    h.div.class('label').children(label),
    h.div.class('value').children(value, unit !== undefined && value !== '–' && h.small(unit))
  )

const Back = <M>(h: Html.H<M>) =>
  h.a
    .class('back')
    .attr('href', AppRoute.Activities.href())
    .children(Icon(h, 'chevron-left', 20), 'Séances')

const NotFound = <M>(h: Html.H<M>) =>
  h.main(
    h.header
      .class('page-head')
      .children(
        h.div(
          Back(h),
          h.h1('Séance introuvable'),
          h.p
            .class('note')
            .children(
              'Elle n’est pas (encore) en base. ',
              h.a.attr('href', AppRoute.Activities.href()).children('Retour aux séances')
            )
        )
      )
  )

const timeOrDash = (seconds: number | null) => (seconds === null ? '–' : timeSaid(seconds))

// The main figure and the three that go with it
const Figure = <M>(h: Html.H<M>, a: Activity) =>
  h.section
    .class('session-figure')
    .children(
      h.p
        .class('hero')
        .children(hasDistance(a) ? [fmt(a.distance_km, 2), h.small('km')] : timeOrDash(a.moving_s)),
      h.div
        .class('facts')
        .children(
          hasDistance(a)
            ? [
                Fact(h, 'Durée', duration(a.moving_s)),
                a.on_foot
                  ? Fact(h, 'Allure', pace(a.pace_s), '/km')
                  : Fact(h, 'Vitesse', fmt(a.speed_kmh, 1), 'km/h'),
                Fact(h, 'FC moyenne', fmt(a.avg_hr), 'bpm'),
                (a.ascent_m ?? 0) > 0 && Fact(h, 'D+', fmt(a.ascent_m), 'm'),
              ]
            : [
                Fact(h, 'FC moyenne', fmt(a.avg_hr), 'bpm'),
                Fact(h, 'Charge', fmt(a.training_load)),
                Fact(h, 'Calories', fmt(a.calories), 'kcal'),
              ]
        )
    )

// Every other figure, folded, the notes beside what they temper
// A run's stride, measured at the wrist
const StrideFacts = <M>(h: Html.H<M>, a: Activity) => [
  a.ground_contact_ms !== null && Fact(h, 'Contact au sol', fmt(a.ground_contact_ms), 'ms'),
  a.vertical_oscillation_cm !== null &&
    Fact(h, 'Oscillation verticale', fmt(a.vertical_oscillation_cm, 1), 'cm'),
  a.vertical_ratio_pct !== null && Fact(h, 'Rapport vertical', fmt(a.vertical_ratio_pct, 1), '%'),
  a.step_length_m !== null && Fact(h, 'Longueur de pas', fmt(a.step_length_m, 2), 'm'),
]

// What the session was planned as, done with and measured by
const About = <M>(h: Html.H<M>, a: Activity) =>
  (a.workout_name !== null || (a.gear ?? '') !== '' || a.device !== null) &&
  h.dl
    .class('session-about')
    .children(
      a.workout_name !== null && [
        h.dt('Séance prévue'),
        h.dd.class('as-is').children(sessionName(a.workout_name)),
      ],
      a.gear !== null && a.gear !== '' && [h.dt('Matériel'), h.dd.class('as-is').children(a.gear)],
      a.device !== null && [h.dt('Montre'), h.dd.class('as-is').children(a.device)]
    )

const AllFigures = <M>(h: Html.H<M>, a: Activity) => {
  const distance = hasDistance(a)
  return h.details
    .class('session-more')
    .children(
      h.summary(h.h2('Tous les chiffres')),
      h.div
        .class('facts')
        .children(
          a.elapsed_s !== null &&
            a.moving_s !== null &&
            a.elapsed_s - a.moving_s > 60 &&
            Fact(h, 'Pauses comprises', duration(a.elapsed_s)),
          !distance && Fact(h, 'Durée', duration(a.moving_s)),
          Fact(h, 'FC max', fmt(a.max_hr), 'bpm'),
          distance && (a.descent_m ?? 0) > 0 && Fact(h, 'D−', fmt(a.descent_m), 'm'),
          a.cadence !== null &&
            Fact(h, 'Cadence', fmt(a.cadence), a.on_foot ? 'pas/min' : 'tr/min'),
          StrideFacts(h, a),
          a.avg_power !== null && Fact(h, 'Puissance', fmt(a.avg_power), 'W'),
          distance && Fact(h, 'Charge', fmt(a.training_load)),
          Fact(
            h,
            'Effet aérobie / anaérobie',
            `${fmt(a.aerobic_te, 1)} / ${fmt(a.anaerobic_te, 1)}`
          ),
          a.decoupling_pct !== null &&
            Fact(
              h,
              a.on_foot ? 'Découplage allure/FC' : 'Découplage vitesse/FC',
              fmt(a.decoupling_pct, 1),
              '%'
            ),
          a.rpe !== null && Fact(h, 'Effort ressenti', fmt(a.rpe), '/ 10'),
          distance && Fact(h, 'Calories', fmt(a.calories), 'kcal')
        ),
      a.decoupling_pct !== null &&
        h.p
          .class('note', 'muted')
          .children(
            'Découplage : de combien la vitesse par battement baisse de la 1re à la 2e moitié. Sous 5 %, l’effort est resté aérobie.'
          ),
      a.ground_contact_ms !== null &&
        h.p
          .class('note', 'muted')
          .children(
            'Contact au sol, oscillation, rapport vertical et longueur de pas : mesurés au poignet, ils suivent la vitesse. Compare deux sorties à la même allure.'
          ),
      About(h, a)
    )
}

const Splits = <M>(h: Html.H<M>, a: Activity) =>
  h.details.children(
    h.summary(h.h2('Kilomètre par kilomètre')),
    h.div
      .class('table-wrap')
      .children(
        h.table(
          h.thead(
            h.tr(
              h.th('km'),
              h.th.class('num').children('Temps'),
              h.th.class('num').children('Allure'),
              h.th.class('num').children('FC moy.'),
              h.th.class('num').children('FC max'),
              h.th.class('num').children('Cadence'),
              h.th.class('num').children('D+ / D−')
            )
          ),
          h.tbody(
            Arr.map(a.splits, (split) =>
              h.tr
                .key(String(split.km))
                .children(
                  h.td(
                    String(split.km),
                    split.distance_km < 0.99 &&
                      h.span.class('muted').children(` (${fmt(split.distance_km, 2)} km)`)
                  ),
                  h.td.class('num').children(split.time),
                  h.td.class('num').children(split.pace),
                  h.td.class('num').children(fmt(split.avg_hr)),
                  h.td.class('num').children(fmt(split.max_hr)),
                  h.td.class('num').children(fmt(split.cadence)),
                  h.td.class('num').children(`${fmt(split.ascent_m)} / ${fmt(split.descent_m)}`)
                )
            )
          )
        )
      )
  )

// A lap's type in French; one Garmin names otherwise, as Garmin names it
const intensityOf = (intensity: string | null) =>
  intensity === null || intensity === '' ? '' : (INTENSITY[intensity] ?? intensity)

// Pace on foot, speed for the rest
const lapSpeed = (onFoot: boolean, lap: Lap) => {
  if (onFoot) {
    return pace(lap.pace_s)
  }
  return lap.speed_kmh === null ? '–' : `${fmt(lap.speed_kmh, 1)} km/h`
}

const Laps = <M>(h: Html.H<M>, a: Activity) => {
  const efforts = effortsOf(a.laps)
  return h.details.children(
    h.summary(h.h2(`Les ${fmt(a.laps.length)} tours`)),
    h.div.class('table-wrap').children(
      h.table(
        h.thead(
          h.tr(
            h.th('Tour'),
            h.th('Type'),
            h.th.class('num').children('Distance'),
            h.th.class('num').children('Temps'),
            h.th.class('num').children(a.on_foot ? 'Allure' : 'Vitesse'),
            h.th.class('num').children('FC moy.'),
            h.th.class('num').children('FC max'),
            h.th.class('num').children('D+')
          )
        ),
        h.tbody(
          Arr.map(a.laps, (lap) =>
            h.tr
              .key(String(lap.lap))
              .class(Arr.contains(efforts, lap) && 'effort-lap')
              .children(
                h.td(String(lap.lap)),
                h.td(intensityOf(lap.intensity)),
                h.td
                  .class('num')
                  .children(lap.distance_m === null ? '–' : `${fmt(lap.distance_m / 1000, 2)} km`),
                h.td.class('num').children(duration(lap.moving_s)),
                h.td.class('num').children(lapSpeed(a.on_foot, lap)),
                h.td.class('num').children(fmt(lap.avg_hr)),
                h.td.class('num').children(fmt(lap.max_hr)),
                h.td.class('num').children(fmt(lap.ascent_m))
              )
          )
        )
      )
    )
  )
}

// The time in each zone: in words, then as one bar
const Intensity = <M>(h: Html.H<M>, zones: Zones | null) =>
  h.section.class('card', 'session-zones').children(
    h.h2('Intensité'),
    zones === null
      ? h.p
          .class('note', 'muted')
          .children('Pas de zones de fréquence cardiaque pour cette séance.')
      : [
          zonesSaid(zones) !== null && h.p.class('session-zones-said').children(zonesSaid(zones)),
          SegmentedBar(h, {
            key: 'zones',
            props: {
              parts: zoneParts(zones),
              format: { kind: 'hours' },
              title: 'Temps par zone de FC',
            },
          }),
        ]
  )

type StrengthHistory = StrengthView['history']
type WatchSet = NonNullable<StrengthHistory['last']>['exercises'][number]['sets'][number]
type ProgressPoint = StrengthHistory['progressions'][number]['points'][number]

// A set in words: « 10 × 22,5 kg », « 30 s », held together by no-break spaces
const setSaid = (set: WatchSet) => {
  const label = Arr.join(
    Arr.filter(
      [
        set.reps === null ? null : `${set.reps}`,
        set.weight_kg === null ? null : `${fmt(set.weight_kg, 1)}\u00A0kg`,
        set.reps === null && set.duration_s !== null ? `${fmt(set.duration_s)}\u00A0s` : null,
      ],
      (part) => part !== null
    ),
    '\u00A0×\u00A0'
  )
  return label === '' ? '–' : label
}

// An exercise's sets in a session, as its progression keeps them
const pointSaid = (point: ProgressPoint) =>
  Arr.join(
    Arr.filter(
      [
        plural(point.sets, 'série'),
        point.reps > 0 ? plural(point.reps, 'répétition') : null,
        point.reps === 0 && point.seconds > 0 ? `${fmt(point.seconds)} s` : null,
        point.top_kg === null ? null : `jusqu’à ${fmt(point.top_kg, 1)} kg`,
      ],
      (part) => part !== null
    ),
    ', '
  )

// The exercises of a strength session: the watch's sets when it is the last session, else what
// each exercise's progression keeps of it, else what the logbook holds for its day
export const exercisesOf = (
  strength: Pick<StrengthView, 'history' | 'logged'>,
  id: number,
  day: string
): {
  readonly from: 'watch' | 'log'
  readonly exercises: ReadonlyArray<{ readonly name: string; readonly summary: string }>
} => {
  const { last, progressions } = strength.history
  if (last?.activity.id === id) {
    return {
      from: 'watch',
      exercises: Arr.map(last.exercises, (exercise) => ({
        name: exercise.name,
        summary: Arr.join(Arr.map(exercise.sets, setSaid), ', '),
      })),
    }
  }
  const kept = Arr.flatMap(progressions, (progression) =>
    Arr.map(
      Arr.filter(progression.points, (point) => point.activity_id === id),
      (point) => ({ name: progression.name, summary: pointSaid(point) })
    )
  )
  if (kept.length > 0) {
    return { from: 'watch', exercises: kept }
  }
  return {
    from: 'log',
    exercises: Arr.flatMap(strength.logged, (logged) =>
      logged.day === day ? logged.exercises : []
    ),
  }
}

// The exercises of a strength session, from the Renfo part
const StrengthDone = Html.component({
  name: 'StrengthDone',
  props: Schema.Struct({ id: Schema.Finite, day: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { strength: { query: GetStrength, args: () => ({ variant: 'gym' as const }) } },
})
  .make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) =>
      h.section.class('card', 'session-exercises').children(
        h.h2('Exercices'),
        AsyncResult.match(h.queries.strength, {
          onInitial: () => h.p.class('muted').children('Chargement…'),
          onFailure: () => h.p.attr('role', 'alert').children('Les exercices ne se chargent pas.'),
          onSuccess: ({ value }) => {
            const { from, exercises } = exercisesOf(value, h.props.id, h.props.day)
            return exercises.length === 0
              ? h.p
                  .class('note')
                  .children(
                    'Aucun exercice noté pour cette séance. ',
                    h.a.attr('href', AppRoute.Strength.href()).children('Ouvrir Renfo')
                  )
              : [
                  h.ul
                    .class('lines')
                    .children(
                      Arr.map(exercises, (exercise, index) =>
                        h.li
                          .key(String(index))
                          .children(
                            h.span.class('line-main').children(exercise.name),
                            h.span.class('line-side').children(exercise.summary)
                          )
                      )
                    ),
                  h.p
                    .class('note', 'muted')
                    .children(from === 'watch' ? 'Notés par ta montre.' : 'Notés dans Renfo.'),
                ]
          },
        })
      ),
  })
  .pipe(Component.provide(GetStrength.layer))

// The lead of a strength session, its exercises named once the Renfo part has them (the same query
// as the exercises' card: one read for both)
const StrengthLead = Html.component({
  name: 'StrengthLead',
  props: Schema.Struct({
    id: Schema.Finite,
    day: Schema.String,
    sport: Schema.String,
    moving_s: Schema.NullOr(Schema.Finite),
    rpe: Schema.NullOr(Schema.Finite),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { strength: { query: GetStrength, args: () => ({ variant: 'gym' as const }) } },
})
  .make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) => {
      const { strength } = h.queries
      const exercises = AsyncResult.isSuccess(strength)
        ? exercisesOf(strength.value, h.props.id, h.props.day).exercises
        : []
      return h.p.class('lead').children(unbroken(strengthLead(h.props, exercises)))
    },
  })
  .pipe(Component.provide(GetStrength.layer))

const ActivityPageNoDeps = Html.component({
  name: 'ActivityPage',
  props: Schema.Struct({ route: AppRoute.subset(['Activity']) }),
  // The cursor: a minute of the charts, or a point of the map's track, whichever was hovered last
  model: Schema.Struct({
    chart: Schema.NullOr(Schema.Finite),
    map: Schema.NullOr(Schema.Finite),
  }),
  message: ActivityPageMessage,
  queries: {
    activity: {
      query: GetActivity,
      args: ({ props }) => {
        const id = idOf(props.route)
        return id === null ? undefined : { id }
      },
    },
    settings: { query: GetSettings, args: () => ({}) },
  },
}).make({
  init: () => ({ chart: null, map: null }),
  update: {
    HoveredChart: (_, { index }) => ({ chart: index, map: null }),
    HoveredMap: (_, { index }) => ({ chart: null, map: index }),
  },
  head: ({ queries }) => {
    const name = AsyncResult.isSuccess(queries.activity)
      ? (queries.activity.value?.name ?? null)
      : null
    return [Head.title(name === null ? 'Séance' : sessionName(name))]
  },
  view: (h, model) => {
    const features = AsyncResult.isSuccess(h.queries.settings)
      ? h.queries.settings.value.features
      : []
    // The 3D map belongs to the races: without them the page neither loads it nor asks for areas
    const races = features.includes('races')

    // The track point under the cursor, from the map or from a minute of the charts
    const cursorOf = (a: Activity) =>
      model.map ??
      (model.chart === null
        ? null
        : pointAtTime(a.track, ((a.minutes[0]?.minute ?? 0) + model.chart) * 60 + 30))

    const Flat = (a: Activity) => {
      const at = cursorOf(a)
      const point = at === null ? undefined : a.track[at]
      return RouteMap(h, {
        key: 'route',
        props: {
          points: a.route,
          title: `Tracé de ${a.name ?? 'l’activité'}`,
          cursor: point === undefined ? null : [point[1], point[0]],
        },
      })
    }

    // The route's card: flat without the races; with them in 3D where a local area holds it, else
    // flat with the offer to download its area
    const Route = (a: Activity, hasAlt: boolean) => {
      const mapCursor = cursorOf(a)
      const cursor = mapCursor === null ? undefined : a.track[mapCursor]
      if (!races || a.track.length < 2 || a.dem === null || a.bounds === null) {
        return h.section.class('card', 'session-route').children(h.h2('Tracé'), Flat(a))
      }
      if (a.dem.area === null) {
        return AreaDownload(h, {
          props: { target: { activity: a.id } },
          view: (areaDownload) =>
            h.section
              .class('card', 'session-route')
              .children(
                h.div
                  .class('heading')
                  .children(
                    h.h2('Tracé'),
                    areaDownload.start(h.button.class('secondary', 'small')).children('Voir en 3D')
                  ),
                Flat(a),
                h.div
                  .class('race-area')
                  .children(
                    AreaStatus(
                      h,
                      areaDownload.progress,
                      'La 3D télécharge une fois, depuis le serveur, le relief et les photos IGN de la zone : IGN (et AWS hors de France) reçoit un rectangle autour de la sortie.'
                    )
                  )
              ),
        })
      }
      return h.section.class('card', 'session-route').children(
        h.h2('Tracé en 3D'),
        h.div.class('hud-map').children(
          RaceMap(h, {
            props: {
              track: a.track,
              cuts: NONE,
              marks: NONE,
              dem: a.dem,
              ortho: a.ortho,
              bounds: a.bounds,
              hover: mapCursor,
            },
            onEmit: { Hovered: ({ index }) => ActivityPageMessage.HoveredMap({ index }) },
          }),
          RaceMapHint(h)
        ),
        h.p
          .class('hud-readout')
          .attr('aria-live', 'polite')
          .children(
            cursor === undefined
              ? PointHint(h, 'le tracé ou les courbes')
              : `km ${fmt(cursor[3] / 1000, 2)}${hasAlt ? ` · ${fmt(cursor[2])} m` : ''}${cursor[4] === null ? '' : ` · ${duration(cursor[4])}`}`
          )
      )
    }

    // Pace (or speed), heart and altitude minute by minute, one cursor for the three
    const Minutes = (a: Activity, hasAlt: boolean) => {
      const firstMinute = a.minutes[0]?.minute ?? 0
      const minuteHover =
        model.chart ??
        (model.map === null
          ? null
          : minuteIndexAt(a.track, model.map, firstMinute, a.minutes.length))
      const series = (value: (m: Activity['minutes'][number]) => number | null) =>
        Arr.map(a.minutes, (m) => ({
          key: String(m.minute),
          label: `${m.minute} min`,
          tick: minuteMark(m.minute),
          value: value(m),
        }))
      const marks = Arr.map(
        minuteMarks(firstMinute, firstMinute + a.minutes.length - 1),
        (minute) => minute - firstMinute
      )
      // Slower than this, a stop rather than a pace: 15 min/km running, 30 walking or hiking
      const slowest = Str.includes(a.sport, 'running') ? 900 : 1800
      const hasHr = Arr.some(a.minutes, (m) => m.hr !== null)
      const onEmit = {
        Hovered: ({ index }: { readonly index: number | null }) =>
          ActivityPageMessage.HoveredChart({ index }),
      }
      const Title = (name: string, unit: string) =>
        h.h3(name, h.span.class('muted').children(` ${unit}`))
      return h.section.class('card', 'session-minutes').children(
        h.h2(hasDistance(a) ? 'Au fil de la sortie' : 'Au fil de la séance'),
        h.p
          .class('sub')
          .children('Minute par minute, un seul curseur pour les courbes et le tracé.'),
        h.div.class('stack-charts').children(
          a.on_foot
            ? [
                Title('Allure', 'min/km, plus haut plus rapide'),
                LineChart(h, {
                  key: 'pace',
                  props: {
                    points: series((m) =>
                      m.pace_s !== null && m.pace_s < slowest ? m.pace_s : null
                    ),
                    color: 'var(--series-1)',
                    format: { kind: 'pace' },
                    title: 'Allure',
                    invert: true,
                    height: 130,
                    hover: minuteHover,
                    marks,
                  },
                  onEmit,
                }),
              ]
            : [
                Title('Vitesse', 'km/h'),
                LineChart(h, {
                  key: 'speed',
                  props: {
                    points: series((m) => m.speed_kmh),
                    color: 'var(--series-1)',
                    format: { kind: 'number', digits: 1 },
                    title: 'Vitesse',
                    height: 130,
                    hover: minuteHover,
                    marks,
                  },
                  onEmit,
                }),
              ],
          hasHr && [
            Title('Cœur', 'bpm'),
            LineChart(h, {
              key: 'hr',
              props: {
                points: series((m) => m.hr),
                color: 'var(--series-1)',
                format: { kind: 'number' },
                title: 'FC',
                height: 130,
                hover: minuteHover,
                marks,
              },
              onEmit,
            }),
          ],
          hasAlt && [
            Title('Altitude', 'm'),
            LineChart(h, {
              key: 'alt',
              props: {
                points: series((m) => m.alt),
                color: 'var(--series-1)',
                format: { kind: 'number' },
                title: 'Altitude',
                height: 110,
                hover: minuteHover,
                marks,
              },
              onEmit,
            }),
          ]
        )
      )
    }

    const Found = (a: Activity) => {
      const hasAlt = Arr.some(a.minutes, (m) => m.alt !== null)
      const lead = sessionLead(a)
      const strength = isStrength(a) && features.includes('strength')
      const tracked = a.route.length >= 2 || a.track.length >= 2
      return h.main(
        h.header.class('page-head').children(
          h.div(
            Back(h),
            h.p
              .class('kicker')
              .children(
                Icon(h, sportIcon(a.sport), 18),
                `${sport(a.sport)}, ${longDay(a.day)} ${Str.slice(a.day, 0, 4)} à ${localTime(a.start_local)}`
              ),
            h.h1.class('as-is').children(a.name === null ? sport(a.sport) : sessionName(a.name)),
            strength
              ? StrengthLead(h, {
                  props: {
                    id: a.id,
                    day: a.day,
                    sport: a.sport,
                    moving_s: a.moving_s,
                    rpe: a.rpe,
                  },
                })
              : lead !== '' && h.p.class('lead').children(unbroken(lead))
          )
        ),
        h.div
          .class('with-pane', 'session-page')
          .children(
            h.div
              .class('session-body')
              .children(
                Figure(h, a),
                tracked && Route(a, hasAlt),
                a.minutes.length > 1 && Minutes(a, hasAlt)
              ),
            h.div
              .class('pane')
              .children(
                Intensity(h, a.zones),
                strength && StrengthDone(h, { props: { id: a.id, day: a.day } }),
                h.div
                  .class('card folds')
                  .children(
                    AllFigures(h, a),
                    a.on_foot && a.splits.length > 0 && Splits(h, a),
                    a.laps.length > 1 && Laps(h, a)
                  )
              )
          )
      )
    }

    if (idOf(h.props.route) === null) {
      return NotFound(h)
    }
    return AsyncResult.match(h.queries.activity, {
      onInitial: () => h.main(h.p.class('muted').children('Chargement…')),
      onFailure: () => h.main(h.p.attr('role', 'alert').children('L’activité ne se charge pas.')),
      onSuccess: ({ value }) => (value === null ? NotFound(h) : Found(value)),
    })
  },
})

export const ActivityPage = ActivityPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetActivity.layer, GetSettings.layer, AreaDownloadLayer))
)
