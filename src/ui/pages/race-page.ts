import { Layer, Schema, pipe, Array as Arr, Option, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { RaceView } from '../../api/views.ts'
import { daysBetween } from '../../days.ts'
import { duration, fmt, hours, longDay, pace } from '../../format.ts'
import type { SegmentView } from '../../races/race.ts'
import { SlugSchema } from '../../races/slug.ts'
import { keptOnTouch } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import { AreaDownload, AreaDownloadLayer, AreaStatus } from '../map/area-download.ts'
import { RaceMap, RaceMapHint } from '../map/race-map.ts'
import { RaceProfile } from '../map/race-profile.ts'
import {
  climbsOf,
  clockAfter,
  countdownOf,
  dateSaid,
  finishClock,
  marginSaid,
  paceOf,
  raceLead,
} from '../map/race-words.ts'
import type { Climb } from '../map/race-words.ts'
import { GetToday } from '../map/today.ts'
import { marksOf, pointAt } from '../map/track.ts'
import { GetRace } from '../queries/get-race.ts'
import { AppRoute } from '../routes.ts'

// One race, read for months then in a hurry on its morning. Its countdown and how it would go; the
// course as one staged drawing (the map in 3D on its relief, the profile under it with its climbs
// named, one cursor for both); beside it from 1024px, the plan per segment, the aid stations and
// cutoffs, what to eat and drink. On the day and the day before, the start leads and the plan,
// whose first rows are the first kilometres, comes before the course. Until the server has the course's area of IGN relief and photos, the map
// stands on AWS's relief and offers the download, quietly, under it.

type Race = NonNullable<RaceView>
type View = Race['view']
type Prediction = NonNullable<View['prediction']>
type Timed = Prediction['segments'][number]

const KINDS: Record<SegmentView['kind'], string> = {
  climb: 'Montée',
  descent: 'Descente',
  flat: 'Plat',
}

const isSlug = Schema.is(SlugSchema)

const RacePageMessage = UiSchema.TaggedEnum({
  // The course point under the map's pointer or the profile's crosshair, none once it leaves
  HoveredTrack: { index: Schema.NullOr(Schema.Finite) },
})

const Back = <M>(h: Html.H<M>) =>
  h.a
    .class('back')
    .attr('href', AppRoute.Races.href())
    .children(Icon(h, 'chevron-left', 20), 'Courses')

const NotFound = <M>(h: Html.H<M>) =>
  h.main
    .class('race-page')
    .children(
      Back(h),
      h.header
        .class('page-head')
        .children(
          h.div.children(
            h.h1('Course introuvable'),
            h.p
              .class('lead')
              .children('Pas de course à cette adresse. Elle a peut-être changé de nom ou d’année.')
          )
        )
    )

const Fact = <M>(h: Html.H<M>, label: string, value: string, more: string | null = null) =>
  h.div.children(
    h.dt.class('label').children(label),
    h.dd.class('value').children(value, more !== null && h.small(more))
  )

const kmSaid = (from: number, to: number) => `km ${fmt(from, 1)} → ${fmt(to, 1)}`

// A segment's climbing and descent, then its grade unless it is flat
const reliefOf = (segment: SegmentView) =>
  pipe(
    [
      segment.d_plus > 0 ? `+${fmt(segment.d_plus)} m` : null,
      segment.d_minus > 0 ? `−${fmt(segment.d_minus)} m` : null,
      Math.abs(segment.grade_pct) >= 1 ? `${fmt(segment.grade_pct, 1)} %` : null,
    ],
    Arr.filter((part) => part !== null),
    Arr.join(' ')
  )

const passageOf = (timed: Timed | undefined) =>
  timed === undefined ? '–' : (timed.clock?.end ?? duration(timed.end_s))

const fuelOf = (timed: Timed | undefined) => {
  if (timed === undefined) {
    return '–'
  }
  const gels = timed.gels > 0 ? `${fmt(timed.gels)} gel${timed.gels > 1 ? 's' : ''}, ` : ''
  return `${gels}${fmt(timed.water_ml)} ml`
}

// The plan, a row a segment: a table from 600px, rows on a phone and in the pane (race.css). Its
// roles are said, so that a row laid out as a grid stays a row for a screen reader. A row under
// the pointer (or tapped) puts the course's cursor at its segment's start.
const Plan = <M>(h: Html.H<M>, view: View, cursorAt: (km: number | null) => M) =>
  h.table
    .class('race-plan')
    .attr('role', 'table')
    .on('pointerleave', keptOnTouch(cursorAt(null)))
    .children(
      h.thead(
        h.tr
          .attr('role', 'row')
          .children(
            Arr.map(
              ['Segment', 'Relief', 'Allure', 'Temps', 'Passage', 'Ravito', 'Notes'],
              (title) =>
                h.th.key(title).attrs({ role: 'columnheader', scope: 'col' }).children(title)
            )
          )
      ),
      h.tbody(
        Arr.map(view.segments, (segment, i) => {
          const timed = view.prediction?.segments[i]
          const plan = segment.plan
          const segmentPace = paceOf(segment, timed)
          const notes = pipe(
            [plan?.fuel, plan?.notes],
            Arr.filter((text) => text !== undefined),
            Arr.join(', ')
          )
          const cell = (name: string) => h.td.class(name).attr('role', 'cell')
          return h.tr
            .key(String(segment.index))
            .class(`seg-${segment.kind}`)
            .attr('role', 'row')
            .on('pointerenter', cursorAt(segment.from_km))
            .children(
              cell('p-seg').children(
                h.span.class('seg-n').children(String(segment.index)),
                h.span.class('hud-kind', segment.kind).children(KINDS[segment.kind]),
                h.span.class('seg-km').children(kmSaid(segment.from_km, segment.to_km))
              ),
              cell('p-relief').children(
                reliefOf(segment),
                h.span.class('seg-effort').children(`${fmt(segment.km_effort, 1)} km-effort`)
              ),
              cell('p-pace').children(
                segmentPace === null ? '–' : `${pace(segmentPace)}/km`,
                segmentPace !== null && h.small(plan?.pace_s === undefined ? ' prévue' : ' cible'),
                plan?.hr !== undefined && h.small(` FC ${plan.hr.low}–${plan.hr.high}`)
              ),
              cell('p-time').children(duration(timed?.time_s)),
              cell('p-pass').children(passageOf(timed)),
              cell('p-fuel').children(fuelOf(timed)),
              cell('p-notes').children(notes)
            )
        })
      )
    )

// The aid stations and the cutoffs, in their order on the course
const Passings = <M>(h: Html.H<M>, prediction: Prediction) =>
  h.section.class('race-passings').children(
    h.h2('Ravitos et barrières'),
    prediction.passings.length === 0
      ? h.p.class('note').children('Aucun pour l’instant. Demande à Claude de les ajouter.')
      : h.ul.class('lines').children(
          Arr.map(prediction.passings, (passing) => {
            const at = passing.kind === 'aid' ? passing.clock : (passing.timing?.clock ?? null)
            const margin =
              passing.kind === 'cutoff' && passing.timing !== null
                ? marginSaid(passing.timing.margin_s)
                : null
            return h.li
              .key(`${passing.kind}-${passing.km}`)
              .class(passing.kind)
              .children(
                h.span
                  .class('line-main')
                  .children(
                    h.strong(
                      passing.kind === 'aid'
                        ? passing.name
                        : `Barrière${passing.name === null ? '' : `, ${passing.name}`}`
                    ),
                    h.small(
                      passing.kind === 'aid'
                        ? `km ${fmt(passing.km, 1)}${passing.offers === null ? '' : `, ${passing.offers}`}`
                        : `km ${fmt(passing.km, 1)}, fermée à ${passing.cutoff}`
                    )
                  ),
                h.span
                  .class('line-side')
                  .children(
                    h.span.class('race-clock').children(at ?? duration(passing.at_s)),
                    margin !== null &&
                      h.span.class('status', margin.tight ? 'bad' : 'good').children(margin.text)
                  )
              )
          })
        )
  )

// What to eat and drink on the way: the rule, then each gel
const Fuelling = <M>(h: Html.H<M>, view: View, prediction: Prediction) =>
  h.section.class('race-fuel').children(
    h.h2('Manger et boire'),
    h.p.children(
      `${fmt(view.fuel.carbs_g_per_h)} g de glucides par heure, ${
        view.gel_every_s === null
          ? 'sans gel'
          : `soit un gel de ${fmt(view.fuel.gel_carbs_g)} g toutes les ${fmt(view.gel_every_s / 60)} min`
      }. Bois ${fmt(view.fuel.water_ml_per_h)} ml d’eau par heure.`
    ),
    !view.planned &&
      h.p.class('note').children('Les valeurs par défaut, tant que le plan ne dit rien.'),
    prediction.gels.length > 0 &&
      h.ol
        .class('race-gels')
        .attr('aria-label', 'Les gels')
        .children(
          Arr.map(prediction.gels, (gel) =>
            h.li
              .key(String(gel.at_s))
              .children(
                h.b(clockAfter(view.facts.start_time, gel.at_s) ?? duration(gel.at_s)),
                h.small(`km ${fmt(gel.km, 1)}`)
              )
          )
        )
  )

// The countdown, what it counts to, and the figures beside it: the prediction, the course
const Hero = <M>(h: Html.H<M>, view: View, today: string) => {
  const days = daysBetween(today, view.date)
  const start = view.facts.start_time
  const countdown = countdownOf(days, start)
  const finish = finishClock(view)
  const caption =
    days === 0 || days === 1
      ? `${days === 0 ? 'Aujourd’hui' : 'Demain'}, ${longDay(view.date)}`
      : `${days < 0 ? 'Courue ' : ''}${dateSaid(view.date, today)}${start === undefined ? '' : `, départ ${start}`}`
  return h.div
    .class('race-hero')
    .children(
      h.div
        .class('race-count')
        .children(
          h.p
            .class('hero')
            .children(countdown.figure, countdown.unit !== '' && h.small(countdown.unit)),
          h.p.class('sub').children(caption)
        ),
      h.dl
        .class('facts')
        .children(
          Fact(
            h,
            'Prévision',
            view.prediction === null ? '–' : hours(view.prediction.total_s),
            finish === null ? null : `arrivée ${finish}`
          ),
          Fact(h, 'Distance', `${fmt(view.km, 1)} km`),
          Fact(h, 'Montée', `${fmt(view.d_plus)} m`, `−${fmt(view.d_minus)} m`)
        )
    )
}

// What the course point under the cursor is: where, how high, which segment, when one passes it
const readoutOf = (view: View, point: Race['track'][number] | undefined) => {
  if (point === undefined) {
    return null
  }
  const km = point[3] / 1000
  const segment = Option.getOrUndefined(Arr.findFirst(view.segments, (s) => km <= s.to_km))
  const passage =
    point[4] === null
      ? ''
      : ` · passage ${clockAfter(view.facts.start_time, point[4]) ?? duration(point[4])}`
  return `km ${fmt(km, 2)} · ${fmt(point[2])} m${
    segment === undefined
      ? ''
      : ` · segment ${segment.index} (${Str.toLowerCase(KINDS[segment.kind])})`
  }${passage}`
}

// The climbs the profile numbers, named
const Climbs = <M>(h: Html.H<M>, climbs: ReadonlyArray<Climb>) =>
  climbs.length > 0 &&
  h.ol
    .class('race-climbs')
    .attr('aria-label', 'Les montées')
    .children(
      Arr.map(climbs, (climb, i) =>
        h.li.key(String(climb.from_km)).children(
          h.span
            .class('race-pin')
            .attr('aria-hidden', 'true')
            .children(String(i + 1)),
          h.span
            .class('line-main')
            .children(
              h.strong.class('as-is').children(climb.name),
              h.small(
                `${kmSaid(climb.from_km, climb.to_km)}, +${fmt(climb.d_plus)} m à ${fmt(climb.grade_pct, 0)} %`
              )
            )
        )
      )
    )

// How the prediction is made, at the end
const Method = <M>(h: Html.H<M>, view: View) => {
  const reference = view.prediction?.reference
  return h.details
    .class('race-method')
    .children(
      h.summary('Comment c’est calculé'),
      h.p(
        reference === undefined
          ? 'Pas de sortie de 3 km ou plus sur l’année, donc pas de prévision. Le plan reste lisible.'
          : `Prévision d’après « ${reference.name ?? 'ta sortie'} » du ${longDay(reference.day)}, ${fmt(reference.distance_m / 1000, 1)} km en ${duration(reference.moving_s)} (${fmt(reference.equivalent_m / 1000, 1)} km à plat équivalents). Elle est étendue à la distance de la course (Riegel 1,06), puis répartie selon la pente avec la courbe de Strava, pas la tienne. Tes sorties sont plates, rien ne la vérifie dans les pentes raides.`
      ),
      h.p(
        `Le parcours fait ${fmt(view.km_effort, 1)} km-effort, ses kilomètres plus un par 100 m de montée. Il est coupé en segments de montée, de descente et de plat, chacun avec son allure.`
      ),
      h.p(
        view.facts.elevation.source === 'gpx'
          ? 'Les altitudes sont celles du GPX.'
          : `Les altitudes viennent du relief (${view.facts.elevation.attribution}), le GPX n’en avait pas.`
      )
    )
}

const RacePageNoDeps = Html.component({
  name: 'RacePage',
  props: Schema.Struct({ route: AppRoute.subset(['Race']) }),
  // The cursor: a point of the course, shared by the map and the profile
  model: Schema.Struct({ hover: Schema.NullOr(Schema.Finite) }),
  message: RacePageMessage,
  queries: {
    race: {
      query: GetRace,
      // An address that cannot be a race asks nothing (the server would refuse the slug)
      args: ({ props }) => {
        const { slug } = props.route.params
        return isSlug(slug) ? { slug } : undefined
      },
    },
    today: { query: GetToday, args: () => ({}) },
  },
}).make({
  init: () => ({ hover: null }),
  update: { HoveredTrack: (_, { index }) => ({ hover: index }) },
  head: ({ queries }) => [
    Head.title(
      (AsyncResult.isSuccess(queries.race) ? queries.race.value?.view.name : null) ?? 'Course'
    ),
  ],
  view: (h, { hover }) => {
    const Found = ({ view, track, dem, ortho, bounds }: Race, today: string) => {
      const { prediction } = view
      const days = daysBetween(today, view.date)
      const raceDay = days === 0 || days === 1
      const climbs = climbsOf(view)
      const marks = marksOf(view.facts.aid_stations ?? [], view.facts.cutoffs ?? [])
      const readout = readoutOf(view, hover === null ? undefined : track[hover])
      return h.main.class('race-page').children(
        Back(h),
        h.header
          .class('page-head')
          .children(
            h.div.children(
              h.h1.class('as-is').children(view.name),
              h.p.class('lead').children(raceLead(today, view))
            )
          ),
        Hero(h, view, today),
        h.div.class('with-pane', ...(raceDay ? ['race-day'] : [])).children(
          h.div.children(
            h.section
              .class('race-stage', 'hud-panel', 'hud-map')
              .attr('aria-label', 'Le parcours')
              .children(
                RaceMap(h, {
                  props: {
                    track,
                    cuts: Arr.map(view.segments.slice(1), (s) => pointAt(track, s.from_km)),
                    marks,
                    dem,
                    ortho,
                    bounds,
                    hover,
                  },
                  onEmit: { Hovered: ({ index }) => RacePageMessage.HoveredTrack({ index }) },
                }),
                h.p
                  .class('hud-readout')
                  .attr('aria-live', 'polite')
                  .children(
                    readout ?? h.span.class('muted').children('Survole le profil ou le tracé')
                  ),
                RaceProfile(h, {
                  key: 'profile',
                  props: {
                    track,
                    climbs,
                    marks,
                    hover,
                    numbered: true,
                    height: 172,
                    label: 'Profil du parcours',
                    interactive: true,
                  },
                  onEmit: { Hovered: ({ index }) => RacePageMessage.HoveredTrack({ index }) },
                }),
                Climbs(h, climbs),
                // The download of the course's area, while the relief is still AWS's
                dem.area === null &&
                  AreaDownload(h, {
                    props: { target: { race: view.slug } },
                    view: (areaDownload) =>
                      h.div
                        .class('race-area')
                        .children(
                          AreaStatus(
                            h,
                            areaDownload.progress,
                            'Le relief vient des tuiles d’AWS, à 30 m. IGN donne le relief au mètre et les photos aériennes, téléchargés une fois sur ce serveur.'
                          ),
                          areaDownload
                            .start(h.button.class('secondary', 'small'))
                            .children(
                              Icon(h, 'download', 18),
                              'Télécharger le relief et les photos IGN'
                            )
                        ),
                  }),
                RaceMapHint(h)
              )
          ),
          h.div.class('pane').children(
            h.section.class('race-plan-part').children(
              h.h2('Le plan'),
              prediction === null
                ? h.p
                    .class('sub')
                    .children('Pas de prévision sans sortie récente. Le plan reste lisible.')
                : h.p
                    .class('sub')
                    .children(
                      `D’après « ${prediction.reference.name ?? 'ta sortie'} » du ${longDay(prediction.reference.day)}.`
                    ),
              view.notes !== null &&
                h.p.class('tip').children(Icon(h, 'lightbulb', 20), h.span(view.notes)),
              view.warnings.length > 0 &&
                h.ul
                  .class('race-warnings')
                  .children(
                    Arr.map(view.warnings, (warning) =>
                      h.li.key(warning).children(Icon(h, 'triangle-alert', 16), warning)
                    )
                  ),
              Plan(h, view, (km) =>
                RacePageMessage.HoveredTrack({ index: km === null ? null : pointAt(track, km) })
              )
            ),
            prediction !== null && Passings(h, prediction),
            prediction !== null && Fuelling(h, view, prediction)
          )
        ),
        Method(h, view)
      )
    }

    if (!isSlug(h.props.route.params.slug)) {
      return NotFound(h)
    }
    return AsyncResult.match(AsyncResult.all({ race: h.queries.race, today: h.queries.today }), {
      onInitial: () =>
        h.main
          .class('race-page')
          .children(
            h.div
              .class('skeleton')
              .attr('aria-busy', 'true')
              .children(h.span.class('sr-only').children('Chargement…'))
          ),
      onFailure: () =>
        h.main
          .class('race-page')
          .children(h.p.attr('role', 'alert').children('La course ne se charge pas.')),
      onSuccess: ({ value }) =>
        value.race === null ? NotFound(h) : Found(value.race, value.today),
    })
  },
})

export const RacePage = RacePageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetRace.layer, GetToday.layer, AreaDownloadLayer))
)
