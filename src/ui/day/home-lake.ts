import { Array as Arr, Option, Schema, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import type { View } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { DashboardView } from '../../api/views.ts'
import type { DayView, Moment } from '../../day/day.ts'
import { FEATURES } from '../../features.ts'
import { dayLabel, fmt, hours, unbroken } from '../../format.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { GetDashboard } from '../queries/get-dashboard.ts'
import { GetDay } from '../queries/get-day.ts'
import { GetNutrition } from '../queries/get-nutrition.ts'
import { AppRoute } from '../routes.ts'
import { OutingWeather } from '../weather/outing-weather.ts'

import { Spark } from './board-marks.ts'
import { LoadTile, Waiting, WeightTile } from './board-tiles.ts'
import { debtSaid, toTick } from './board-words.ts'
import { besideCheckIn } from './check-in.ts'
import { AheadCard, EnergyCard, WeekCard } from './day-cards.ts'
import { DoseRow } from './dose-row.ts'
import { Bar, share } from './figures.ts'
import { UnwellButton } from './hello.ts'
import { momentWhen } from './moment-look.ts'
import { dayOf, DoneFold, MomentRows } from './moments-list.ts'
import { MomentTick } from './tick.ts'

// The board as Refuge composes it (public/themes/refuge.css): under the lake, the night in four
// figures, then two columns. What is planned and what is to remember are its sheets of paper, the
// goals' actions, the week and the figures its dark cards; a part that is off, or has nothing
// today, leaves its card out. A phone reads them in the order they are written here.

type Night = NonNullable<DayView['night']>
type Nights = DashboardView['dashboard']['nights']

// The nights a small line tells
const SPARKED = 14

interface Metric {
  // Each its own colour, the same every day (styles/home-lake.css)
  readonly key: 'night' | 'hrv' | 'resting' | 'ready'
  readonly icon: IconName
  readonly name: string
  readonly value: string
  readonly unit: string | null
  readonly against: string | null
  readonly values: ReadonlyArray<number | null>
}

const usually = (value: string | null) => (value === null ? null : `D’habitude ${value}`)

// « Score 86, d’habitude 7 h 26 »
const nightSaid = ({ sleep_score: score, sleep_usual_s: usual }: Night) => {
  const said = Arr.filter(
    [
      score === null ? null : `score ${fmt(score)}`,
      usual === null ? null : `d’habitude ${hours(usual)}`,
    ],
    (words) => words !== null
  )
  return said.length === 0 ? null : Str.capitalize(Arr.join(said, ', '))
}

// « D’habitude 40 », and first when it is off
const hrvSaid = ({ hrv, hrv_normal: normal, hrv_limit: limit }: Night) => {
  const said = usually(normal === null ? null : fmt(normal))
  return said !== null && hrv !== null && limit !== null && hrv <= limit
    ? `Sous ta normale, ${Str.uncapitalize(said)}`
    : said
}

const metricsOf = (night: Night, nights: Nights, debt_h: number | null): ReadonlyArray<Metric> => [
  {
    key: 'night',
    icon: 'moon',
    name: 'Sommeil',
    value: hours(night.sleep_s),
    unit: null,
    against: nightSaid(night),
    values: Arr.map(nights, (one) => one.sleep_s),
  },
  ...(night.hrv === null
    ? []
    : [
        {
          key: 'hrv',
          icon: 'activity',
          name: 'Variabilité du cœur',
          value: fmt(night.hrv),
          unit: 'ms',
          against: hrvSaid(night),
          values: Arr.map(nights, (one) => one.hrv),
        } as const,
      ]),
  ...(night.resting_hr === null
    ? []
    : [
        {
          key: 'resting',
          icon: 'heart-pulse',
          name: 'Cœur au repos',
          value: fmt(night.resting_hr),
          unit: 'bpm',
          against: usually(night.resting_hr_normal === null ? null : fmt(night.resting_hr_normal)),
          values: Arr.map(nights, (one) => one.resting_hr),
        } as const,
      ]),
  ...readyOf(night, nights, debt_h),
]

// Garmin's readiness when the watch gives it, the debt under it; the debt alone otherwise
const readyOf = (night: Night, nights: Nights, debt_h: number | null): ReadonlyArray<Metric> => {
  if (night.readiness !== null) {
    return [
      {
        key: 'ready',
        icon: 'gauge',
        name: 'Prêt à t’entraîner',
        value: fmt(night.readiness),
        unit: 'sur 100',
        against: debtSaid(debt_h),
        values: Arr.map(nights, (one) => one.readiness),
      },
    ]
  }
  return debt_h === null
    ? []
    : [
        {
          key: 'ready',
          icon: 'gauge',
          name: 'Dette de sommeil',
          value: hours(debt_h * 3600),
          unit: null,
          against: 'Sur les 7 dernières nuits',
          values: [],
        },
      ]
}

const MetricLink = <M>(h: Html.H<M>, metric: Metric) =>
  h.a
    .key(metric.key)
    .class('lake-metric')
    .attrs({ href: AppRoute.Sleep.href(), 'data-metric': metric.key })
    .children(
      h.span.class('lake-name').children(Icon(h, metric.icon, 17), metric.name),
      h.span
        .class('lake-figure')
        .children(metric.value, metric.unit !== null && h.small(metric.unit)),
      Spark(h, Arr.takeRight(metric.values, SPARKED)),
      metric.against !== null && h.small.class('lake-against').children(unbroken(metric.against))
    )

type Named = 'lake-programme' | 'lake-actions' | 'lake-reminders' | 'lake-notes'

// A card of the board, its name and the way to its page over it
const Card = <M, Children extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly name: Named
    readonly title: string
    readonly link: { readonly to: string; readonly label: string } | null
  },
  children: Children
) =>
  h.section
    .key(options.name)
    .class('card lake-card', options.name)
    .children(
      h.div.class('lake-heading').children(
        h.h2(options.title),
        options.link !== null &&
          h.a
            .class('lake-more')
            .attr('href', options.link.to)
            .children(options.link.label, Icon(h, 'arrow-up-right', 16))
      ),
      children
    )

// What is done folds past two, as in the other arrangements
const FOLD_FROM = 3

// The day's own moments: its sessions, its meals, its coffees, the night to come. What has a box is
// in the two lists beside
const Programme = <M>(h: Html.H<M>, view: DayView) => {
  const { timed, free } = dayOf(view)
  const own = Arr.filter([...timed, ...free], (moment) => moment.tick === null)
  const done = Arr.filter(own, (moment) => moment.state === 'done')
  const folded = done.length >= FOLD_FROM
  const shown = folded ? Arr.filter(own, (moment) => moment.state !== 'done') : own
  return Card(
    h,
    {
      name: 'lake-programme',
      title: 'Au programme',
      link: { to: AppRoute.Week.href(), label: 'Semaine' },
    },
    [
      folded && DoneFold(h, done, view),
      shown.length > 0
        ? MomentRows(h, shown, view.today)
        : h.p.class('note').children('Plus rien de prévu aujourd’hui.'),
    ]
  )
}

// « En retard, 19:00 », then where it hangs in the day
const tickSaid = (moment: Moment) =>
  Arr.join(
    Arr.filter(
      [moment.clock !== null || moment.state === 'late' ? momentWhen(moment) : null, moment.detail],
      (words) => words !== null
    ),
    ', '
  )

const TickRow = <M>(h: Html.H<M>, moment: Moment, today: string) => {
  const dosed = DoseRow(h, moment, today)
  if (dosed !== null) {
    return dosed
  }
  const said = tickSaid(moment)
  return h.li
    .key(moment.id)
    .class('lake-tick')
    .attr('data-state', moment.state)
    .children(
      MomentTick(h, moment, { today, look: 'box' }),
      h.span
        .class('lake-words')
        .children(
          moment.href === null
            ? h.span.class('lake-title').children(moment.title)
            : h.a.class('lake-title').attr('href', moment.href).children(moment.title),
          said !== '' && h.small(said)
        )
    )
}

const Ticks = <M>(h: Html.H<M>, moments: ReadonlyArray<Moment>, today: string) =>
  h.ul.class('lake-rows').children(Arr.map(moments, (moment) => TickRow(h, moment, today)))

// The goals' actions of the day, and how far it is with them
const Actions = <M>(h: Html.H<M>, moments: ReadonlyArray<Moment>, today: string) => {
  const done = Arr.filter(moments, (moment) => moment.state === 'done').length
  return Card(
    h,
    {
      name: 'lake-actions',
      title: 'Tes actions',
      link: { to: AppRoute.Goals.href(), label: 'Objectifs' },
    },
    [Ticks(h, moments, today), Bar(h, share(done, moments.length))]
  )
}

const Reminders = <M>(h: Html.H<M>, moments: ReadonlyArray<Moment>, today: string) =>
  Card(
    h,
    {
      name: 'lake-reminders',
      title: 'À retenir',
      link: { to: AppRoute.Memory.href(), label: 'Mémoire' },
    },
    [
      moments.length > 0
        ? Ticks(h, moments, today)
        : h.p.class('note').children('Rien à te rappeler aujourd’hui.'),
      h.button
        .class('secondary')
        .attrs({ type: 'button', popovertarget: 'say' })
        .children(Icon(h, 'plus', 18), 'Ajouter un rappel'),
    ]
  )

// The last words noted; the others one tap away
const SHOWN_NOTES = 2

// The words as they were noted, then the day and where it hurt
const Note = <M>(h: Html.H<M>, note: DayView['notes'][number]) =>
  h.li
    .key(note.time)
    .class('lake-note')
    .children(
      h.span
        .class('lake-mark')
        .children(Icon(h, note.where === null ? 'notebook-pen' : 'person-standing', 18)),
      h.div
        .class('lake-words')
        .children(
          h.p.class('lake-said').children(note.text),
          h.small(
            Arr.join(
              [
                Str.capitalize(dayLabel(note.day)),
                ...(note.where === null ? [] : [Str.uncapitalize(note.where)]),
              ],
              ', '
            )
          )
        )
    )

const Notes = <M>(h: Html.H<M>, notes: DayView['notes'], body: boolean) =>
  Card(
    h,
    {
      name: 'lake-notes',
      title: 'Ton journal',
      link: body ? { to: AppRoute.Body.href(), label: 'Corps' } : null,
    },
    [
      h.ul
        .class('lake-rows')
        .children(Arr.map(Arr.take(notes, SHOWN_NOTES), (note) => Note(h, note))),
      notes.length > SHOWN_NOTES &&
        h.details.children(
          h.summary('Les 14 derniers jours'),
          h.ul
            .class('lake-rows')
            .children(Arr.map(Arr.drop(notes, SHOWN_NOTES), (note) => Note(h, note)))
        ),
    ]
  )

export const LakeCards = Html.component({
  name: 'LakeCards',
  // checking: the evening's check-in is open and has the goals' actions (check-in.ts)
  props: Schema.Struct({
    features: Schema.Array(Schema.Literals(FEATURES)),
    checking: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    day: { query: GetDay, args: () => ({}) },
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
    const { features } = h.props
    const day = Option.getOrUndefined(AsyncResult.value(h.queries.day))
    if (day === undefined) {
      return h.div.class('lake')
    }
    const { view } = besideCheckIn(day, h.props.checking)
    const read = Option.getOrUndefined(AsyncResult.value(h.queries.dashboard))
    const nutrition = Option.getOrUndefined(AsyncResult.value(h.queries.nutrition))
    const nights = read?.dashboard.nights ?? []
    const debt_h = read?.dashboard.morning.sleep.debt_h ?? null
    const ticks = toTick([...view.moments, ...view.anytime])
    const actions = Arr.filter(ticks, (moment) => moment.tick?.of === 'action')
    const things = Arr.filter(ticks, (moment) => moment.tick?.of === 'thing')
    return h.div.class('lake').children(
      view.night === null
        ? Waiting(h, view.garmin.connected)
        : h.section
            .class('lake-metrics')
            .attr('aria-label', 'Ta nuit en chiffres')
            .children(
              Arr.map(metricsOf(view.night, nights, debt_h), (metric) => MetricLink(h, metric))
            ),
      OutingWeather(h, { key: 'weather' }),
      Programme(h, view),
      h.div
        .class('lake-beside')
        .children(
          actions.length > 0 && Actions(h, actions, view.today),
          features.includes('memory') && Reminders(h, things, view.today),
          view.energy !== null && EnergyCard(h, view.energy, AppRoute.Food.href()),
          h.div
            .class('lake-pair')
            .children(
              nutrition !== undefined && WeightTile(h, nutrition),
              (view.race !== null || view.goals.length > 0) && AheadCard(h, view, features)
            )
        ),
      h.div
        .class('lake-under')
        .children(
          h.div
            .class('lake-pair')
            .children(
              WeekCard(h, view.week, AppRoute.Week.href()),
              LoadTile(h, view.week.load, read?.dashboard.weeks ?? [])
            ),
          view.notes.length > 0 && Notes(h, view.notes, features.includes('body')),
          UnwellButton(h, view)
        ),
      AsyncResult.isFailure(h.queries.dashboard) &&
        h.p.class('note').attr('role', 'alert').children('Tes courbes ne se chargent pas.')
    )
  },
})
