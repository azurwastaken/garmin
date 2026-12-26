import { Array as Arr, Layer, Number as Num, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component } from 'effect/ui'
import type { View } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { DashboardView } from '../../api/views.ts'
import type { DayGoal, DayView, Energy } from '../../day/day.ts'
import { FEATURES } from '../../features.ts'
import type { Feature } from '../../features.ts'
import { fmt, hours, plural } from '../../format.ts'
import type { NutritionView } from '../../nutrition/nutrition.ts'
import { shortDay } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import type { PlaceKey } from '../nav.ts'
import { GetDashboard } from '../queries/get-dashboard.ts'
import { GetNutrition } from '../queries/get-nutrition.ts'
import { AppRoute } from '../routes.ts'

import { Columns, Spark } from './board-marks.ts'
import {
  bandAgainst,
  debtSaid,
  loadAgainst,
  nightAgainst,
  restingAgainst,
  tickable,
  usualBand,
  weightAgainst,
} from './board-words.ts'
import { momentWhen } from './moment-look.ts'
import { MomentTick } from './tick.ts'

// The board's tiles: each figure that matters with what it is held against and its small drawing,
// a link to its page. Their size says their weight; a part that is off, or has no data yet, leaves
// its tile out and the grid closes the gap. The figures of the day come with it; the 28 nights,
// the 12 weeks and the weight come with their own reads.

// Wide: two columns everywhere; broad: two from a desktop; tall: two rows from a tablet
type Size = 'wide' | 'broad' | 'tall' | null

const Tile = <M, Children extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly key: string
    readonly place: PlaceKey
    readonly icon: IconName
    readonly title: string
    readonly href: string
    readonly size?: Size
  },
  children: Children
) =>
  h.article
    .key(options.key)
    .class('card board-tile', options.size ?? undefined)
    .attr('data-place', options.place)
    .children(
      h.h2(h.a.attr('href', options.href).children(Icon(h, options.icon, 16), options.title)),
      children
    )

const Figure = <M>(h: Html.H<M>, value: string, unit: string | null = null) =>
  h.p.class('board-figure').children(value, unit !== null && h.small(unit))

const Against = <M>(h: Html.H<M>, text: string | null) =>
  text !== null && h.p.class('board-against').children(text)

const share = (value: number, whole: number) =>
  whole <= 0 ? 0 : Num.clamp(Math.round((value / whole) * 100), { minimum: 0, maximum: 100 })

const Bar = <M>(h: Html.H<M>, percent: number) =>
  h.div
    .class('bar')
    .attr('aria-hidden', 'true')
    .children(h.i.style({ width: `${percent}%` }))

type Nights = DashboardView['dashboard']['nights']

const NightTile = <M>(h: Html.H<M>, night: NonNullable<DayView['night']>, nights: Nights) =>
  Tile(
    h,
    {
      key: 'night',
      place: 'health',
      icon: 'moon',
      title: 'Ta nuit',
      href: AppRoute.Sleep.href(),
      size: 'wide',
    },
    [
      h.div
        .class('board-pair')
        .children(
          Figure(
            h,
            hours(night.sleep_s),
            night.sleep_score === null ? null : `score ${fmt(night.sleep_score)}`
          ),
          night.from !== null &&
            night.to !== null &&
            h.p.class('board-side').children(`${night.from} à ${night.to}`)
        ),
      Against(h, nightAgainst(night.sleep_s, nights)),
      nights.length > 1 &&
        Columns(
          h,
          Arr.map(nights, (one) => (one.sleep_s ?? 0) / 3600)
        ),
    ]
  )

const HrvTile = <M>(h: Html.H<M>, night: NonNullable<DayView['night']>, nights: Nights) => {
  const values = Arr.map(nights, (one) => one.hrv)
  const band = usualBand(values)
  return (
    night.hrv !== null &&
    Tile(
      h,
      {
        key: 'hrv',
        place: 'health',
        icon: 'heart-pulse',
        title: 'Variabilité du cœur',
        href: AppRoute.Sleep.href(),
      },
      [
        Figure(h, fmt(night.hrv), 'ms'),
        Against(h, bandAgainst(night.hrv, band) ?? restingAgainst(night.hrv, night.hrv_normal)),
        Spark(h, values, band),
      ]
    )
  )
}

const RestingTile = <M>(h: Html.H<M>, night: NonNullable<DayView['night']>, nights: Nights) =>
  night.resting_hr !== null &&
  Tile(
    h,
    {
      key: 'resting',
      place: 'health',
      icon: 'heart',
      title: 'Cœur au repos',
      href: AppRoute.Sleep.href(),
    },
    [
      Figure(h, fmt(night.resting_hr), 'bpm'),
      Against(h, restingAgainst(night.resting_hr, night.resting_hr_normal)),
      Spark(
        h,
        Arr.map(nights, (one) => one.resting_hr)
      ),
    ]
  )

// Garmin's readiness when the watch gives it, the sleep debt beside it; the debt alone otherwise
const ReadyTile = <M>(h: Html.H<M>, readiness: number | null, debt_h: number | null) => {
  if (readiness === null && debt_h === null) {
    return false
  }
  return Tile(
    h,
    {
      key: 'ready',
      place: 'health',
      icon: 'gauge',
      title: readiness === null ? 'Dette de sommeil' : 'Prêt à t’entraîner',
      href: AppRoute.Sleep.href(),
    },
    readiness === null
      ? [Figure(h, hours((debt_h ?? 0) * 3600)), Against(h, 'Sur les 7 dernières nuits')]
      : [
          h.div.class('board-pair').children(
            Figure(h, fmt(readiness), 'sur 100'),
            h.div
              .class('ring small')
              .attr('aria-hidden', 'true')
              .style({ '--share': `${share(readiness, 100)}%` })
          ),
          Against(h, debtSaid(debt_h)),
        ]
  )
}

type Weeks = DashboardView['dashboard']['weeks']

// No load in 12 weeks: no tile
const LoadTile = <M>(h: Html.H<M>, load: DayView['week']['load'], weeks: Weeks) =>
  (load.last7 > 0 || load.before7 > 0 || Arr.some(weeks, (week) => week.training_load > 0)) &&
  Tile(
    h,
    {
      key: 'load',
      place: 'sport',
      icon: 'activity',
      title: 'Charge d’entraînement',
      href: AppRoute.Week.href(),
      size: 'wide',
    },
    [
      h.div
        .class('board-pair')
        .children(
          Figure(h, fmt(load.last7), 'sur 7 jours'),
          weeks.length > 0 && h.p.class('board-side').children('12 semaines')
        ),
      Against(h, loadAgainst(load.last7, load.before7)),
      weeks.length > 0 &&
        Columns(
          h,
          Arr.map(weeks, (week) => week.training_load)
        ),
    ]
  )

// What is left to eat, the proteins under it
const EnergyTile = <M>(h: Html.H<M>, energy: Energy) => {
  const { eaten_kcal: eaten, target_kcal: target, protein_g, protein_target_g } = energy
  const left = eaten === null || target === null ? null : target - eaten
  const word = () => {
    if (left === null) {
      return eaten === null ? 'kcal à viser' : 'kcal mangées'
    }
    return left >= 0 ? 'kcal à manger' : `kcal de plus${energy.at_least ? ', c’est bien' : ''}`
  }
  return Tile(
    h,
    {
      key: 'energy',
      place: 'meals',
      icon: 'utensils',
      title: 'Énergie',
      href: AppRoute.Food.href(),
      size: 'broad',
    },
    [
      Figure(h, fmt(left === null ? (eaten ?? target) : Math.abs(left)), word()),
      eaten !== null && target !== null && Bar(h, share(eaten, target)),
      protein_target_g !== null &&
        h.div
          .class('board-protein')
          .children(
            h.p
              .class('board-against')
              .children(
                protein_g === null
                  ? `${fmt(protein_target_g)} g de protéines à viser`
                  : `Protéines ${fmt(protein_g)} g sur ${fmt(protein_target_g)}`
              ),
            protein_g !== null && Bar(h, share(protein_g, protein_target_g))
          ),
    ]
  )
}

const WeightTile = <M>(h: Html.H<M>, nutrition: NutritionView) => {
  const { latest, trend } = nutrition
  return (
    latest !== null &&
    Tile(
      h,
      {
        key: 'weight',
        place: 'meals',
        icon: 'scale',
        title: 'Poids',
        href: AppRoute.Nutrition.href(),
      },
      [
        Figure(h, fmt(latest.weight_kg, 1), 'kg'),
        Against(
          h,
          weightAgainst(trend.kind === 'measured' ? trend.kg_per_week : null) ??
            `Pesée du ${shortDay(latest.day)}`
        ),
        Spark(
          h,
          Arr.map(Arr.takeRight(nutrition.days, 56), (day) => day.mean)
        ),
      ]
    )
  )
}

// The weeks to go, a dot each, up to four months
const WEEK_DOTS = 16

const RaceTile = <M>(h: Html.H<M>, race: NonNullable<DayView['race']>) => {
  const weeks = Math.ceil(race.days / 7)
  return Tile(
    h,
    {
      key: 'race',
      place: 'ahead',
      icon: 'flag',
      title: race.name,
      href: AppRoute.Race.href({ params: { slug: race.slug } }),
    },
    [
      Figure(h, fmt(race.days), race.days === 1 ? 'jour' : 'jours'),
      Against(
        h,
        `${fmt(race.km, 1)} km le ${shortDay(race.date)}${race.predicted_s === null ? '' : `, prédit en ${hours(race.predicted_s)}`}`
      ),
      weeks <= WEEK_DOTS &&
        weeks > 0 &&
        h.ol
          .class('board-weeks')
          .attr('aria-hidden', 'true')
          .children(Arr.makeBy(weeks, (index) => h.li.key(String(index)))),
    ]
  )
}

const VERDICT: Record<NonNullable<DayGoal['verdict']>, string> = {
  keep: 'tient',
  adapt: 'à adapter',
  change: 'à changer',
}

// Too early for a verdict: what was done of what was due
const sofarOf = (goal: DayGoal) => (goal.due === 0 ? 'nouveau' : `${goal.done} sur ${goal.due}`)

const GoalsTile = <M>(h: Html.H<M>, goals: ReadonlyArray<DayGoal>) =>
  Tile(
    h,
    {
      key: 'goals',
      place: 'ahead',
      icon: 'target',
      title: goals.length === 1 ? 'Ton objectif' : `Tes ${plural(goals.length, 'objectif')}`,
      href: AppRoute.Goals.href(),
      size: 'wide',
    },
    [
      h.ul
        .class('board-goals')
        .children(
          Arr.map(Arr.take(goals, 3), (goal) =>
            h.li
              .key(goal.id)
              .children(
                h.span.class('board-goal').children(goal.title),
                h.span
                  .class('tag', goal.verdict !== null && goal.verdict !== 'keep' && 'wait')
                  .children(goal.verdict === null ? sofarOf(goal) : VERDICT[goal.verdict]),
                goal.due > 0 && Bar(h, share(goal.done, goal.due))
              )
          )
        ),
    ]
  )

// What has a box today, still to do first; the rest is in the memory
const SHOWN_TICKS = 5

const TicksTile = <M>(h: Html.H<M>, view: DayView, features: ReadonlyArray<Feature>) => {
  const all = tickable([...view.moments, ...view.anytime])
  const left = Arr.filter(all, (moment) => moment.state !== 'done').length
  return (
    all.length > 0 &&
    Tile(
      h,
      {
        key: 'ticks',
        place: 'day',
        icon: 'check',
        title: 'À cocher',
        href: features.includes('memory') ? AppRoute.Memory.href() : AppRoute.Goals.href(),
        size: 'tall',
      },
      [
        Figure(h, fmt(left), left > 1 ? 'restent' : 'reste'),
        h.ul.class('board-ticks').children(
          Arr.map(Arr.take(all, SHOWN_TICKS), (moment) =>
            h.li
              .key(moment.id)
              .attr('data-state', moment.state)
              .children(
                h.span
                  .class('board-tick-main')
                  .children(
                    h.span.class('board-tick-title').children(moment.title),
                    (moment.clock !== null || moment.state === 'late') &&
                      h.small(momentWhen(moment))
                  ),
                MomentTick(h, moment, { today: view.today, look: 'box' })
              )
          )
        ),
        all.length > SHOWN_TICKS &&
          h.p.class('board-against').children(`et ${plural(all.length - SHOWN_TICKS, 'autre')}`),
      ]
    )
  )
}

// No night yet: what will come, and the way to it while the watch is not connected
const Waiting = <M>(h: Html.H<M>, connected: boolean) =>
  h.div
    .key('waiting')
    .class('empty board-waiting')
    .children(
      h.p(
        connected
          ? 'Ta nuit, ton cœur et ta charge viendront ici dès la prochaine synchro de ta montre.'
          : 'Ta nuit, ton cœur et ta charge viendront ici dès que ta montre sera connectée.'
      ),
      !connected &&
        h.a.class('cta quiet').attr('href', AppRoute.Garmin.href()).children('Connecter Garmin')
    )

const BoardTilesNoDeps = Html.component({
  name: 'BoardTiles',
  props: Schema.Struct({
    view: Json<DayView>(),
    features: Schema.Array(Schema.Literals(FEATURES)),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    dashboard: { query: GetDashboard, args: () => ({}) },
    nutrition: {
      query: GetNutrition,
      args: ({ props }) =>
        props.features.includes('nutrition') ? { span: 90 as const } : undefined,
    },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { view, features } = h.props
    const read = Option.getOrUndefined(AsyncResult.value(h.queries.dashboard))
    const nutrition = Option.getOrUndefined(AsyncResult.value(h.queries.nutrition))
    const nights = read?.dashboard.nights ?? []
    const { night } = view
    return h.section
      .class('board-tiles')
      .attr('aria-label', 'Tes chiffres')
      .children(
        night === null && Waiting(h, view.garmin.connected),
        night !== null && NightTile(h, night, nights),
        ReadyTile(h, night?.readiness ?? null, read?.dashboard.morning.sleep.debt_h ?? null),
        night !== null && HrvTile(h, night, nights),
        TicksTile(h, view, features),
        LoadTile(h, view.week.load, read?.dashboard.weeks ?? []),
        night !== null && RestingTile(h, night, nights),
        nutrition !== undefined && WeightTile(h, nutrition),
        view.energy !== null && EnergyTile(h, view.energy),
        view.race !== null && RaceTile(h, view.race),
        view.goals.length > 0 && GoalsTile(h, view.goals),
        AsyncResult.isFailure(h.queries.dashboard) &&
          h.p.class('note').attr('role', 'alert').children('Tes courbes ne se chargent pas.')
      )
  },
})

export const BoardTiles = BoardTilesNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetDashboard.layer, GetNutrition.layer))
)
