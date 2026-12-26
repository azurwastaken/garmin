import { Array as Arr, Number as Num, Option, Order, Schema, String as Str } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { fmt, longDay } from '../../format.ts'
import type { WeightDay } from '../../nutrition/trend.ts'
import { arrowKey, FollowPointer, Readout, Tooltip, WatchWidth } from '../charts/shared.ts'

// The weight as a trend (/nutrition): the 7-day mean as the line that speaks, each weigh-in a pale
// dot under it, the plan's corridor faint behind, the target as a dashed line named on it. A
// target far from the weights is said at the edge rather than drawn, so it never flattens them.

const PAD = { top: 24, right: 44, bottom: 28, left: 4 }

// How far past the weights the target is still drawn, in kg
const TARGET_REACH = 4

type Day = Pick<WeightDay, 'day' | 'weight_kg' | 'mean' | 'lo' | 'hi'>

const MONTHS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
]

const known = (value: number | null): value is number => value !== null

// The line through the points that have a value, broken where one has none
const pathOf = (points: ReadonlyArray<{ readonly x: number; readonly y: number | null }>) => {
  let d = ''
  let open = false
  for (const { x, y } of points) {
    if (y === null) {
      open = false
    } else {
      d += `${open ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)} `
      open = true
    }
  }
  return d
}

interface Band {
  readonly x: number
  readonly lo: number
  readonly hi: number
}

// The runs of points that have a band, split where one has none
const runsOf = (points: ReadonlyArray<Band | null>) => {
  const runs: Array<Array<Band>> = [[]]
  for (const point of points) {
    const run = runs.at(-1)
    if (point !== null) {
      run?.push(point)
    } else if (run !== undefined && run.length > 0) {
      runs.push([])
    }
  }
  return runs
}

// Everything the drawing places, from the days and the target: no I/O, so a test reads it
export const weightShape = (
  days: ReadonlyArray<Day>,
  target: number,
  plot: { readonly width: number; readonly height: number }
) => {
  const values = Arr.flatMap(days, (day) => Arr.filter([day.mean, day.weight_kg], known))
  if (!Arr.isArrayNonEmpty(values)) {
    return null
  }
  const lowest = Arr.min(values, Order.Number)
  const highest = Arr.max(values, Order.Number)
  const drawn = Num.between(target, {
    minimum: lowest - TARGET_REACH,
    maximum: highest + TARGET_REACH,
  })
  const lo = Math.floor((drawn ? Math.min(lowest, target) : lowest) - 0.3)
  const hi = Math.ceil((drawn ? Math.max(highest, target) : highest) + 0.3)
  const { width, height } = plot
  const plotW = width - PAD.left - PAD.right
  const plotH = height - PAD.top - PAD.bottom
  const x = (index: number) => PAD.left + (index / Math.max(days.length - 1, 1)) * plotW
  const y = (kg: number) => PAD.top + (1 - (kg - lo) / Math.max(hi - lo, 1)) * plotH
  // The band stays in the plot: what runs past it is past the weights, not worth flattening them
  const inside = (at: number) => Num.clamp(at, { minimum: PAD.top, maximum: PAD.top + plotH })
  const yOf = (kg: number | null) => (kg === null ? null : y(kg))
  const lastIndex = Option.getOrElse(
    Arr.findLastIndex(days, (day) => day.mean !== null),
    () => -1
  )
  const last = days[lastIndex]
  // The corridor, one shape per run of days that have it
  const runs = runsOf(
    Arr.map(days, (day, index) =>
      day.lo === null || day.hi === null
        ? null
        : { x: x(index), lo: inside(y(day.lo)), hi: inside(y(day.hi)) }
    )
  )
  const corridor = Arr.join(
    Arr.flatMap(runs, (run) =>
      run.length < 2
        ? []
        : [
            `${pathOf(Arr.map(run, (p) => ({ x: p.x, y: p.hi })))}${Arr.join(
              Arr.map(Arr.reverse(run), (p) => `L${p.x.toFixed(1)},${p.lo.toFixed(1)}`),
              ' '
            )} Z`,
          ]
    ),
    ' '
  )
  const lastMean = last?.mean ?? null
  const months = Arr.flatMap(days, (day, index) =>
    Str.endsWith('-01')(day.day)
      ? [{ x: x(index), label: MONTHS[Number(Str.slice(5, 7)(day.day)) - 1] ?? '' }]
      : []
  )
  return {
    lo,
    hi,
    top: PAD.top,
    bottom: PAD.top + plotH,
    left: PAD.left,
    right: width - PAD.right,
    line: pathOf(Arr.map(days, (day, index) => ({ x: x(index), y: yOf(day.mean) }))),
    readings: Arr.flatMap(days, (day, index) =>
      day.weight_kg === null ? [] : [{ key: day.day, x: x(index), y: y(day.weight_kg) }]
    ),
    corridor,
    target: drawn ? { y: y(target), kg: target } : { y: null, kg: target },
    last: lastMean === null ? null : { x: x(lastIndex), y: y(lastMean), kg: lastMean },
    // A month's name at its first day, every other one when they would touch
    months: Arr.filter(months, (_, index) => months.length * 56 < plotW || index % 2 === 0),
    x,
    y,
  }
}

const WeightMessage = UiSchema.TaggedEnum({
  ResizedChart: { width: Schema.Finite },
  MovedPointer: { share: Schema.NullOr(Schema.Finite) },
  PressedKey: { index: Schema.Finite },
  BlurredChart: {},
})

const kg = (value: number) => `${fmt(value, 1)}\u00A0kg`

export const WeightChart = Html.component({
  name: 'WeightChart',
  props: Schema.Struct({ days: Json<ReadonlyArray<Day>>(), target: Schema.Finite }),
  model: Schema.Struct({ width: Schema.Finite, hover: Schema.NullOr(Schema.Finite) }),
  message: WeightMessage,
}).make({
  // The server's width, and the browser's until it has measured
  init: () => ({ width: 360, hover: null }),
  update: {
    ResizedChart: ($, { width }) => $.evolve({ width }),
    MovedPointer: ($, { share }) => {
      if (share === null) {
        return $.evolve({ hover: null })
      }
      const plotW = $.model.width - PAD.left - PAD.right
      const ratio = Num.clamp((share * $.model.width - PAD.left) / Math.max(plotW, 1), {
        minimum: 0,
        maximum: 1,
      })
      return $.evolve({ hover: Math.round(ratio * Math.max($.props.days.length - 1, 0)) })
    },
    PressedKey: ($, { index }) => $.evolve({ hover: index }),
    BlurredChart: ($) => $.evolve({ hover: null }),
  },
  view: (h, model) => {
    const { days, target } = h.props
    const width = model.width
    const height = width < 560 ? 240 : 300
    const measure = WatchWidth().pipe(Mount.map((w) => WeightMessage.ResizedChart({ width: w })))
    const shape = weightShape(days, target, { width, height })
    if (shape === null) {
      return h.div
        .class('chart')
        .onMount(measure)
        .children(h.p.class('note muted').children('Pas encore de pesée sur cette période.'))
    }
    const hovered = model.hover === null ? undefined : days[model.hover]
    const hoverX = model.hover === null ? 0 : shape.x(model.hover)
    const line = (cls: string, y: number) =>
      h.line.class(cls).attrs({
        x1: String(shape.left),
        x2: String(shape.right),
        y1: y.toFixed(1),
        y2: y.toFixed(1),
      })
    const tick = (y: number, value: number) =>
      h.svgText
        .class('tick')
        .attrs({ x: String(shape.right + 6), y: (y + 4).toFixed(1) })
        .children(fmt(value))
    return h.div
      .class('chart weight-chart')
      .onMount(measure)
      .children(
        h.svg
          .attrs({
            viewBox: `0 0 ${width} ${height}`,
            role: 'img',
            'aria-label': `Poids, moyenne sur 7 jours${shape.last === null ? '' : ` : ${kg(shape.last.kg)} à la fin`}, ta cible ${kg(target)}. Flèches gauche et droite pour lire les valeurs.`,
            tabindex: '0',
          })
          .on(
            'keydown',
            (pressed) => {
              const index = arrowKey(pressed, days.length, model.hover, days.length - 1)
              return index === undefined ? undefined : WeightMessage.PressedKey({ index })
            },
            { preventDefault: true }
          )
          .on('blur', WeightMessage.BlurredChart())
          .children(
            shape.corridor !== '' && h.path.class('weight-corridor').attrs({ d: shape.corridor }),
            line('gridline', shape.y(shape.hi)),
            line('gridline', shape.y(shape.lo)),
            tick(shape.y(shape.hi), shape.hi),
            tick(shape.y(shape.lo), shape.lo),
            Arr.map(shape.readings, (p) =>
              h.circle
                .key(`w ${p.key}`)
                .class('weight-reading')
                .attrs({
                  cx: p.x.toFixed(1),
                  cy: p.y.toFixed(1),
                  r: '2.5',
                })
            ),
            shape.target.y === null
              ? h.svgText
                  .class('weight-label')
                  .attrs({ x: String(shape.left), y: String(shape.bottom - 6) })
                  .children(`Ta cible, ${kg(target)}, plus bas`)
              : [
                  line('weight-target', shape.target.y),
                  h.svgText
                    .class('weight-label')
                    .attrs({ x: String(shape.left), y: (shape.target.y - 8).toFixed(1) })
                    .children(`${kg(target)}, ta cible`),
                ],
            h.path.class('line weight-line').attrs({ d: shape.line }),
            shape.last !== null &&
              h.circle.class('weight-dot').attrs({
                cx: shape.last.x.toFixed(1),
                cy: shape.last.y.toFixed(1),
                r: '5',
              }),
            Arr.map(shape.months, (month) =>
              h.svgText
                .key(`m ${month.x}`)
                .class('tick')
                .attrs({
                  x: month.x.toFixed(1),
                  y: String(shape.bottom + 20),
                  'text-anchor': 'middle',
                })
                .children(month.label)
            ),
            hovered !== undefined &&
              h.line.class('crosshair').attrs({
                x1: hoverX.toFixed(1),
                x2: hoverX.toFixed(1),
                y1: String(shape.top),
                y2: String(shape.bottom),
              }),
            h.rect
              .class('hit')
              .attrs({ x: '0', y: '0', width: String(width), height: String(height) })
              .onMount(
                FollowPointer().pipe(Mount.map((share) => WeightMessage.MovedPointer({ share })))
              )
          ),
        hovered !== undefined &&
          Tooltip(h, {
            left: (hoverX / width) * 100,
            top: (shape.top / height) * 100,
            children: [
              h.div.class('when').children(longDay(hovered.day)),
              h.div
                .class('r')
                .children(h.b(hovered.mean === null ? '–' : kg(hovered.mean)), h.span('moyenne')),
              hovered.weight_kg !== null &&
                h.div.class('r').children(h.b(kg(hovered.weight_kg)), h.span('pesée')),
            ],
          }),
        Readout(
          h,
          hovered === undefined
            ? ''
            : `${longDay(hovered.day)} : moyenne ${hovered.mean === null ? 'inconnue' : kg(hovered.mean)}${hovered.weight_kg === null ? '' : `, pesée ${kg(hovered.weight_kg)}`}`
        )
      )
  },
})
