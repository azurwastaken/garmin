import { Schema, Array as Arr, Number as Num, Option, Order, pipe } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { unbroken } from '../../format.ts'

import {
  arrowKey,
  FollowPointer,
  formatValue,
  known,
  labelEvery,
  Readout,
  Tooltip,
  ValueFormat,
  WatchWidth,
} from './shared.ts'

// One measure over evenly spaced points: a 2px line broken where a point has none (or dots, for
// separate events), its last value marked, a crosshair snapping to the nearest point; behind it, a
// band and the readings it smooths, when given; after it, dashed, the points projected.
//
// Props:
//   points        the points, left to right (see LinePoint)
//   color         a CSS color (`var(--series-1)`)
//   format        how a value is written (shared.ts ValueFormat)
//   title         the measure's name: the chart's label, its legend, its tooltip
//   invert?       smaller is better (a pace): up is smaller
//   minSpan?      the least span the axis covers, around the values' middle (a pace's 40 s: a
//                 few seconds of noise then draw flat)
//   dots?         one dot per point instead of a line
//   height?       in pixels, 110 when left out
//   bandLabel?    the band's name (legend, tooltip, table); without it the band is not named, nor
//                 in the legend while the band is too thin to be seen
//   rules?        values the reader holds the line against, each a hairline named at its left
//                 (« comme d'habitude » at 1)
//   readingLabel? the readings' name (legend, tooltip, table); a reading without a value is said
//                 alone (the week not over yet)
//   projectionLabel? the projected points' name (legend, tooltip, table)
//   hover?        the hovered point's index, or null, when the parent holds it (two charts sharing
//                 their crosshair); left out, the chart holds its own
// Events:
//   Hovered { index }  the pointer or the keyboard reached another point, or left (null); a parent
//                      that gives `hover` answers it
//
//   LineChart(h, {
//     key: 'pace',
//     props: { points, color: 'var(--series-1)', format: { kind: 'pace' }, title: 'Allure',
//              invert: true, height: 130, hover: model.minute },
//     onEmit: { Hovered: ({ index }) => PageMessage.HoveredMinute({ index }) },
//   })

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const LinePoint = Schema.Struct({
  key: Schema.String,
  // The tooltip's and the table's name of the point (a day, a minute…)
  label: Schema.String,
  // Its axis label, when shorter than its name
  tick: Schema.optional(Schema.String),
  value: Schema.NullOr(Schema.Finite),
  // A band behind the line (Garmin's HRV baseline), where both are known
  lo: Schema.optional(Schema.NullOr(Schema.Finite)),
  hi: Schema.optional(Schema.NullOr(Schema.Finite)),
  // A reading the line smooths (a weigh-in under its 7-day mean), a hollow dot
  reading: Schema.optional(Schema.NullOr(Schema.Finite)),
  // Where a trend leads rather than a measure: dashed, on from the measure before
  projected: Schema.optional(Schema.Boolean),
})
export type LinePoint = typeof LinePoint.Type

const LineChartProps = Schema.Struct({
  points: Schema.Array(LinePoint),
  color: Schema.String,
  format: ValueFormat,
  title: Schema.String,
  invert: Schema.optional(Schema.Boolean),
  minSpan: Schema.optional(Schema.Finite),
  dots: Schema.optional(Schema.Boolean),
  height: Schema.optional(Schema.Finite),
  bandLabel: Schema.optional(Schema.String),
  readingLabel: Schema.optional(Schema.String),
  projectionLabel: Schema.optional(Schema.String),
  hover: Schema.optional(Schema.NullOr(Schema.Finite)),
  // The points the axis names, by their index: one in n, back from the last, without it
  marks: Schema.optional(Schema.Array(Schema.Finite)),
  rules: Schema.optional(
    Schema.Array(Schema.Struct({ value: Schema.Finite, label: Schema.String }))
  ),
})

const LineChartMessage = UiSchema.TaggedEnum({
  ResizedChart: { width: Schema.Finite },
  // The point nearest to the pointer
  MovedPointer: { index: Schema.Finite },
  LeftPointer: {},
  // The point an arrow key, Home or End leads to
  PressedKey: { index: Schema.Finite },
  BlurredChart: {},
})

export const LineChartEvents = UiSchema.TaggedEnum({
  Hovered: { index: Schema.NullOr(Schema.Finite) },
})

type Scale = (value: number) => number

// The line, broken where a point has no value; a point alone between two gaps is a dot, its line of
// no length seen by its round ends
export const linePath = (values: ReadonlyArray<number | null>, x: Scale, y: Scale) => {
  const drawn = (index: number) => (values[index] ?? null) !== null
  let d = ''
  for (const [index, value] of values.entries()) {
    if (value !== null) {
      const alone = !drawn(index - 1) && !drawn(index + 1)
      d += `${drawn(index - 1) ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)} ${alone ? 'h0 ' : ''}`
    }
  }
  return d
}

// The projection, dashed: from the measure just before its first point, then point to point
export const projectionPath = (
  points: ReadonlyArray<Pick<LinePoint, 'value' | 'projected'>>,
  x: Scale,
  y: Scale
) => {
  let d = ''
  for (const [index, { value, projected }] of points.entries()) {
    if (projected === true && value !== null) {
      const at = `${x(index).toFixed(1)},${y(value).toFixed(1)}`
      const before = points[index - 1]
      const from = before?.value ?? null
      if (from === null) {
        d += `M${at} `
      } else if (before?.projected === true) {
        d += `L${at} `
      } else {
        d += `M${x(index - 1).toFixed(1)},${y(from).toFixed(1)} L${at} `
      }
    }
  }
  return d
}

// The band: one closed shape per run of points that have it
export const bandAreas = (
  points: ReadonlyArray<Pick<LinePoint, 'lo' | 'hi'>>,
  x: Scale,
  y: Scale
) => {
  const areas: Array<string> = []
  let run: Array<{ readonly index: number; readonly lo: number; readonly hi: number }> = []
  const flush = () => {
    if (run.length > 1) {
      const top = Arr.map(run, (p) => `${x(p.index).toFixed(1)},${y(p.hi).toFixed(1)}`)
      const bottom = pipe(
        run,
        Arr.reverse,
        Arr.map((p) => `${x(p.index).toFixed(1)},${y(p.lo).toFixed(1)}`)
      )
      areas.push(`M${Arr.join(top, ' L')} L${Arr.join(bottom, ' L')} Z`)
    }
    run = []
  }
  for (const [index, { lo, hi }] of points.entries()) {
    if (known(lo) && known(hi)) {
      run.push({ index, lo, hi })
    } else {
      flush()
    }
  }
  flush()
  return areas
}

// The values' range, widened around its middle to the least span when it is narrower
export const axisOf = (lo: number, hi: number, minSpan = 0) => {
  if (hi - lo >= minSpan) {
    return { lo, hi }
  }
  const middle = (lo + hi) / 2
  return { lo: middle - minSpan / 2, hi: middle + minSpan / 2 }
}

// A band under 3px at its widest is not seen: its name stays out of the legend
const SEEN_BAND = 3
export const bandSeen = (points: ReadonlyArray<Pick<LinePoint, 'lo' | 'hi'>>, y: Scale): boolean =>
  Arr.some(points, (p) => known(p.lo) && known(p.hi) && Math.abs(y(p.hi) - y(p.lo)) >= SEEN_BAND)

// The point nearest to the pointer, given as a share of the chart's width: the hit area spans the
// whole chart, the points only the plot between its paddings
export const pointAt = (
  share: number,
  plot: { readonly width: number; readonly left: number; readonly plotW: number },
  count: number
) => {
  const ratio =
    plot.plotW > 0
      ? Num.clamp((share * plot.width - plot.left) / plot.plotW, { minimum: 0, maximum: 1 })
      : 0
  return Math.round(ratio * Math.max(count - 1, 0))
}

const bandOf = (format: ValueFormat, p: LinePoint) =>
  known(p.lo) && known(p.hi)
    ? unbroken(`${formatValue(format, p.lo)}–${formatValue(format, p.hi)}`)
    : null

// An axis label at an end of the plot hangs inwards from its point
const anchorOf = (index: number, count: number) => {
  if (index === 0) {
    return 'start'
  }
  return index === count - 1 ? 'end' : 'middle'
}

type Props = typeof LineChartProps.Type
type Rules = Props['rules']

// The values the line is held against: hairlines under it, then their names over it, on a halo of
// the card so that they read where the line crosses them
const ruleValues = (rules: Rules) => Arr.map(rules ?? [], (rule) => rule.value)
const ruleLines = <Message>(h: Html.H<Message>, rules: Rules, y: Scale, from: number, to: number) =>
  Arr.map(rules ?? [], (rule) =>
    h.line
      .key(`rule:${rule.value}`)
      .class('rule')
      .attrs({
        x1: String(from),
        x2: String(to),
        y1: String(y(rule.value)),
        y2: String(y(rule.value)),
      })
  )
const ruleLabels = <Message>(h: Html.H<Message>, rules: Rules, y: Scale, at: number) =>
  Arr.map(rules ?? [], (rule) =>
    h.svgText
      .key(`rule-label:${rule.value}`)
      .class('tick rule-label')
      .attrs({ x: String(at), y: String(y(rule.value) - 4) })
      .children(rule.label)
  )

// What the marks are, when the line is not alone: the projection, the band and the readings that
// are drawn
const Legend = <Message>(
  h: Html.H<Message>,
  props: Props,
  shown: { readonly band: boolean; readonly readings: boolean; readonly projection: boolean }
) =>
  (shown.band || shown.readings || shown.projection) &&
  h.div
    .class('legend')
    .attr('aria-hidden', 'true')
    .children(
      h.span(h.i.class('line').style({ background: props.color }), props.title),
      shown.projection &&
        h.span(h.i.class('line dashed').style({ color: props.color }), props.projectionLabel),
      shown.band && h.span(h.i.class('band').style({ '--band': props.color }), props.bandLabel),
      shown.readings &&
        h.span(
          h.i.class('dot hollow').style({ boxShadow: `inset 0 0 0 2.5px ${props.color}` }),
          props.readingLabel
        )
    )

// A point's name: the projection's for a projected point, when it is named
const nameOf = (props: Props, p: LinePoint) =>
  p.projected === true && props.projectionLabel !== undefined ? props.projectionLabel : props.title

// A reading where the line has no value: said alone, not beside a value it lacks
const readingAlone = (props: Props, p: LinePoint) =>
  p.value === null && props.readingLabel !== undefined && known(p.reading)

// The hovered point in its tooltip: when, its value, then its reading and its band when named
const tooltipRows = <Message>(h: Html.H<Message>, props: Props, hovered: LinePoint) => {
  const { color, format, readingLabel, bandLabel } = props
  return [
    h.div.class('when').children(hovered.label),
    !readingAlone(props, hovered) &&
      h.div
        .class('r')
        .children(
          h.i.class('key').style({ background: color }),
          h.b(hovered.value === null ? '–' : formatValue(format, hovered.value)),
          h.span(nameOf(props, hovered))
        ),
    readingLabel !== undefined &&
      known(hovered.reading) &&
      h.div
        .class('r')
        .children(
          h.i.class('key').style({ background: color }),
          h.b(formatValue(format, hovered.reading)),
          h.span(readingLabel)
        ),
    bandLabel !== undefined &&
      bandOf(format, hovered) !== null &&
      h.div
        .class('r')
        .children(
          h.i.class('key band').style({ background: color }),
          h.b(bandOf(format, hovered)),
          h.span(bandLabel)
        ),
  ]
}

const valueSaid = (props: Props, p: LinePoint) => {
  if (p.value === null) {
    return readingAlone(props, p) ? null : 'pas de donnée'
  }
  const named = p.projected === true && props.projectionLabel !== undefined
  return `${formatValue(props.format, p.value)}${named ? ` (${nameOf(props, p)})` : ''}`
}

// The same in one sentence, for the readout
const readoutOf = (props: Props, hovered: LinePoint) => {
  const { format, readingLabel, bandLabel } = props
  const parts = Arr.filter(
    [
      valueSaid(props, hovered),
      readingLabel !== undefined && known(hovered.reading)
        ? `${readingLabel} ${formatValue(format, hovered.reading)}`
        : null,
      bandLabel !== undefined && bandOf(format, hovered) !== null
        ? `${bandLabel} ${bandOf(format, hovered)}`
        : null,
    ],
    (part) => part !== null
  )
  return `${hovered.label} : ${Arr.join(parts, ', ')}`
}

// The values as a table. Built again only when the data changes, not at each hovered point.
const Table = <Message>(
  h: Html.H<Message>,
  points: ReadonlyArray<LinePoint>,
  format: ValueFormat,
  title: string,
  readingLabel: string | undefined,
  bandLabel: string | undefined,
  projectionLabel: string | undefined
) =>
  h.details
    .class('table-view')
    .children(
      h.summary('Tableau'),
      h.table(
        (readingLabel !== undefined || bandLabel !== undefined) &&
          h.thead(
            h.tr(
              h.th(h.span.class('sr-only').children('Quand')),
              h.th.class('num').children(title),
              readingLabel !== undefined && h.th.class('num').children(readingLabel),
              bandLabel !== undefined && h.th.class('num').children(bandLabel)
            )
          ),
        h.tbody(
          Arr.map(points, (p) =>
            h.tr
              .key(p.key)
              .children(
                h.td(
                  p.label,
                  p.projected === true &&
                    projectionLabel !== undefined &&
                    h.small.class('muted').children(` · ${projectionLabel}`)
                ),
                h.td
                  .class('num')
                  .children(p.value === null ? '–' : unbroken(formatValue(format, p.value))),
                readingLabel !== undefined &&
                  h.td
                    .class('num')
                    .children(known(p.reading) ? unbroken(formatValue(format, p.reading)) : '–'),
                bandLabel !== undefined && h.td.class('num').children(bandOf(format, p) ?? '–')
              )
          )
        )
      )
    )

export const LineChart = Html.component({
  name: 'LineChart',
  props: LineChartProps,
  model: Schema.Struct({ hover: Schema.NullOr(Schema.Finite), width: Schema.Finite }),
  message: LineChartMessage,
  events: LineChartEvents,
}).make({
  // The server's width, and the browser's until it has measured
  init: () => ({ hover: null, width: 320 }),
  update: ($, message) => {
    // The parent hears of each change, whether it holds the hovered point or not
    const hoverTo = (index: number | null) => {
      const shown = $.props.hover === undefined ? $.model.hover : $.props.hover
      return index === shown && index === $.model.hover
        ? $.model
        : $.evolve({ hover: index }).emit(LineChartEvents.Hovered({ index }))
    }
    return LineChartMessage.match(message, {
      ResizedChart: ({ width }) => $.evolve({ width }),
      MovedPointer: ({ index }) => hoverTo(index),
      LeftPointer: () => hoverTo(null),
      PressedKey: ({ index }) => hoverTo(index),
      BlurredChart: () => hoverTo(null),
    })
  },
  view: (h, model) => {
    const { points, color, format, title, bandLabel, readingLabel, projectionLabel, marks } =
      h.props
    const invert = h.props.invert ?? false
    const dots = h.props.dots ?? false
    const hover = h.props.hover === undefined ? model.hover : h.props.hover
    const write = (value: number) => formatValue(format, value)
    const W = model.width
    const H = h.props.height ?? 110
    const pad = { top: 10, right: 44, bottom: 18, left: 6 }
    const plotW = W - pad.left - pad.right
    const plotH = H - pad.top - pad.bottom
    const measure = WatchWidth().pipe(
      Mount.map((width) => LineChartMessage.ResizedChart({ width }))
    )
    const values = Arr.flatMap(points, (p) =>
      Arr.filter([p.value, p.reading], (value) => known(value))
    )
    if (!Arr.isArrayNonEmpty(values)) {
      return h.div
        .class('chart')
        .onMount(measure)
        .children(h.p.class('note muted').children('Pas encore de données.'))
    }
    const bands = Arr.flatMap(points, (p) => (known(p.lo) && known(p.hi) ? [p.lo, p.hi] : []))
    // The axis's two named values: the values' own, or the least span around them
    const { lo, hi } = axisOf(
      Arr.min(values, Order.Number),
      Arr.max(values, Order.Number),
      h.props.minSpan
    )
    const ruled = ruleValues(h.props.rules)
    const domainLo = Math.min(lo, ...bands, ...ruled)
    const domainHi = Math.max(hi, ...bands, ...ruled)
    // All the values the same: the line runs at mid-height
    const span = domainHi > domainLo ? domainHi - domainLo : 1
    const min = domainLo - span * 0.12
    const max = domainHi + span * 0.12
    const x = (index: number) =>
      pad.left + (points.length <= 1 ? plotW / 2 : (index / (points.length - 1)) * plotW)
    const y = (value: number) => {
      const ratio = (value - min) / (max - min)
      return pad.top + (invert ? ratio : 1 - ratio) * plotH
    }
    const areas = bandAreas(points, x, y)
    const dashed = projectionPath(points, x, y)
    // The last measure: a projection after it is not one
    const lastIndex = Option.getOrElse(
      Arr.findLastIndex(points, (p) => p.value !== null && p.projected !== true),
      () => -1
    )
    const last = points[lastIndex]
    const hovered = hover === null ? undefined : points[hover]
    const showBand = bandLabel !== undefined && areas.length > 0 && bandSeen(points, y)
    const showReadings = readingLabel !== undefined && Arr.some(points, (p) => known(p.reading))
    const showProjection = projectionLabel !== undefined && dashed !== ''
    const every = labelEvery(points.length, Math.max(2, Math.floor(plotW / 90)))
    const marked = (index: number) =>
      marks === undefined ? (points.length - 1 - index) % every === 0 : Arr.contains(marks, index)
    const gridline = (value: number) =>
      h.line.class('gridline').attrs({
        x1: String(pad.left),
        x2: String(W - pad.right),
        y1: String(y(value)),
        y2: String(y(value)),
      })
    const dot = (index: number, value: number, r: number) =>
      h.circle.attrs({
        cx: String(x(index)),
        cy: String(y(value)),
        r: String(r),
        fill: color,
        stroke: 'var(--surface)',
        'stroke-width': '2',
      })

    return h.div
      .class('chart')
      .onMount(measure)
      .children(
        Legend(h, h.props, { band: showBand, readings: showReadings, projection: showProjection }),
        h.svg
          .attrs({
            viewBox: `0 0 ${W} ${H}`,
            role: 'img',
            'aria-label': `${title} : flèches gauche et droite pour lire les valeurs`,
            tabindex: '0',
          })
          .on(
            'keydown',
            (pressed) => {
              const index = arrowKey(pressed, points.length, hover, lastIndex)
              return index === undefined ? undefined : LineChartMessage.PressedKey({ index })
            },
            { preventDefault: true }
          )
          .on('blur', LineChartMessage.BlurredChart())
          .children(
            // Its tint is the sheet's, stronger on a dark ground
            Arr.map(areas, (area) =>
              h.path
                .key(`area:${area}`)
                .class('band-area')
                .attr('d', area)
                .style({ '--band': color })
            ),
            ruleLines(h, h.props.rules, y, pad.left, W - pad.right),
            gridline(hi),
            gridline(lo),
            h.svgText
              .class('tick')
              .attrs({ x: String(W - pad.right + 4), y: String(y(hi) + 4) })
              .children(write(hi)),
            hi !== lo &&
              h.svgText
                .class('tick')
                .attrs({ x: String(W - pad.right + 4), y: String(y(lo) + 4) })
                .children(write(lo)),
            Arr.map(
              points,
              (p, index) =>
                known(p.reading) &&
                h.circle.key(`reading:${p.key}`).attrs({
                  cx: String(x(index)),
                  cy: String(y(p.reading)),
                  r: '3',
                  fill: 'var(--surface)',
                  stroke: color,
                  'stroke-width': '1.5',
                })
            ),
            dots
              ? Arr.map(
                  points,
                  (p, index) => p.value !== null && dot(index, p.value, 4).key(`dot:${p.key}`)
                )
              : h.path.class('line', 'main').attrs({
                  d: linePath(
                    Arr.map(points, (p) => (p.projected === true ? null : p.value)),
                    x,
                    y
                  ),
                  stroke: color,
                }),
            !dots &&
              dashed !== '' &&
              h.path.class('line').attrs({ d: dashed, stroke: color, 'stroke-dasharray': '5 5' }),
            !dots &&
              last !== undefined &&
              last.value !== null &&
              dot(lastIndex, last.value, 4).class('last'),
            ruleLabels(h, h.props.rules, y, pad.left + 4),
            Arr.map(
              points,
              (p, index) =>
                marked(index) &&
                h.svgText
                  .key(`tick:${p.key}`)
                  .class('tick')
                  .attrs({
                    x: String(x(index)),
                    y: String(H - 4),
                    'text-anchor': anchorOf(index, points.length),
                  })
                  .children(p.tick ?? p.label)
            ),
            hovered !== undefined &&
              hover !== null &&
              h.g(
                h.line.class('crosshair').attrs({
                  x1: String(x(hover)),
                  x2: String(x(hover)),
                  y1: String(pad.top),
                  y2: String(pad.top + plotH),
                }),
                hovered.value !== null && dot(hover, hovered.value, 5)
              ),
            h.rect
              .class('hit')
              .attrs({ x: '0', y: '0', width: String(W), height: String(H) })
              .onMount(
                FollowPointer().pipe(
                  Mount.map((share) =>
                    share === null
                      ? LineChartMessage.LeftPointer()
                      : LineChartMessage.MovedPointer({
                          index: pointAt(share, { width: W, left: pad.left, plotW }, points.length),
                        })
                  )
                )
              )
          ),
        hovered !== undefined &&
          hover !== null &&
          Tooltip(h, {
            left: (x(hover) / W) * 100,
            top: (pad.top / H) * 100,
            children: tooltipRows(h, h.props, hovered),
          }),
        Readout(h, hovered === undefined ? '' : readoutOf(h.props, hovered)),
        h.lazy(Table, points, format, title, readingLabel, bandLabel, projectionLabel)
      )
  },
})
