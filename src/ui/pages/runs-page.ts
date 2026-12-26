import { Array as Arr, Number as Num, Option, Schema, pipe } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { RUNS_SPANS } from '../../api/periods.ts'
import { addDays, mondayOf } from '../../days.ts'
import { dayLabel, duration, fmt, monthName, pace, shortDate, unbroken } from '../../format.ts'
import { median, round } from '../../numbers.ts'
import type { RunPeriod, RunRow, RunsSpan, RunsView } from '../../stats.ts'
import { LineChart } from '../charts/line-chart.ts'
import type { LinePoint } from '../charts/line-chart.ts'
import { zoneParts } from '../charts/parts.ts'
import { SegmentedBar } from '../charts/segmented-bar.ts'
import { shortDay } from '../charts/shared.ts'
import type { ValueFormat } from '../charts/shared.ts'
import { Icon } from '../kit/icons.ts'
import { GetRuns } from '../queries/get-runs.ts'
import { AppRoute } from '../routes.ts'

// Tendances, what the running becomes: the pace at the same heart rate when the runs allow it, else
// the distance, large; the other measures small, week by week on the same axis, one pointer for
// all; beside them the four weeks against the four before, the zones, the records. The runs one by
// one are in Séances.

const SPAN_LABEL: Record<RunsSpan, string> = { 26: '26 semaines', 52: '1 an', all: 'Tout' }

// --- The pace at the same heart rate, without I/O ---

// A run says how fast the heart carries the legs when it is a run (under 15 min/km), long enough
// (3 km), on its pace and heart rate, and not a climb (25 m up a km at most: the slope slows the
// pace, not the heart)
const MIN_KM = 3
const MAX_CLIMB = 25
const SLOWEST = 900
// A window takes three runs
const MIN_RUNS = 3
// Under three seconds a km, the pace has not moved
const SAME_PACE_S = 3

type Counted = RunRow & {
  readonly pace_s: number
  readonly avg_hr: number
  readonly moving_s: number
}

const counted = (run: RunRow): run is Counted =>
  run.pace_s !== null &&
  run.pace_s < SLOWEST &&
  run.avg_hr !== null &&
  run.avg_hr > 0 &&
  run.moving_s !== null &&
  run.moving_s > 0 &&
  (run.distance_km ?? 0) >= MIN_KM &&
  (run.ascent_m ?? 0) / (run.distance_km ?? 1) <= MAX_CLIMB

// Metres a heartbeat: the speed (m/min) over the beats a minute
const perBeat = (run: Counted) => 60_000 / run.pace_s / run.avg_hr

// The pace (s/km) metres a heartbeat give at a heart rate
const paceAt = (metres: number, hr: number) => 60_000 / (metres * hr)

// The runs' metres a heartbeat, each weighed by its time; null without a run
const meanPerBeat = (runs: ReadonlyArray<Counted>) => {
  const time = Arr.reduce(runs, 0, (sum, run) => sum + run.moving_s)
  const beats = Arr.reduce(runs, 0, (sum, run) => sum + perBeat(run) * run.moving_s)
  return Option.getOrNull(Num.divide(beats, time))
}

export interface SameHeart {
  // The heart rate the paces are read at: the span's median
  readonly hr: number
  readonly now: { readonly pace_s: number; readonly runs: number }
  readonly before: { readonly pace_s: number; readonly runs: number; readonly month: string }
}

// The last 28 days against the 28 before, at the span's usual heart rate; null when either has
// fewer than three runs that count
export const sameHeart = (runs: ReadonlyArray<RunRow>, today: string): SameHeart | null => {
  const kept = Arr.filter(runs, counted)
  const hr = median(Arr.map(kept, (run) => run.avg_hr))
  const now = Arr.filter(kept, (run) => run.day >= addDays(today, -27))
  const before = Arr.filter(
    kept,
    (run) => run.day >= addDays(today, -55) && run.day <= addDays(today, -28)
  )
  const [a, b] = [meanPerBeat(now), meanPerBeat(before)]
  if (
    hr === null ||
    a === null ||
    b === null ||
    now.length < MIN_RUNS ||
    before.length < MIN_RUNS
  ) {
    return null
  }
  const rate = Math.round(hr)
  return {
    hr: rate,
    now: { pace_s: Math.round(paceAt(a, rate)), runs: now.length },
    before: {
      pace_s: Math.round(paceAt(b, rate)),
      runs: before.length,
      month: monthName(addDays(today, -41)),
    },
  }
}

// --- The page's sentence ---

// « 12 km de plus », « autant »: the hero says the distance itself
const distanceSaid = (now: number, before: number) => {
  const diff = Math.round(now - before)
  if (Math.abs(diff) < 1) {
    return 'autant'
  }
  return `${fmt(Math.abs(diff))} km de ${diff > 0 ? 'plus' : 'moins'}`
}

// What the running becomes, in one sentence: the pace at the same heart when the runs allow it,
// else the distance of four weeks, else when the last run was; null without any run
export const runsLead = (
  view: Pick<RunsView, 'last28' | 'previous28' | 'runs'>,
  heart: SameHeart | null
) => {
  if (heart !== null) {
    const diff = heart.before.pace_s - heart.now.pace_s
    if (Math.abs(diff) < SAME_PACE_S) {
      return `Au même cœur, ton allure ne bouge pas depuis ${heart.before.month}.`
    }
    return `Tu cours ${Math.abs(diff)} s ${diff > 0 ? 'plus vite' : 'plus lentement'} au kilomètre au même cœur qu’en ${heart.before.month}.`
  }
  if (view.last28.runs > 0) {
    return `Tu as couru ${distanceSaid(view.last28.distance_km, view.previous28.distance_km)} ces quatre semaines que les quatre d’avant.`
  }
  const [last] = view.runs
  return last === undefined ? null : `Pas de sortie depuis le ${shortDate(last.day)}.`
}

// --- Week by week ---

export interface WeekRow {
  readonly week: string
  // The week of today: its distance still grows
  readonly running: boolean
  readonly km: number
  readonly runs: number
  // Over the moving time of the runs (under 15 min/km); null without one
  readonly pace_s: number | null
  readonly hr: number | null
  // At the span's heart rate, from the runs that count; null without one
  readonly same_heart_s: number | null
  // The same over the four weeks ending this one: the trend under the weeks' ups and downs
  readonly trend_s: number | null
}

const weighed = (runs: ReadonlyArray<RunRow>, value: (run: RunRow) => number | null) => {
  const known = Arr.filter(runs, (run) => value(run) !== null && (run.moving_s ?? 0) > 0)
  const time = Arr.reduce(known, 0, (sum, run) => sum + (run.moving_s ?? 0))
  const total = Arr.reduce(known, 0, (sum, run) => sum + (value(run) ?? 0) * (run.moving_s ?? 0))
  return Option.getOrNull(Num.divide(total, time))
}

// Each week of the span, oldest first: its distance, its pace and heart rate, its pace at the same
// heart
export const weeksOf = (view: Pick<RunsView, 'weeks' | 'runs' | 'today'>, hr: number | null) =>
  Arr.map(view.weeks, (week): WeekRow => {
    const inside = Arr.filter(
      view.runs,
      (run) => run.day >= week.week && run.day <= addDays(week.week, 6)
    )
    const runs = Arr.filter(inside, (run) => run.pace_s !== null && run.pace_s < SLOWEST)
    const metres = meanPerBeat(Arr.filter(inside, counted))
    const four = meanPerBeat(
      Arr.filter(
        Arr.filter(view.runs, counted),
        (run) => run.day >= addDays(week.week, -21) && run.day <= addDays(week.week, 6)
      )
    )
    const seconds = Arr.reduce(runs, 0, (sum, run) => sum + (run.moving_s ?? 0))
    const km = Arr.reduce(runs, 0, (sum, run) => sum + (run.distance_km ?? 0))
    return {
      week: week.week,
      running: week.week === mondayOf(view.today),
      km: week.distance_km,
      runs: week.runs,
      pace_s: km > 0 ? Math.round(seconds / km) : null,
      hr: round(weighed(runs, (run) => run.avg_hr)),
      same_heart_s: metres === null || hr === null ? null : Math.round(paceAt(metres, hr)),
      trend_s: four === null || hr === null ? null : Math.round(paceAt(four, hr)),
    }
  })

// --- The page ---

const RunsMessage = UiSchema.TaggedEnum({ HoveredWeek: { index: Schema.NullOr(Schema.Finite) } })
type H = Html.H<typeof RunsMessage.Type>

interface Series {
  readonly key: string
  readonly title: string
  readonly format: ValueFormat
  readonly invert: boolean
  // The least span its axis covers: a pace that moves by a few seconds draws flat
  readonly minSpan?: number
  readonly value: (week: WeekRow) => number | null
  readonly write: (value: number) => string
  // What is drawn as dots beside the line: the values it smooths, the week not over yet
  readonly reading?: { readonly label: string; readonly value: (week: WeekRow) => number | null }
}

// A pace's axis spans 40 s a km at least: under it, a few seconds of noise would look like a trend
const PACE_SPAN = 40

const SERIES = {
  heart: {
    key: 'heart',
    title: 'Allure au même cœur, sur 4 semaines',
    format: { kind: 'pace' },
    invert: true,
    minSpan: PACE_SPAN,
    value: (week) => week.trend_s,
    reading: { label: 'Chaque semaine', value: (week) => week.same_heart_s },
    write: (value) => `${pace(value)} /km`,
  },
  km: {
    key: 'km',
    title: 'Distance',
    format: { kind: 'number', digits: 1, unit: 'km' },
    invert: false,
    // Whole weeks make the line: on a Monday the running one would draw a fall to zero
    value: (week) => (week.running ? null : week.km),
    reading: { label: 'Semaine en cours', value: (week) => (week.running ? week.km : null) },
    write: (value) => `${fmt(value, 1)} km`,
  },
  pace: {
    key: 'pace',
    title: 'Allure moyenne',
    format: { kind: 'pace' },
    invert: true,
    minSpan: PACE_SPAN,
    value: (week) => week.pace_s,
    write: (value) => `${pace(value)} /km`,
  },
  hr: {
    key: 'hr',
    title: 'Cœur moyen',
    format: { kind: 'number', unit: 'bpm' },
    invert: false,
    value: (week) => week.hr,
    write: (value) => `${fmt(value)} bpm`,
  },
} satisfies Record<string, Series>

const pointsOf = (weeks: ReadonlyArray<WeekRow>, series: Series): Array<LinePoint> =>
  Arr.map(weeks, (week) => ({
    key: week.week,
    label: `Semaine du ${shortDay(week.week)}`,
    tick: shortDay(week.week),
    value: series.value(week),
    ...(series.reading === undefined ? {} : { reading: series.reading.value(week) }),
  }))

const Chart = (
  h: H,
  weeks: ReadonlyArray<WeekRow>,
  series: Series,
  options: { readonly height: number; readonly hover: number | null }
) =>
  LineChart(h, {
    key: series.key,
    props: {
      points: pointsOf(weeks, series),
      color: 'var(--series-1)',
      format: series.format,
      title: series.title,
      invert: series.invert,
      ...(series.minSpan === undefined ? {} : { minSpan: series.minSpan }),
      height: options.height,
      hover: options.hover,
      ...(series.reading === undefined ? {} : { readingLabel: series.reading.label }),
    },
    onEmit: { Hovered: ({ index }) => RunsMessage.HoveredWeek({ index }) },
  })

// The week pointed at, else the last one the line reaches
const shownValue = (weeks: ReadonlyArray<WeekRow>, series: Series, hover: number | null) => {
  const week =
    hover === null
      ? Option.getOrUndefined(Arr.findLast(weeks, (one) => series.value(one) !== null))
      : weeks[hover]
  const value =
    week === undefined ? null : (series.value(week) ?? series.reading?.value(week) ?? null)
  return value === null ? '–' : series.write(value)
}

// Over a pace's drawing, which way is faster: its axis runs the other way round
const Faster = (h: H) =>
  h.span.class('runs-faster').children(Icon(h, 'arrow-up', 14), 'plus haut, plus rapide')

// The hero: the pace at the same heart, or the distance of four weeks
const Hero = (h: H, view: RunsView, heart: SameHeart | null) =>
  heart === null
    ? h.div
        .class('hero-block')
        .children(
          h.p.class('hero').children(fmt(view.last28.distance_km), h.small('km en 4 semaines')),
          h.p.class('sub').children(`${fmt(view.previous28.distance_km)} km les 4 semaines d’avant`)
        )
    : h.div
        .class('hero-block')
        .children(
          h.p.class('hero').children(pace(heart.now.pace_s), h.small(`/km à ${heart.hr} bpm`)),
          h.p
            .class('sub')
            .children(`${pace(heart.before.pace_s)} /km en ${heart.before.month}, au même cœur`)
        )

const Change = (
  h: H,
  options: {
    readonly now: number | null
    readonly before: number | null
    readonly write: (value: number) => string
    readonly faster?: boolean
  }
) => {
  const { now, before, write, faster = false } = options
  if (now === null || before === null) {
    return h.span.class('muted').children('–')
  }
  const diff = now - before
  if (Math.abs(diff) < 0.05) {
    return h.span.class('muted').children('comme avant')
  }
  if (faster) {
    return h.span
      .class('muted')
      .children(`${write(Math.abs(diff))} ${diff < 0 ? 'plus vite' : 'plus lent'}`)
  }
  return h.span.class('muted').children(`${diff > 0 ? '+' : '−'}${write(Math.abs(diff))}`)
}

// The four weeks against the four before: what the hero does not say already
const Last28 = (h: H, now: RunPeriod, before: RunPeriod, heroKm: boolean) =>
  h.section.children(
    h.h2('Ces 4 semaines'),
    h.p.class('sub').children('Contre les 4 semaines d’avant'),
    h.ul.class('lines').children(
      !heroKm &&
        h.li.key('km').children(
          h.span.class('line-main').children('Distance'),
          h.span.class('line-side').children(
            h.b(`${fmt(now.distance_km, 1)} km`),
            Change(h, {
              now: now.distance_km,
              before: before.distance_km,
              write: (value) => `${fmt(value, 1)} km`,
            })
          )
        ),
      h.li
        .key('runs')
        .children(
          h.span.class('line-main').children('Sorties'),
          h.span
            .class('line-side')
            .children(
              h.b(fmt(now.runs)),
              Change(h, { now: now.runs, before: before.runs, write: fmt })
            )
        ),
      h.li.key('pace').children(
        h.span.class('line-main').children('Allure moyenne'),
        h.span.class('line-side').children(
          h.b(`${pace(now.pace_s)} /km`),
          Change(h, {
            now: now.pace_s,
            before: before.pace_s,
            write: (value) => `${duration(value)} /km`,
            faster: true,
          })
        )
      ),
      h.li.key('hr').children(
        h.span.class('line-main').children('Cœur moyen'),
        h.span.class('line-side').children(
          h.b(`${fmt(now.avg_hr)} bpm`),
          Change(h, {
            now: now.avg_hr,
            before: before.avg_hr,
            write: (value) => `${fmt(value)} bpm`,
          })
        )
      )
    )
  )

const activityHref = (run: RunRow) => AppRoute.Activity.href({ params: { id: String(run.id) } })

const Records = (h: H, view: RunsView) => {
  const { longest, vo2max, predictions } = view
  const predicted = (label: string, seconds: number | null | undefined) =>
    h.div(h.div.class('label').children(label), h.div.class('value').children(duration(seconds)))
  return h.section.children(
    h.h2('Records et prédictions'),
    h.div
      .class('facts')
      .children(
        h.div(
          h.div.class('label').children('Plus longue sortie'),
          h.div
            .class('value')
            .children(
              longest === null
                ? '–'
                : h.a
                    .attr('href', activityHref(longest))
                    .children(`${fmt(longest.distance_km, 1)} km`)
            ),
          h.div.class('note muted').children(longest === null ? '' : dayLabel(longest.day))
        ),
        h.div(
          h.div.class('label').children('VO2max'),
          h.div.class('value').children(fmt(vo2max?.value, 1)),
          h.div.class('note muted').children(vo2max === null ? '' : dayLabel(vo2max.day))
        ),
        predicted('5 km prédit', predictions?.race_5k_s),
        predicted('10 km prédit', predictions?.race_10k_s),
        predicted('Semi prédit', predictions?.race_half_s),
        predicted('Marathon prédit', predictions?.race_marathon_s)
      ),
    predictions !== null &&
      h.p.class('note muted').children(`Prédictions Garmin du ${dayLabel(predictions.day)}`)
  )
}

// The weeks as a table, the one of every chart above
const WeeksTable = (h: H, weeks: ReadonlyArray<WeekRow>) =>
  h.details.children(
    h.summary('Les semaines en chiffres'),
    // On a phone it scrolls sideways: the keyboard reaches it too
    h.div
      .class('table-wrap')
      .attrs({ role: 'region', tabindex: '0', 'aria-label': 'Les semaines en chiffres' })
      .children(
        h.table(
          h.thead(
            h.tr(
              h.th('Semaine'),
              h.th.class('num').children('Sorties'),
              h.th.class('num').children('Distance'),
              h.th.class('num').children('Allure'),
              h.th.class('num').children('Cœur'),
              h.th.class('num').children('Au même cœur')
            )
          ),
          h.tbody(
            Arr.map(Arr.reverse(weeks), (week) =>
              h.tr
                .key(week.week)
                .children(
                  h.td(shortDay(week.week), week.running && ', en cours'),
                  h.td.class('num').children(fmt(week.runs)),
                  h.td.class('num').children(`${fmt(week.km, 1)} km`),
                  h.td.class('num').children(pace(week.pace_s)),
                  h.td.class('num').children(fmt(week.hr)),
                  h.td.class('num').children(pace(week.same_heart_s))
                )
            )
          )
        )
      )
  )

const Method = (h: H, heart: SameHeart | null) =>
  h.details.children(
    h.summary('Comment c’est calculé'),
    h.p.children(
      'L’allure au même cœur ramène chaque sortie au cœur habituel de la période',
      heart === null ? '' : `, ${heart.hr} bpm`,
      '. La vitesse d’une sortie divisée par son cœur moyen donne les mètres parcourus à chaque battement. Ces mètres disent l’allure qu’aurait eue la sortie à ce cœur-là.'
    ),
    h.p.children(
      `Seules comptent les sorties de ${MIN_KM} km et plus, sous 15 min/km, avec moins de ${MAX_CLIMB} m de montée au kilomètre. La pente ralentit l’allure sans ralentir le cœur. Il faut ${MIN_RUNS} sorties dans chacune des deux périodes de 4 semaines comparées.`
    ),
    h.p.children(
      'C’est une estimation. La chaleur, la fatigue et le terrain la font bouger, elle se lit sur plusieurs semaines.'
    )
  )

const Sections = (h: H, view: RunsView, hover: number | null) => {
  const heart = sameHeart(view.runs, view.today)
  const weeks = weeksOf(
    view,
    heart?.hr ?? median(Arr.map(Arr.filter(view.runs, counted), (run) => run.avg_hr))
  )
  const hero: Series = heart === null ? SERIES.km : SERIES.heart
  const small = pipe(
    [SERIES.km, SERIES.pace, SERIES.hr],
    Arr.filter((series) => series.key !== hero.key)
  )
  return h.div.class('with-pane').children(
    h.div.children(
      h.section
        .class('runs-hero')
        .children(
          h.h2.class('sr-only').children(hero.title),
          Hero(h, view, heart),
          hero.reading === undefined && h.p.class('runs-chart-title').children(hero.title),
          hero.invert && Faster(h),
          Chart(h, weeks, hero, { height: 200, hover })
        ),
      h.section.class('runs-small').children(
        h.h2.class('sr-only').children('Les autres mesures'),
        Arr.map(small, (series) =>
          h.div
            .key(series.key)
            .class('runs-multiple')
            .children(
              h.p
                .class('runs-chart-title')
                .children(
                  h.span(series.title, series.invert && Faster(h)),
                  h.b(shownValue(weeks, series, hover))
                ),
              Chart(h, weeks, series, { height: 84, hover })
            )
        )
      )
    ),
    h.aside.class('pane').children(
      Last28(h, view.last28, view.previous28, heart === null),
      h.section.children(
        h.h2('Temps par zone de cœur'),
        h.p.class('sub').children('Les sorties des 28 derniers jours'),
        SegmentedBar(h, {
          key: 'zones',
          props: {
            parts: zoneParts(view.zones),
            format: { kind: 'hours' },
            title: 'Temps par zone de cœur',
          },
        })
      ),
      Records(h, view),
      h.section.children(
        h.h2('Depuis le 1er janvier'),
        h.div
          .class('facts')
          .children(
            h.div(
              h.div.class('label').children('Sorties'),
              h.div.class('value').children(fmt(view.year.runs))
            ),
            h.div(
              h.div.class('label').children('Distance'),
              h.div.class('value').children(`${fmt(view.year.distance_km)} km`)
            ),
            h.div(
              h.div.class('label').children('Temps'),
              h.div.class('value').children(`${fmt(view.year.moving_h)} h`)
            ),
            h.div(
              h.div.class('label').children('Montée'),
              h.div.class('value').children(`${fmt(view.year.ascent_m)} m`)
            )
          )
      )
    ),
    h.div
      .class('runs-end')
      .children(
        h.div.class('card folds').children(WeeksTable(h, weeks), Method(h, heart)),
        h.p
          .class('note runs-all')
          .children(
            h.a.attr('href', AppRoute.Activities.href()).children('Toutes tes séances, une à une')
          )
      )
  )
}

// No run at all yet: nothing to compare, no period to choose. A longest run is one, however long
// ago: a runner back from a break keeps the periods, « Tout » among them
const isEmpty = (view: RunsView) =>
  view.runs.length === 0 && view.year.runs === 0 && view.last28.runs === 0 && view.longest === null

const Empty = (h: H) =>
  h.div
    .class('empty')
    .children(
      h.p(
        'Ton allure, ton cœur et ta distance viendront ici semaine après semaine, dès ta première sortie de course.'
      ),
      h.a.class('cta').attr('href', AppRoute.Garmin.href()).children('Connecter ta montre')
    )

const RunsPageNoDeps = Html.component({
  name: 'RunsPage',
  props: Schema.Struct({ route: AppRoute.subset(['Runs']) }),
  // The week pointed at, the same on every chart
  model: Schema.Struct({ hover: Schema.NullOr(Schema.Finite) }),
  message: RunsMessage,
  queries: {
    runs: { query: GetRuns, args: ({ props }) => ({ span: props.route.search.span }) },
  },
}).make({
  init: () => ({ hover: null }),
  update: ($, { index }) => (index === $.model.hover ? $.model : { hover: index }),
  head: () => [Head.title('Tendances')],
  view: (h, model) => {
    const { span } = h.props.route.search
    const runs = h.queries.runs
    const value = AsyncResult.isSuccess(runs) ? runs.value : null
    const lead = value === null ? null : runsLead(value, sameHeart(value.runs, value.today))
    const empty = value !== null && isEmpty(value)
    return h.main.class('runs').children(
      h.div.class('page-head').children(
        h.div(h.h1('Tendances'), lead !== null && h.p.class('lead').children(unbroken(lead))),
        !empty &&
          h.nav
            .class('periods')
            .attr('aria-label', 'Période')
            .children(
              Arr.map(RUNS_SPANS, (option) =>
                h.a
                  .key(String(option))
                  .attr('href', AppRoute.Runs.href({ search: { span: option } }))
                  .class(option === span && 'on')
                  .attr('aria-current', option === span ? 'page' : undefined)
                  .children(SPAN_LABEL[option])
              )
            )
      ),
      AsyncResult.match(runs, {
        onInitial: () => h.div.class('skeleton').attr('aria-label', 'Chargement…'),
        onFailure: () => h.p.attr('role', 'alert').children('Tes sorties ne se chargent pas.'),
        onSuccess: ({ value: view }) => (isEmpty(view) ? Empty(h) : Sections(h, view, model.hover)),
      })
    )
  },
})

export const RunsPage = RunsPageNoDeps.pipe(Component.provide(GetRuns.layer))
