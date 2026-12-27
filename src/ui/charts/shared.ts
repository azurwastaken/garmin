import {
  Array as Arr,
  DateTime,
  Effect,
  Number as Num,
  Option,
  Queue,
  Schema,
  Stream,
  String as Str,
} from 'effect'
import { Mount } from 'effect/ui'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { clock, duration, fmt, hours, pace } from '../../format.ts'

// What the web pages' charts share. They are plain SVG: thin marks, recessive axes, a hover
// readout, a table view (the values are reachable without the pointer). Colors come from the CSS
// tokens of the theme.
//
// A chart's props are plain data, so a value's format is named instead of being a function:
//
//   { kind: 'number' }                 12, a whole number
//   { kind: 'number', digits: 1 }      12,3
//   { kind: 'number', unit: 'mg' }     120 mg
//   { kind: 'pace' }                   5:12, from seconds per km
//   { kind: 'hours' }                  2 h 05, from seconds
//   { kind: 'duration' }               1:02:05, from seconds
//   { kind: 'clock' }                  23:40, from minutes from noon
//   { kind: 'minuteOfDay' }            13:52, from minutes from midnight
//
// StackedColumns takes its `unit` and `digits` apart. A column is its `key` (a day), its optional
// `label` and `tick` (left out: "Semaine du 3 nov." and "3 nov." from the key) and its `values`,
// one per series, in the series' order.

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
export const ValueFormat = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('number'),
    // Decimals at most, 0 when left out
    digits: Schema.optional(Schema.Finite),
    // Written after the number, a space between
    unit: Schema.optional(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal('pace') }),
  Schema.Struct({ kind: Schema.Literal('hours') }),
  Schema.Struct({ kind: Schema.Literal('duration') }),
  Schema.Struct({ kind: Schema.Literal('clock') }),
  Schema.Struct({ kind: Schema.Literal('minuteOfDay') }),
])
export type ValueFormat = typeof ValueFormat.Type

export const formatValue = (format: ValueFormat, value: number): string => {
  switch (format.kind) {
    case 'number': {
      const text = fmt(value, format.digits ?? 0)
      return format.unit === undefined ? text : `${text} ${format.unit}`
    }
    case 'pace': {
      return pace(value)
    }
    case 'hours': {
      return hours(value)
    }
    case 'duration': {
      return duration(value)
    }
    case 'clock': {
      return clock(value)
    }
    case 'minuteOfDay': {
      return clock(value - 720)
    }
  }
}

// 3 nov., from a day (YYYY-MM-DD)
export const shortDay = (day: string) =>
  Option.match(DateTime.make(`${day}T12:00:00Z`), {
    // What is no day reads as a browser writes such a date
    onNone: () => 'Invalid Date',
    onSome: DateTime.format({ locale: 'fr-FR', day: 'numeric', month: 'short', timeZone: 'UTC' }),
  })

// nov.
export const shortMonth = (day: string) =>
  Option.getOrElse(Arr.last(Str.split(shortDay(day), ' ')), () => '')

// The top of a value axis: the first round number at or above the largest value
export const niceMax = (value: number) => {
  if (value <= 0) {
    return 1
  }
  const step = 10 ** Math.floor(Math.log10(value))
  // Halves stay round: the axis shows 0, max / 2, max
  for (const factor of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) {
    if (factor * step >= value) {
      return factor * step
    }
  }
  return 10 * step
}

// Every n-th label, so that at most `max` of them show
export const labelEvery = (count: number, max: number) => Math.max(1, Math.ceil(count / max))

// The round minutes that mark a session's length, at most six of them: 0, 20, 40, 60, 80
export const minuteMarks = (first: number, last: number): ReadonlyArray<number> => {
  const step = Option.getOrElse(
    Arr.findFirst([1, 2, 5, 10, 15, 20, 30, 60, 120, 180], (minutes) => last / minutes < 6),
    () => 360
  )
  return Arr.filter(
    Arr.makeBy(Math.floor(last / step) + 1, (index) => index * step),
    (minute) => minute >= first
  )
}

// A mark of that axis: « 20 min », « 1 h », « 1 h 20 »
export const minuteMark = (minute: number) => {
  if (minute === 0) {
    return '0'
  }
  const rest = minute % 60
  const hour = `${Math.floor(minute / 60)}\u00A0h`
  if (minute < 60) {
    return `${minute}\u00A0min`
  }
  return rest === 0 ? hour : `${hour}\u00A0${Str.padStart(String(rest), 2, '0')}`
}

export const known = (value: number | null | undefined): value is number =>
  value !== undefined && value !== null

// One tab stop per chart: the left and right arrows step through its marks (the first press lands
// on `start`, the latest mark with data), Home and End jump. The mark a key leads to, or undefined
// when the key is not the chart's: with a modifier, it is the browser's (Alt+← goes back).
export const arrowKey = (
  pressed: Pick<Html.KeyPayload, 'key' | 'alt' | 'meta' | 'ctrl' | 'shift'>,
  count: number,
  hover: number | null,
  start: number
): number | undefined => {
  if (pressed.alt || pressed.meta || pressed.ctrl || pressed.shift || count === 0) {
    return undefined
  }
  const from = hover ?? start
  const to = (index: number) => Num.clamp(index, { minimum: 0, maximum: count - 1 })
  switch (pressed.key) {
    case 'ArrowLeft': {
      return to(hover === null ? start : from - 1)
    }
    case 'ArrowRight': {
      return to(hover === null ? start : from + 1)
    }
    case 'Home': {
      return 0
    }
    case 'End': {
      return count - 1
    }
    default: {
      return undefined
    }
  }
}

// A finger leaves the chart as soon as it lifts: the readout stays until the next tap
export const keptOnTouch =
  <Message>(left: Message) =>
  (pointer: Pick<Html.PointerPayload, 'pointerType'>) =>
    pointer.pointerType === 'touch' ? undefined : left

// The element's width in pixels, at first and each time it changes: the charts draw at their real
// size (text stays 11px). The first is read as the chart mounts: the browser then paints it once,
// at that size, where an observer's answer would come a frame after the fallback width, and the
// page would jump. Never run on the server, where a chart draws at that fallback.
export const WatchWidth = Mount.makeStream('WatchWidth', {}, (node: Element) =>
  Stream.fromIterable(node.clientWidth > 0 ? [node.clientWidth] : []).pipe(
    Stream.concat(
      Stream.callback<number>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const observer = new ResizeObserver(([entry]) => {
              if (entry !== undefined) {
                Queue.offerUnsafe(queue, Math.round(entry.contentRect.width))
              }
            })
            observer.observe(node)
            return observer
          }),
          (observer) => Effect.sync(() => observer.disconnect())
        )
      )
    ),
    Stream.map((width) => Math.max(200, width)),
    Stream.changes
  )
)

// Where the pointer is over the element, as a share of its width (0 at its left edge, 1 at its
// right), and null once a mouse or a pen left it (a finger's readout stays, as with keptOnTouch).
// An element's own pointer events say where the pointer is in the viewport, not in its box.
export const FollowPointer = Mount.makeStream(
  'FollowPointer',
  {},
  (node: Element & GlobalEventHandlers) =>
    Stream.callback<number | null>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const listening = new AbortController()
          const options = { signal: listening.signal }
          const move = (event: PointerEvent) => {
            const box = node.getBoundingClientRect()
            Queue.offerUnsafe(queue, box.width > 0 ? (event.clientX - box.left) / box.width : 0)
          }
          node.addEventListener('pointermove', move, options)
          node.addEventListener('pointerdown', move, options)
          node.addEventListener(
            'pointerleave',
            (event: PointerEvent) => {
              if (event.pointerType !== 'touch') {
                Queue.offerUnsafe(queue, null)
              }
            },
            options
          )
          return listening
        }),
        (listening) => Effect.sync(() => listening.abort())
      )
    )
)

// The hovered mark's values, above it. Kept inside the chart: it moves left by as much of its own
// width as its mark is far into the chart (0 % at the left edge, all of it at the right), so a
// tooltip no wider than its chart never passes either edge. `left` and `top` are percentages of
// the chart's box; the shift is rounded to keep the style short.
export const Tooltip = <Message, Children extends View.Children<Message>>(
  h: Html.H<Message>,
  options: { readonly left: number; readonly top: number; readonly children: Children }
) =>
  h.div
    .class('tooltip')
    .style({
      left: `${options.left}%`,
      top: `${options.top}%`,
      transform: `translate(-${Num.round(options.left, 0)}%, calc(-100% - 10px))`,
    })
    .children(options.children)

// What the hovered or focused mark says, for screen readers (the tooltip is only seen)
export const Readout = <Message>(h: Html.H<Message>, text: string) =>
  h.div.class('sr-only').attr('aria-live', 'polite').children(text)
