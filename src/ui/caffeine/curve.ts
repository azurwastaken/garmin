import { Array as Arr, Clock, Number as Num, Option, Schema, Stream, String as Str } from 'effect'
import { Mount, Subscription, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { BEDTIME_LEFT_MG } from '../../caffeine/kinetics.ts'
import type { CaffeineToday } from '../../caffeine/kinetics.ts'
import { fmt } from '../../format.ts'
import { arrowKey, FollowPointer, niceMax, Readout, Tooltip, WatchWidth } from '../charts/shared.ts'
import { Glyph } from '../kit/icons.ts'

import { lastCoffee } from './words.ts'

// Today's caffeine in the body until bedtime (/cafe), an estimate: the curve, solid up to now and
// dashed after it, over the threshold that lets one sleep (BEDTIME_LEFT_MG); each coffee a cup on
// the baseline, the last coffee's hour and bedtime marked. The day is drawn from 6 h, or from the
// hour of an earlier coffee.

interface CurvePoint {
  readonly at: string
  readonly clock: string
  readonly mg: number
}

interface Plot {
  readonly width: number
  readonly height: number
}

const PAD = { top: 32, right: 16, bottom: 44, left: 16 }

// The width bedtime's moon and clock take on the axis
const BEDTIME_ROOM = 64

// The hour the drawing starts at
const startOf = (intakes: ReadonlyArray<{ readonly clock: string }>) => {
  const first = intakes[0]?.clock
  return first !== undefined && first < '06:00' ? `${Str.slice(first, 0, 2)}:00` : '06:00'
}

const pathOf = (points: ReadonlyArray<{ readonly x: number; readonly y: number }>) =>
  Arr.join(
    Arr.map(points, (p, index) => `${index === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`),
    ' '
  )

// The points drawn: from the start's hour on
const shownOf = (
  curve: ReadonlyArray<CurvePoint>,
  intakes: ReadonlyArray<{ readonly clock: string }>
) => {
  const start = startOf(intakes)
  return Arr.dropWhile(curve, (p) => p.clock < start)
}

// Everything the drawing places, from the day's figures: no I/O, so a test reads it
export const shapeOf = (input: {
  readonly curve: ReadonlyArray<CurvePoint>
  readonly intakes: ReadonlyArray<{
    readonly time: string
    readonly clock: string
    readonly mg: number
  }>
  // The last coffee's moment, null when no more is advised
  readonly cutoff: { readonly at: string; readonly clock: string } | null
  // Epoch ms, null before the browser has said it
  readonly now: number | null
  readonly plot: Plot
}) => {
  const shown = shownOf(input.curve, input.intakes)
  const first = shown[0]
  const last = shown.at(-1)
  if (first === undefined || last === undefined || shown.length < 2) {
    return null
  }
  const t0 = Date.parse(first.at)
  const t1 = Date.parse(last.at)
  const { width, height } = input.plot
  const plotW = width - PAD.left - PAD.right
  const plotH = height - PAD.top - PAD.bottom
  const top = niceMax(Math.max(BEDTIME_LEFT_MG * 3, ...Arr.map(shown, (p) => p.mg)))
  const x = (t: number) => PAD.left + ((t - t0) / Math.max(t1 - t0, 1)) * plotW
  const y = (mg: number) => PAD.top + (1 - mg / top) * plotH
  const within = (t: number) => Num.between(t, { minimum: t0, maximum: t1 })
  const points = Arr.map(shown, (p) => ({ ...p, x: x(Date.parse(p.at)), y: y(p.mg) }))
  const now = input.now !== null && within(input.now) ? input.now : null
  // The estimate at now, between the two points around it
  const nowPoint = Option.getOrNull(
    Option.map(
      Arr.findFirstIndex(shown, (p) => Date.parse(p.at) >= (now ?? Infinity)),
      (index) => {
        const after = shown[index] ?? last
        const before = shown[Math.max(index - 1, 0)] ?? after
        const span = Date.parse(after.at) - Date.parse(before.at)
        const share = span > 0 ? ((now ?? 0) - Date.parse(before.at)) / span : 0
        const mg = before.mg + (after.mg - before.mg) * share
        return { index, mg, x: x(now ?? 0), y: y(mg) }
      }
    )
  )
  const past =
    nowPoint === null
      ? points
      : [...Arr.take(points, nowPoint.index), { x: nowPoint.x, y: nowPoint.y }]
  const future =
    nowPoint === null ? [] : [{ x: nowPoint.x, y: nowPoint.y }, ...Arr.drop(points, nowPoint.index)]
  const baseline = PAD.top + plotH
  const cutoffAt = input.cutoff === null ? null : Date.parse(input.cutoff.at)
  return {
    points,
    past: pathOf(past),
    future: future.length > 1 ? pathOf(future) : '',
    area: `${pathOf(points)} L${x(t1).toFixed(1)},${baseline} L${x(t0).toFixed(1)},${baseline} Z`,
    baseline,
    top: PAD.top,
    max: top,
    threshold: y(BEDTIME_LEFT_MG),
    // Every third hour on the axis, but where bedtime is written
    hours: Arr.flatMap(points, (p) => {
      const [hour, minute = ''] = Str.split(p.clock, ':')
      return minute === '00' && Number(hour) % 3 === 0 && x(t1) - p.x > BEDTIME_ROOM
        ? [{ x: p.x, label: `${Number(hour)}\u00A0h` }]
        : []
    }),
    cups: Arr.flatMap(input.intakes, (intake) => {
      const t = Date.parse(intake.time)
      return within(t) ? [{ x: x(t), key: intake.time, mg: intake.mg, clock: intake.clock }] : []
    }),
    cutoff:
      input.cutoff !== null && cutoffAt !== null && within(cutoffAt)
        ? { x: x(cutoffAt), clock: input.cutoff.clock }
        : null,
    now: nowPoint,
    bedtime: { x: x(t1), y: y(last.mg), mg: last.mg, clock: last.clock },
  }
}

// The width of a character of a name on the drawing (px), a little over the truth
const LETTER = 7

// The last coffee's line, broken where the name of now crosses it: `name` from its left to its
// right, on its baseline
export const cutoffPath = (
  line: { readonly x: number; readonly from: number; readonly to: number },
  name: { readonly left: number; readonly right: number; readonly y: number } | null
) => {
  const { x, from, to } = line
  const at = `M${x.toFixed(1)},`
  if (name === null || x < name.left || x > name.right) {
    return `${at}${from.toFixed(1)}V${to.toFixed(1)}`
  }
  const [above, below] = [name.y - 16, name.y + 6]
  return `${above > from ? `${at}${from.toFixed(1)}V${above.toFixed(1)} ` : ''}${at}${below.toFixed(1)}V${to.toFixed(1)}`
}

// The point drawn nearest to a share of the drawing's width, of `count` drawn
const nearest = (share: number, width: number, count: number) => {
  const plotW = width - PAD.left - PAD.right
  const ratio = Num.clamp((share * width - PAD.left) / Math.max(plotW, 1), {
    minimum: 0,
    maximum: 1,
  })
  return Math.round(ratio * Math.max(count - 1, 0))
}

const CurveMessage = UiSchema.TaggedEnum({
  ResizedCurve: { width: Schema.Finite },
  Ticked: { now: Schema.Finite },
  MovedPointer: { share: Schema.NullOr(Schema.Finite) },
  PressedKey: { index: Schema.Finite },
  BlurredCurve: {},
})

// The browser's clock, read now and each minute: the server draws no now
const minutes = Stream.tick('1 minute').pipe(
  Stream.mapEffect(() => Clock.currentTimeMillis),
  Stream.map((now) => CurveMessage.Ticked({ now }))
)

const mg = (value: number) => `${fmt(value)}\u00A0mg`

export const CaffeineCurve = Html.component({
  name: 'CaffeineCurve',
  props: Schema.Struct({
    curve: Json<ReadonlyArray<CurvePoint>>(),
    today:
      Json<Pick<CaffeineToday, 'intakes' | 'cutoff' | 'cutoff_passed' | 'one_more' | 'bedtime'>>(),
  }),
  model: Schema.Struct({
    width: Schema.Finite,
    now: Schema.NullOr(Schema.Finite),
    hover: Schema.NullOr(Schema.Finite),
  }),
  message: CurveMessage,
}).make({
  // The server's width, and the browser's until it has measured
  init: () => ({ width: 360, now: null, hover: null }),
  update: {
    ResizedCurve: ($, { width }) => $.evolve({ width }),
    Ticked: ($, { now }) => $.evolve({ now }),
    MovedPointer: ($, { share }) =>
      $.evolve({
        hover:
          share === null
            ? null
            : nearest(share, $.model.width, shownOf($.props.curve, $.props.today.intakes).length),
      }),
    PressedKey: ($, { index }) => $.evolve({ hover: index }),
    BlurredCurve: ($) => $.evolve({ hover: null }),
  },
  subscriptions: () => [Subscription.make('now', minutes)],
  view: (h, model) => {
    const { today } = h.props
    const width = model.width
    const height = width < 560 ? 240 : 260
    const measure = WatchWidth().pipe(Mount.map((w) => CurveMessage.ResizedCurve({ width: w })))
    const shape = shapeOf({
      curve: h.props.curve,
      intakes: today.intakes,
      cutoff: lastCoffee(today),
      now: model.now,
      plot: { width, height },
    })
    if (shape === null) {
      return h.div.class('chart').onMount(measure)
    }
    // The threshold's name under its line when there is room above the baseline
    const labelUnder = shape.baseline - shape.threshold > 24
    const hovered = model.hover === null ? undefined : shape.points[model.hover]
    const text = (cls: string, at: { x: number; y: number }, anchor: string, words: string) =>
      h.svgText
        .class(cls)
        .attrs({ x: at.x.toFixed(1), y: at.y.toFixed(1), 'text-anchor': anchor })
        .children(words)
    // Now's name, right of its point, or left of it near the end
    const nowName = Option.getOrNull(
      Option.map(Option.fromNullishOr(shape.now), ({ x, y, mg: left }) => {
        const words = `maintenant, ${mg(Math.round(left))}`
        const wide = Str.length(words) * LETTER
        const ends = x > width * 0.7
        return {
          words,
          anchor: ends ? 'end' : 'start',
          x: ends ? x - 8 : x + 8,
          y: y - 10,
          left: ends ? x - 8 - wide : x + 8,
          right: ends ? x - 8 : x + 8 + wide,
        }
      })
    )
    // A label near an edge hangs inwards
    const anchorAt = (at: number) => {
      if (at < width * 0.2) {
        return 'start'
      }
      return at > width * 0.8 ? 'end' : 'middle'
    }
    return h.div
      .class('chart cafe-curve')
      .onMount(measure)
      .children(
        h.svg
          .attrs({
            viewBox: `0 0 ${width} ${height}`,
            role: 'img',
            'aria-label': `Caféine estimée dans le corps, de ${shape.points[0]?.clock ?? ''} au coucher (${shape.bedtime.clock}) : ${mg(shape.bedtime.mg)} au coucher, le seuil du sommeil à ${mg(BEDTIME_LEFT_MG)}. Flèches gauche et droite pour lire les valeurs.`,
            tabindex: '0',
          })
          .on(
            'keydown',
            (pressed) => {
              const index = arrowKey(
                pressed,
                shape.points.length,
                model.hover,
                shape.now?.index ?? shape.points.length - 1
              )
              return index === undefined ? undefined : CurveMessage.PressedKey({ index })
            },
            { preventDefault: true }
          )
          .on('blur', CurveMessage.BlurredCurve())
          .children(
            h.path.class('cafe-area').attrs({ d: shape.area }),
            h.line.class('baseline').attrs({
              x1: String(PAD.left),
              x2: String(width - PAD.right),
              y1: String(shape.baseline),
              y2: String(shape.baseline),
            }),
            // The threshold that lets one sleep, named on its line
            h.line.class('cafe-threshold').attrs({
              x1: String(PAD.left),
              x2: String(width - PAD.right),
              y1: shape.threshold.toFixed(1),
              y2: shape.threshold.toFixed(1),
            }),
            text('tick', { x: width - PAD.right, y: shape.top - 8 }, 'end', mg(shape.max)),
            // The last coffee advised
            shape.cutoff !== null && [
              h.path.class('cafe-cutoff').attrs({
                d: cutoffPath(
                  {
                    x: shape.cutoff.x,
                    from: shape.top,
                    // Down to the threshold when its name is written under it
                    to: labelUnder ? shape.threshold : shape.baseline,
                  },
                  nowName
                ),
              }),
              text(
                'cafe-label strong',
                { x: shape.cutoff.x, y: shape.top - 8 },
                anchorAt(shape.cutoff.x),
                `Dernier café ${shape.cutoff.clock}`
              ),
            ],
            h.path.class('line cafe-line').attrs({ d: shape.past }),
            shape.future !== '' && h.path.class('line cafe-line later').attrs({ d: shape.future }),
            // Its name over the lines, its halo masking what crosses it
            text(
              'cafe-label',
              // Under its line when there is room above the baseline, clear of bedtime's dot
              {
                x: shape.bedtime.x - 14,
                y: labelUnder ? shape.threshold + 16 : shape.threshold - 6,
              },
              'end',
              `${mg(BEDTIME_LEFT_MG)}, le seuil pour bien dormir`
            ),
            // Bedtime, and what will be left then
            h.circle.class('cafe-dot').attrs({
              cx: shape.bedtime.x.toFixed(1),
              cy: shape.bedtime.y.toFixed(1),
              r: '4',
            }),
            Glyph(h, 'moon', {
              x: shape.bedtime.x - BEDTIME_ROOM + 20,
              y: shape.baseline + 30,
              size: 14,
            }),
            text(
              'tick',
              { x: shape.bedtime.x, y: shape.baseline + 34 },
              'end',
              shape.bedtime.clock
            ),
            shape.now !== null && [
              h.circle.class('cafe-dot now').attrs({
                cx: shape.now.x.toFixed(1),
                cy: shape.now.y.toFixed(1),
                r: '5',
              }),
              nowName !== null && text('cafe-label', nowName, nowName.anchor, nowName.words),
            ],
            // The hours, under the cups
            Arr.map(shape.hours, (hour) =>
              h.svgText
                .key(`hour ${hour.label}`)
                .class('tick')
                .attrs({
                  x: hour.x.toFixed(1),
                  y: String(shape.baseline + 34),
                  'text-anchor': 'middle',
                })
                .children(hour.label)
            ),
            Arr.map(shape.cups, (cup) =>
              h.g.key(`cup ${cup.key}`).children(
                h.circle.class('cafe-cup').attrs({
                  cx: cup.x.toFixed(1),
                  cy: String(shape.baseline),
                  r: '10',
                }),
                Glyph(h, 'coffee', { x: cup.x, y: shape.baseline, size: 12 })
              )
            ),
            hovered !== undefined &&
              h.line.class('crosshair').attrs({
                x1: hovered.x.toFixed(1),
                x2: hovered.x.toFixed(1),
                y1: String(shape.top),
                y2: String(shape.baseline),
              }),
            h.rect
              .class('hit')
              .attrs({ x: '0', y: '0', width: String(width), height: String(height) })
              .onMount(
                FollowPointer().pipe(Mount.map((share) => CurveMessage.MovedPointer({ share })))
              )
          ),
        hovered !== undefined &&
          Tooltip(h, {
            left: (hovered.x / width) * 100,
            top: (hovered.y / height) * 100,
            children: [
              h.div.class('when').children(hovered.clock),
              h.b(`~${mg(Math.round(hovered.mg))}`),
            ],
          }),
        Readout(
          h,
          hovered === undefined ? '' : `${hovered.clock} : environ ${mg(Math.round(hovered.mg))}`
        )
      )
  },
})
