import {
  Array as Arr,
  Layer,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import type { ActivitiesView } from '../../api/views.ts'
import { addDays, daysBetween, mondayOf, monthOf } from '../../days.ts'
import {
  fmt,
  hours,
  localTime,
  longDay,
  pace,
  plural,
  shortDate,
  sessionName,
  sport,
  withYear,
} from '../../format.ts'
import { StackedColumns } from '../charts/stacked-columns.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { GetActivities } from '../queries/get-activities.ts'
import { GetRuns } from '../queries/get-runs.ts'
import { AppRoute } from '../routes.ts'

// Séances, Sport's diary: what this week is against the usual one, twelve weeks of hours by sport,
// then every session of the period, by week or by month, each row a link to it. One sport at a time
// when the URL asks; the period is the page's own choice. From 1024px the period's sums stand
// beside the list.
//
// shortcut: today comes from the runs' view (GetRuns), the only light one that carries it; once
// the activities' view carries its own, read it there (requests/seances.md).

type Activity = ActivitiesView['activities'][number]

// The sessions as a list shows them: 4 weeks and 3 months by week, a year and all by month
const PERIODS = ['weeks', 'quarter', 'year', 'all'] as const
type Period = (typeof PERIODS)[number]
const PERIOD_LABEL: Record<Period, string> = {
  weeks: '4 semaines',
  quarter: '3 mois',
  year: '12 mois',
  all: 'Tout',
}
const PERIOD_SAID: Record<Period, string> = {
  weeks: 'Sur 4 semaines',
  quarter: 'Sur 3 mois',
  year: 'Sur 12 mois',
  all: 'Depuis le début',
}

// The weeks the usual one is the mean of (as the coach's week reads it, coach/week.ts), and the
// weeks of the drawing
const USUAL_WEEKS = 4
const DRAWN_WEEKS = 12
// Within this share of the usual week, a week is as usual; past HEAVY, it rose too fast (the
// acute:chronic ratio's 1.3, Gabbett 2016, Br J Sports Med 50(5):273-280)
const USUAL_SHARE = 0.1
const HEAVY = 1.3

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
const ActivitiesMessage = UiSchema.TaggedEnum({
  ChosePeriod: { period: Schema.Literals(PERIODS) },
})
type ActivitiesMessage = typeof ActivitiesMessage.Type

const isPeriod = Schema.is(Schema.Literals(PERIODS))

// The time a session counts for
const secondsOf = (activity: Activity) => activity.moving_s ?? 0

const sumOf = (activities: ReadonlyArray<Activity>, value: (activity: Activity) => number) =>
  Arr.reduce(activities, 0, (sum, activity) => sum + value(activity))

// 52 min, 1 h 07
export const timeSaid = (seconds: number) =>
  seconds < 3600 ? `${fmt(Math.round(seconds / 60))} min` : hours(seconds)

// aujourd’hui, hier, jeudi 24 décembre, mardi 3 juin 2025
const dayWords = (day: string, today: string) => {
  const ago = daysBetween(day, today)
  if (ago === 0) {
    return 'aujourd’hui'
  }
  return ago === 1 ? 'hier' : withYear(longDay, day, today)
}

// The same at the head of a line
export const daySaid = (day: string, today: string) => Str.capitalize(dayWords(day, today))

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
]

// A group of the list: its week's Monday or its month's first day, as said
export const groupTitle = (key: string, byMonth: boolean, today: string) => {
  if (byMonth) {
    return monthTitle(key, today)
  }
  const thisWeek = mondayOf(today)
  if (key === thisWeek) {
    return 'Cette semaine'
  }
  return key === addDays(thisWeek, -7)
    ? 'La semaine dernière'
    : `Semaine du ${withYear(shortDate, key, today)}`
}
const monthTitle = (month: string, today: string) => {
  const name = Str.capitalize(MONTHS[Number(Str.slice(month, 5, 7)) - 1] ?? '')
  return Str.slice(month, 0, 4) === Str.slice(today, 0, 4)
    ? name
    : `${name} ${Str.slice(month, 0, 4)}`
}

// The first day the period holds, null for all of them
export const periodStart = (period: Period, today: string) => {
  const monday = mondayOf(today)
  switch (period) {
    case 'weeks': {
      return addDays(monday, -7 * 3)
    }
    case 'quarter': {
      return addDays(monday, -7 * 12)
    }
    case 'year': {
      return monthOf(addDays(monthOf(today), -334))
    }
    case 'all': {
      return null
    }
  }
}

// Where a session goes in the list: its week, or its month
const byMonth = (period: Period) => period === 'year' || period === 'all'
const groupKey = (period: Period, day: string) => (byMonth(period) ? monthOf(day) : mondayOf(day))

// The sessions in groups, newest first, as they came
const groupsOf = (activities: ReadonlyArray<Activity>, period: Period) =>
  Arr.isReadonlyArrayNonEmpty(activities)
    ? pipe(
        activities,
        Arr.groupWith((a, b) => groupKey(period, a.day) === groupKey(period, b.day)),
        Arr.map((group) => ({ key: groupKey(period, group[0].day), activities: group }))
      )
    : []

// This week against the usual one: its time and sessions, the mean of the USUAL_WEEKS before (of
// those since the first session), null when there is no week before
export interface WeekStory {
  readonly seconds: number
  readonly count: number
  readonly usual: { readonly seconds: number; readonly count: number } | null
  // Days left in the week after today
  readonly left: number
  // The last session's day, when this week has none
  readonly last: string | null
}

export const weekStory = (activities: ReadonlyArray<Activity>, today: string): WeekStory => {
  const monday = mondayOf(today)
  const thisWeek = Arr.filter(activities, (a) => a.day >= monday && a.day <= today)
  const first = Arr.last(activities).pipe(Option.map((a) => mondayOf(a.day)))
  const from = addDays(monday, -7 * USUAL_WEEKS)
  const weeks = Option.match(first, {
    onNone: () => 0,
    onSome: (start) =>
      Num.clamp(daysBetween(start > from ? start : from, monday) / 7, {
        minimum: 0,
        maximum: USUAL_WEEKS,
      }),
  })
  const before = Arr.filter(activities, (a) => a.day >= from && a.day < monday)
  return {
    seconds: sumOf(thisWeek, secondsOf),
    count: thisWeek.length,
    usual:
      weeks === 0
        ? null
        : { seconds: sumOf(before, secondsOf) / weeks, count: before.length / weeks },
    left: 6 - daysBetween(monday, today),
    last: thisWeek.length > 0 ? null : (activities[0]?.day ?? null),
  }
}

// What the week means, in the coach's words
export const weekLead = (story: WeekStory, today: string) => {
  const { seconds, count, usual } = story
  if (count === 0) {
    if (usual !== null && usual.count >= 0.5) {
      return `Pas encore de séance cette semaine. D’habitude tu en fais ${fmt(usual.count)} par semaine.`
    }
    return story.last === null
      ? 'Pas encore de séance.'
      : `Pas de séance depuis ${dayWords(story.last, today)}.`
  }
  const done = plural(count, 'séance')
  if (usual === null || usual.seconds === 0) {
    return `${done} cette semaine, la reprise.`
  }
  const share = seconds / usual.seconds
  if (share >= HEAVY) {
    return `Une semaine plus chargée que d’habitude, ${done} déjà. Garde les prochaines faciles.`
  }
  if (share >= 1 - USUAL_SHARE) {
    return share > 1 + USUAL_SHARE
      ? `Un peu plus que d’habitude cette semaine, ${done}.`
      : `Une semaine comme d’habitude, ${done} jusqu’ici.`
  }
  if (story.left === 0) {
    return `Une semaine plus calme que d’habitude, ${done}.`
  }
  return `${done} jusqu’ici, ${shareSaid(share)} de ton temps habituel.`
}

// How much of the usual week is done, in words
const shareSaid = (share: number) => {
  if (share < 0.4) {
    return 'moins de la moitié'
  }
  return share < 0.6 ? 'la moitié' : 'les trois quarts'
}

// The sports drawn in the columns, the colour following the sport
const FAMILIES = [
  {
    key: 'run',
    label: 'Course',
    color: 'var(--series-1)',
    has: (s: string) => Str.includes(s, 'running'),
  },
  {
    key: 'bike',
    label: 'Vélo',
    color: 'var(--series-2)',
    has: (s: string) => Str.includes(s, 'cycling') || Str.includes(s, 'biking'),
  },
  { key: 'other', label: 'Autre', color: 'var(--series-3)', has: () => true },
] as const
const familyOf = (sportKey: string) =>
  Arr.findFirstIndex(FAMILIES, (family) => family.has(sportKey)).pipe(Option.getOrElse(() => 2))

// The DRAWN_WEEKS weeks ending with this one: hours by family, the families of none left out
const weekColumns = (activities: ReadonlyArray<Activity>, today: string) => {
  const monday = mondayOf(today)
  const weeks = Arr.makeBy(DRAWN_WEEKS, (index) => addDays(monday, -7 * (DRAWN_WEEKS - 1 - index)))
  const hoursOf = (week: string, family: number) =>
    sumOf(
      Arr.filter(activities, (a) => mondayOf(a.day) === week && familyOf(a.sport) === family),
      secondsOf
    ) / 3600
  const table = Arr.map(weeks, (week) => Arr.map(FAMILIES, (_, family) => hoursOf(week, family)))
  const kept = Arr.filter(
    Arr.map(FAMILIES, (_, family) => family),
    (family) => Arr.some(table, (values) => (values[family] ?? 0) > 0)
  )
  return {
    columns: Arr.map(weeks, (week, index) => ({
      key: week,
      values: Arr.map(kept, (family) => table[index]?.[family] ?? 0),
    })),
    series: Arr.map(kept, (family) => {
      const { key, label, color } = FAMILIES[family] ?? FAMILIES[2]
      return { key, label, color }
    }),
  }
}

// How hard a session was against the others of the list: their training loads in thirds
export type Effort = 1 | 2 | 3
export const effortOf =
  (loads: ReadonlyArray<number>) =>
  (load: number | null): Effort | null => {
    if (load === null || loads.length < 3) {
      return null
    }
    const below = Arr.filter(loads, (other) => other < load).length / loads.length
    if (below < 1 / 3) {
      return 1
    }
    return below < 2 / 3 ? 2 : 3
  }
const EFFORT_SAID: Record<Effort, string> = {
  1: 'Charge parmi les plus légères de la liste',
  2: 'Charge dans la moyenne de la liste',
  3: 'Charge parmi les plus fortes de la liste',
}

// The two figures that say a session: distance and pace on foot, distance and climb on a trail,
// distance and speed on wheels, time and heart for what goes nowhere
export const figuresOf = (a: Activity): readonly [string, string] => {
  const time = a.moving_s === null ? '–' : timeSaid(a.moving_s)
  if (a.distance_km === null || a.distance_km < 0.05) {
    return [time, a.avg_hr === null ? '' : `${fmt(a.avg_hr)} bpm`]
  }
  const km = `${fmt(a.distance_km, 1)} km`
  if (
    (Str.includes(a.sport, 'trail') || Str.includes(a.sport, 'hiking')) &&
    (a.ascent_m ?? 0) > 0
  ) {
    return [km, `${fmt(a.ascent_m)} m D+`]
  }
  if (a.on_foot) {
    return [km, a.pace_s === null ? time : `${pace(a.pace_s)} /km`]
  }
  return [km, a.speed_kmh === null ? time : `${fmt(a.speed_kmh, 1)} km/h`]
}

// A sport's drawing, from what its Garmin key holds
const SPORT_ICONS: ReadonlyArray<readonly [string, IconName]> = [
  ['trail', 'mountain'],
  ['hiking', 'mountain'],
  ['cycling', 'bike'],
  ['biking', 'bike'],
  ['running', 'footprints'],
  ['walking', 'footprints'],
  ['strength', 'dumbbell'],
  ['swimming', 'waves'],
  ['breathwork', 'wind'],
  ['meditation', 'wind'],
  ['yoga', 'person-standing'],
]
export const sportIcon = (sportKey: string): IconName =>
  Arr.findFirst(SPORT_ICONS, ([part]) => Str.includes(sportKey, part)).pipe(
    Option.match({ onNone: () => 'activity', onSome: ([, icon]) => icon })
  )

// The period summed up: sessions, time, distance, load, and the time of each sport
const periodSums = (activities: ReadonlyArray<Activity>) => {
  const sports = pipe(
    Arr.groupBy(activities, (a) => a.sport),
    (bySport) =>
      Arr.map(Rec.toEntries(bySport), ([key, ofSport]) => ({
        sport: key,
        count: ofSport.length,
        seconds: sumOf(ofSport, secondsOf),
      })),
    Arr.sortWith((row) => row.seconds, Order.flip(Order.Number))
  )
  return {
    count: activities.length,
    seconds: sumOf(activities, secondsOf),
    km: sumOf(activities, (a) => a.distance_km ?? 0),
    load: sumOf(activities, (a) => a.training_load ?? 0),
    sports,
  }
}

// A sport of the filter: a link to this page with its search
const SportLink = <M>(h: Html.H<M>, chosen: string | undefined, to?: string) =>
  h.a
    .attr(
      'href',
      to === undefined
        ? AppRoute.Activities.href()
        : AppRoute.Activities.href({ search: { sport: to } })
    )
    .class(chosen === to && 'on')
    .attr('aria-current', chosen === to ? 'page' : undefined)

const Filters = (
  h: Html.H<ActivitiesMessage>,
  chosen: string | undefined,
  sports: ActivitiesView['sports'],
  period: Period
) =>
  h.div.class('session-filters').children(
    h.nav
      .class('periods')
      .attr('aria-label', 'Sport')
      .children(
        SportLink(h, chosen).children(
          `Tout (${fmt(Arr.reduce(sports, 0, (sum, row) => sum + row.count))})`
        ),
        Arr.map(sports, (row) =>
          SportLink(h, chosen, row.sport)
            .key(row.sport)
            .children(`${sport(row.sport)} (${fmt(row.count)})`)
        )
      ),
    h.label.class('session-period').children(
      h.span.class('sr-only').children('Période'),
      h.select
        .attr('name', 'period')
        .value(period)
        .on('change', ({ value }) =>
          isPeriod(value) ? ActivitiesMessage.ChosePeriod({ period: value }) : undefined
        )
        .children(
          Arr.map(PERIODS, (key) =>
            h.option.key(key).attr('value', key).children(PERIOD_LABEL[key])
          )
        )
    )
  )

const EffortMark = <M>(h: Html.H<M>, effort: Effort | null) =>
  effort === null
    ? h.span.class('effort').attr('aria-hidden', 'true')
    : h.span
        .class('effort')
        .attrs({ 'data-level': String(effort), title: EFFORT_SAID[effort] })
        .children(h.i, h.i, h.i, h.span.class('sr-only').children(EFFORT_SAID[effort]))

const SessionRow = <M>(
  h: Html.H<M>,
  activity: Activity,
  today: string,
  effort: (load: number | null) => Effort | null
) => {
  const [first, second] = figuresOf(activity)
  return h.li.key(String(activity.id)).children(
    h.a
      .class('session-row')
      .attr('href', AppRoute.Activity.href({ params: { id: String(activity.id) } }))
      .children(
        h.span.class('session-icon').children(Icon(h, sportIcon(activity.sport), 20)),
        h.span
          .class('session-main')
          .children(
            h.span
              .class('session-name', 'as-is')
              .children(
                activity.name === null ? sport(activity.sport) : sessionName(activity.name)
              ),
            h.span
              .class('session-when')
              .children(`${daySaid(activity.day, today)}, ${localTime(activity.start_local)}`)
          ),
        h.span.class('session-figures').children(h.b(first), second !== '' && h.span(second)),
        EffortMark(h, effort(activity.training_load))
      )
  )
}

const Group = <M>(
  h: Html.H<M>,
  group: { readonly key: string; readonly activities: ReadonlyArray<Activity> },
  monthly: boolean,
  today: string,
  effort: (load: number | null) => Effort | null
) =>
  h.section
    .key(group.key)
    .class('session-group')
    .children(
      h.div
        .class('session-group-head')
        .children(
          h.h2(groupTitle(group.key, monthly, today)),
          h.p
            .class('sub')
            .children(
              `${plural(group.activities.length, 'séance')}, ${timeSaid(sumOf(group.activities, secondsOf))}`
            )
        ),
      h.ul
        .class('session-list')
        .children(Arr.map(group.activities, (activity) => SessionRow(h, activity, today, effort)))
    )

// The week's figure against the usual one, and the twelve weeks that explain it
const WeekCard = <M>(
  h: Html.H<M>,
  activities: ReadonlyArray<Activity>,
  story: WeekStory,
  today: string
) => {
  const { columns, series } = weekColumns(activities, today)
  return h.section.class('card', 'session-week').children(
    h.h2('Cette semaine'),
    h.p.class('hero').children(timeSaid(story.seconds)),
    h.p
      .class('sub')
      .children(
        story.usual === null
          ? plural(story.count, 'séance')
          : `${plural(story.count, 'séance')}, sur ${timeSaid(story.usual.seconds)} d’habitude`
      ),
    StackedColumns(h, {
      key: 'weeks',
      props: {
        columns,
        series,
        unit: 'h',
        title: 'Heures par semaine et par sport, douze semaines',
        height: 160,
      },
    })
  )
}

const Sums = <M>(h: Html.H<M>, activities: ReadonlyArray<Activity>, period: Period) => {
  const sums = periodSums(activities)
  return h.section.class('card', 'session-sums').children(
    h.h2(PERIOD_SAID[period]),
    h.div
      .class('facts')
      .children(
        SumFact(h, 'Séances', fmt(sums.count)),
        SumFact(h, 'Temps', timeSaid(sums.seconds)),
        SumFact(h, 'Distance', fmt(sums.km), 'km'),
        SumFact(h, 'Charge', fmt(sums.load))
      ),
    sums.sports.length > 1 &&
      h.ul.class('sport-shares').children(
        Arr.map(sums.sports, (row) =>
          h.li.key(row.sport).children(
            h.span
              .class('sport-share-name')
              .children(
                Icon(h, sportIcon(row.sport), 16),
                sport(row.sport),
                h.span.class('muted').children(fmt(row.count))
              ),
            h.span.class('sport-share-time').children(timeSaid(row.seconds)),
            h.span
              .class('bar')
              .attr('aria-hidden', 'true')
              .children(
                h.i.style({
                  width: `${Math.round((row.seconds / Math.max(sums.seconds, 1)) * 100)}%`,
                })
              )
          )
        )
      )
  )
}

const SumFact = <M>(h: Html.H<M>, label: string, value: string, unit?: string) =>
  h.div(
    h.div.class('label').children(label),
    h.div.class('value').children(value, unit !== undefined && value !== '–' && h.small(unit))
  )

const Empty = <M>(h: Html.H<M>) =>
  h.div
    .class('empty')
    .children(
      h.p('Tes séances arrivent ici dès que ta montre les envoie à Garmin.'),
      h.a.class('cta').attr('href', AppRoute.Garmin.href()).children('Connecter Garmin')
    )

const ActivitiesPageNoDeps = Html.component({
  name: 'ActivitiesPage',
  props: Schema.Struct({ route: AppRoute.subset(['Activities']) }),
  model: Schema.Struct({ period: Schema.Literals(PERIODS) }),
  message: ActivitiesMessage,
  queries: {
    activities: {
      query: GetActivities,
      args: ({ props }) => ({ sport: props.route.search.sport ?? null }),
    },
    runs: { query: GetRuns, args: () => ({ span: 26 as const }) },
  },
}).make({
  init: () => ({ period: 'quarter' as const }),
  update: { ChosePeriod: ($, { period }) => $.evolve({ period }) },
  head: () => [Head.title('Séances')],
  view: (h, model) => {
    const chosen = h.props.route.search.sport
    const today = AsyncResult.isSuccess(h.queries.runs) ? h.queries.runs.value.today : null
    const Loaded = ({ activities, sports }: ActivitiesView) => {
      if (activities.length === 0) {
        // None at all, or none of the sport the address names
        return sports.length === 0
          ? [PageHead(h, 'Pas encore de séance.'), Empty(h)]
          : [PageHead(h, 'Aucune séance de ce sport.'), Filters(h, chosen, sports, model.period)]
      }
      const day = today ?? activities[0]?.day ?? ''
      const start = periodStart(model.period, day)
      const shown = start === null ? activities : Arr.filter(activities, (a) => a.day >= start)
      const effort = effortOf(
        Arr.flatMap(shown, (a) => (a.training_load === null ? [] : [a.training_load]))
      )
      const story = weekStory(activities, day)
      return [
        PageHead(
          h,
          today === null ? `${plural(activities.length, 'séance')}.` : weekLead(story, day)
        ),
        h.div.class('sessions-page').children(
          today !== null && WeekCard(h, activities, story, day),
          Filters(h, chosen, sports, model.period),
          shown.length > 0 && Sums(h, shown, model.period),
          h.div.class('session-groups').children(
            shown.length === 0
              ? h.div.class('empty').children(
                  h.p('Aucune séance sur cette période.'),
                  h.button
                    .class('secondary')
                    .attr('type', 'button')
                    .on('click', ActivitiesMessage.ChosePeriod({ period: 'all' }))
                    .children('Voir tout')
                )
              : Arr.map(groupsOf(shown, model.period), (group) =>
                  Group(h, group, byMonth(model.period), day, effort)
                )
          )
        ),
      ]
    }
    return h.main(
      AsyncResult.match(h.queries.activities, {
        onInitial: () => [PageHead(h, null), h.p.class('muted').children('Chargement…')],
        onFailure: () => [
          PageHead(h, null),
          h.p.attr('role', 'alert').children('Les séances ne se chargent pas.'),
        ],
        onSuccess: ({ value }) => Loaded(value),
      })
    )
  },
})

// The page's name and what it means today
const PageHead = <M>(h: Html.H<M>, lead: string | null) =>
  h.header
    .class('page-head')
    .children(h.div(h.h1('Séances'), lead !== null && h.p.class('lead').children(lead)))

export const ActivitiesPage = ActivitiesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetActivities.layer, GetRuns.layer))
)
