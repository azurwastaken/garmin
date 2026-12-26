import { Array as Arr, Number as Num, Option, Order, Schema } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { fmt } from '../../format.ts'
import { arrowKey, FollowPointer, WatchWidth } from '../charts/shared.ts'

import type { TrackPoint } from './track.ts'

// A course's profile, staged: the altitude over the distance, its named climbs shaded and numbered
// at their top, its aid stations (a dot) and cutoffs (a diamond) on the ground line, and the
// cursor the page shares with the map. Its own drawing rather than the line chart: the distance
// runs true (a point every 25 m, not evenly spaced labels), and the climbs carry their number.
//
// Props:
//   track     the course, point by point (see TrackPoint)
//   climbs    the named climbs, in their order: { from_km, to_km }; numbered from 1 when `numbered`
//   marks     the aid stations and cutoffs: { km, label, kind }
//   hover     the course point the page's cursor is on, or null
//   numbered  the climbs' numbers drawn (the race page, whose list names them)
//   height    in pixels
//   label     the drawing's name for a screen reader; with `interactive`, it is also one tab stop
//   interactive  the pointer and the arrows move the cursor (the race page); else a still drawing
// Events:
//   Hovered { index }  the course point under the pointer or reached by a key, or null once left

const TrackPointSchema = Schema.Tuple([
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
  Schema.NullOr(Schema.Finite),
])

const RaceProfileProps = Schema.Struct({
  track: Schema.Array(TrackPointSchema),
  climbs: Schema.Array(Schema.Struct({ from_km: Schema.Finite, to_km: Schema.Finite })),
  marks: Schema.Array(
    Schema.Struct({
      km: Schema.Finite,
      label: Schema.String,
      kind: Schema.Literals(['aid', 'cutoff']),
    })
  ),
  hover: Schema.NullOr(Schema.Finite),
  numbered: Schema.Boolean,
  height: Schema.Finite,
  label: Schema.String,
  interactive: Schema.Boolean,
})

type Mark = (typeof RaceProfileProps.Type)['marks'][number]

// The marks' key, once under the drawing, of the kinds the race has only
const MarksKey = <M>(h: Html.H<M>, marks: ReadonlyArray<Mark>) => {
  const aid = Arr.some(marks, (mark) => mark.kind === 'aid')
  const cutoff = Arr.some(marks, (mark) => mark.kind === 'cutoff')
  return (
    (aid || cutoff) &&
    h.p
      .class('legend', 'profile-key')
      .children(
        aid && h.span(h.i.class('key-aid'), 'ravitaillement'),
        cutoff && h.span(h.i.class('key-cutoff'), 'barrière horaire')
      )
  )
}

const RaceProfileMessage = UiSchema.TaggedEnum({
  ResizedProfile: { width: Schema.Finite },
  MovedPointer: { share: Schema.NullOr(Schema.Finite) },
  PressedKey: { index: Schema.Finite },
  BlurredProfile: {},
})

const RaceProfileEvents = UiSchema.TaggedEnum({
  Hovered: { index: Schema.NullOr(Schema.Finite) },
})

// A step of the arrows, in course points: 100 m
const PROFILE_STEP = 4

// The course point nearest a distance (m): the points go up with the distance
export const indexAt = (track: ReadonlyArray<TrackPoint>, metres: number) => {
  let low = 0
  let high = track.length - 1
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if ((track[middle]?.[3] ?? 0) < metres) {
      low = middle
    } else {
      high = middle
    }
  }
  const before = track[low]?.[3] ?? 0
  const after = track[high]?.[3] ?? 0
  return Math.abs(metres - before) <= Math.abs(after - metres) ? low : high
}

// The distance between two km labels: a round step, about one each 72 px
export const kmStep = (km: number, width: number) => {
  const most = Math.max(2, Math.floor(width / 72))
  return Option.getOrElse(
    Arr.findFirst([1, 2, 5, 10, 20, 25, 50, 100], (step) => km / step <= most),
    () => 200
  )
}

const pad = { top: 30, right: 44, bottom: 24, left: 2 }

export const RaceProfile = Html.component({
  name: 'RaceProfile',
  props: RaceProfileProps,
  model: Schema.Struct({ width: Schema.Finite }),
  message: RaceProfileMessage,
  events: RaceProfileEvents,
}).make({
  // The server's width, and the browser's until it has measured
  init: () => ({ width: 358 }),
  update: ($, message) => {
    const { track, hover } = $.props
    const to = (index: number | null) =>
      index === hover ? $.model : $.emit(RaceProfileEvents.Hovered({ index }))
    return RaceProfileMessage.match(message, {
      ResizedProfile: ({ width }) => $.evolve({ width }),
      MovedPointer: ({ share }) => {
        const total = track.at(-1)?.[3] ?? 0
        const plotW = $.model.width - pad.left - pad.right
        if (share === null) {
          return to(null)
        }
        const ratio = Num.clamp((share * $.model.width - pad.left) / plotW, {
          minimum: 0,
          maximum: 1,
        })
        return to(indexAt(track, ratio * total))
      },
      PressedKey: ({ index }) => to(Math.min(track.length - 1, index * PROFILE_STEP)),
      BlurredProfile: () => to(null),
    })
  },
  view: (h, model) => {
    const { track, climbs, marks, hover, numbered, height, label, interactive } = h.props
    const W = model.width
    const plotW = W - pad.left - pad.right
    const measure = WatchWidth().pipe(
      Mount.map((width) => RaceProfileMessage.ResizedProfile({ width }))
    )
    const first = track[0]
    const total = track.at(-1)?.[3] ?? 0
    if (first === undefined || total <= 0) {
      return h.div.class('race-profile').onMount(measure)
    }
    const altitudes = Arr.map(track, (point) => point[2])
    const low = Arr.min([first[2], ...altitudes], Order.Number)
    const high = Arr.max([first[2], ...altitudes], Order.Number)
    // A flat course stays flat: at least 8 m drawn a kilometre, so a bridge is no col
    const span = Math.max(high - low, (total / 1000) * 8, 40)
    const floor = low - span * 0.08
    // The height drawn for that span; a flatter course keeps its scale and loses the empty sky
    // The numbered pins stand above the line; without them the drawing starts near its top
    const top = numbered ? pad.top : 12
    const full = height - top - pad.bottom
    const perMetre = full / (span * 1.12)
    const plotH = Num.clamp((high + span * 0.04 - floor) * perMetre, {
      minimum: full * 0.4,
      maximum: full,
    })
    const ceiling = floor + plotH / perMetre
    const H = top + plotH + pad.bottom
    const x = (metres: number) => pad.left + (metres / total) * plotW
    const y = (altitude: number) => top + (1 - (altitude - floor) / (ceiling - floor)) * plotH
    const base = top + plotH
    // One point in four for the drawing (every 100 m), the finish kept
    const drawn = Arr.filter(track, (_, i) => i % PROFILE_STEP === 0 || i === track.length - 1)
    const lineOf = (points: ReadonlyArray<TrackPoint>) =>
      Arr.join(
        Arr.map(
          points,
          (p, i) => `${i === 0 ? 'M' : 'L'}${x(p[3]).toFixed(1)},${y(p[2]).toFixed(1)}`
        ),
        ' '
      )
    const areaOf = (points: ReadonlyArray<TrackPoint>) => {
      const start = points[0]
      const end = points.at(-1)
      return start === undefined || end === undefined
        ? ''
        : `${lineOf(points)} L${x(end[3]).toFixed(1)},${base} L${x(start[3]).toFixed(1)},${base} Z`
    }
    const within = (from: number, to: number) =>
      Arr.filter(track, (p) =>
        Num.between(p[3], { minimum: from * 1000 - 1, maximum: to * 1000 + 1 })
      )
    const step = kmStep(total / 1000, plotW)
    const ticks = Arr.makeBy(Math.floor(total / 1000 / step) + 1, (i) => i * step)
    const hovered = hover === null ? undefined : track[hover]
    // The arrows' last step is the finish, however far past the previous step it is
    const lastIndex = Math.ceil((track.length - 1) / PROFILE_STEP)
    const svg = h.svg.class('race-profile-drawing').attrs({
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-label': interactive ? `${label} : flèches gauche et droite pour le parcourir` : label,
    })
    const keyed = interactive
      ? svg
          .attr('tabindex', '0')
          .on(
            'keydown',
            (pressed) => {
              const index = arrowKey(
                pressed,
                lastIndex + 1,
                hover === null ? null : Math.round(hover / PROFILE_STEP),
                0
              )
              return index === undefined ? undefined : RaceProfileMessage.PressedKey({ index })
            },
            { preventDefault: true }
          )
          .on('blur', RaceProfileMessage.BlurredProfile())
      : svg
    return h.div
      .class('race-profile')
      .onMount(measure)
      .children(
        keyed.children(
          h.line.class('gridline').attrs({
            x1: String(pad.left),
            x2: String(W - pad.right),
            y1: String(y(high)),
            y2: String(y(high)),
          }),
          h.svgText
            .class('tick')
            .attrs({ x: String(W - pad.right + 6), y: String(y(high) + 4) })
            .children(`${fmt(high)} m`),
          h.svgText
            .class('tick')
            .attrs({
              x: String(W - pad.right + 6),
              // The lowest altitude's label, kept clear of the highest's
              y: String(Math.max(y(low), y(high) + 14) + 4),
            })
            .children(`${fmt(low)} m`),
          h.path.class('profile-area').attrs({ d: areaOf(drawn) }),
          Arr.map(climbs, (climb) =>
            h.path
              .key(`climb:${climb.from_km}`)
              .class('profile-climb')
              .attrs({ d: areaOf(within(climb.from_km, climb.to_km)) })
          ),
          h.path.class('profile-line').attrs({ d: lineOf(drawn) }),
          h.line.class('baseline').attrs({
            x1: String(pad.left),
            x2: String(W - pad.right),
            y1: String(base),
            y2: String(base),
          }),
          Arr.map(ticks, (km) =>
            h.svgText
              .key(`km:${km}`)
              .class('tick')
              .attrs({
                x: String(x(km * 1000)),
                y: String(H - 4),
                'text-anchor': km === 0 ? 'start' : 'middle',
              })
              .children(km === 0 ? 'km 0' : fmt(km))
          ),
          Arr.map(marks, (mark) => {
            const at = x(Math.min(total, mark.km * 1000))
            return mark.kind === 'aid'
              ? h.circle
                  .key(`mark:${mark.km}:${mark.label}`)
                  .class('profile-aid')
                  .attrs({ cx: String(at), cy: String(base), r: '4' })
              : h.rect
                  .key(`mark:${mark.km}:${mark.label}`)
                  .class('profile-cutoff')
                  .attrs({
                    x: String(at - 4),
                    y: String(base - 4),
                    width: '8',
                    height: '8',
                    transform: `rotate(45 ${at} ${base})`,
                  })
          }),
          numbered &&
            Arr.map(climbs, (climb, i) => {
              const top = Option.getOrUndefined(
                Arr.head(
                  Arr.sortWith(within(climb.from_km, climb.to_km), (p) => -p[2], Order.Number)
                )
              )
              if (top === undefined) {
                return null
              }
              const cx = Num.clamp(x(top[3]), { minimum: 12, maximum: W - pad.right - 12 })
              const cy = Math.max(12, y(top[2]) - 16)
              return h.g
                .key(`pin:${climb.from_km}`)
                .class('profile-pin')
                .children(
                  h.circle.attrs({ cx: String(cx), cy: String(cy), r: '11' }),
                  h.svgText
                    .attrs({ x: String(cx), y: String(cy + 4), 'text-anchor': 'middle' })
                    .children(String(i + 1))
                )
            }),
          hovered !== undefined &&
            h.g(
              h.line.class('crosshair').attrs({
                x1: String(x(hovered[3])),
                x2: String(x(hovered[3])),
                y1: String(top - 8),
                y2: String(base),
              }),
              h.circle.class('profile-cursor').attrs({
                cx: String(x(hovered[3])),
                cy: String(y(hovered[2])),
                r: '5',
              })
            ),
          interactive &&
            h.rect
              .class('hit')
              .attrs({ x: '0', y: '0', width: String(W), height: String(H) })
              .onMount(
                FollowPointer().pipe(
                  Mount.map((share) => RaceProfileMessage.MovedPointer({ share }))
                )
              )
        ),
        MarksKey(h, marks)
      )
  },
})
