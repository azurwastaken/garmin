import { Array as Arr, Effect, Number as Num, Option, Queue, Stream, String as Str } from 'effect'
import { Mount } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import type { DayView, Moment } from '../../day/day.ts'
import { minuteOf } from '../../days.ts'
import { Glyph } from '../kit/icons.ts'

import {
  arcOf,
  arcsOf,
  BIG,
  HOURS,
  minutesAt,
  pinSize,
  pinsOf,
  pointAt,
  RIM,
  RING,
  sectorOf,
  SIZE,
  spanOf,
  sunOf,
  TICKS,
  WELL,
} from './dial.ts'
import type { Arc, Nights, Stop } from './dial.ts'
import { momentIcon, momentWhen } from './moment-look.ts'

// The day as a clock of 24 hours, noon at the top: its lit part from sunrise to sunset in Paris, the
// night and the sessions as arcs at their hours, every other moment as a pin, and the sun (at night,
// the moon) where now is. A finger, the mouse or the arrow keys go through the moments; the one
// shown is said at the centre, by the caller. Pure: the shapes are dial.ts's.

const HOUR_AT = 173
const SUN_AT = 173

// The finger on the face, as minutes of the day: at the press, then along the drag. A scroll that
// starts on the dial stays a scroll (touch-action: pan-y, home.css): the browser cancels the drag.
export const TurnDial = Mount.makeStream('TurnDial', {}, (node: Element) =>
  Stream.callback<number>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listening = new AbortController()
        const { signal } = listening
        let held = false
        const say = (event: PointerEvent) => {
          const box = node.getBoundingClientRect()
          const minutes = minutesAt(
            ((event.clientX - box.left) / box.width) * SIZE,
            ((event.clientY - box.top) / box.height) * SIZE
          )
          if (minutes !== null) {
            Queue.offerUnsafe(queue, minutes)
          }
        }
        const on = (kind: 'pointerdown' | 'pointermove', heard: (event: PointerEvent) => void) =>
          node.addEventListener(kind, (event) => event instanceof PointerEvent && heard(event), {
            signal,
          })
        on('pointerdown', (event) => {
          held = true
          say(event)
        })
        on('pointermove', (event) => {
          if (held) {
            say(event)
          }
        })
        const release = () => {
          held = false
        }
        globalThis.addEventListener('pointerup', release, { signal })
        globalThis.addEventListener('pointercancel', release, { signal })
        return listening
      }),
      (listening) => Effect.sync(() => listening.abort())
    )
  )
)

const at = (point: { readonly x: number; readonly y: number }) => ({
  cx: String(point.x),
  cy: String(point.y),
})

const Line = <M>(h: Html.H<M>, minutes: number, from: number, to: number) => {
  const [a, b] = [pointAt(minutes, from), pointAt(minutes, to)]
  return h.line.attrs({ x1: `${a.x}`, y1: `${a.y}`, x2: `${b.x}`, y2: `${b.y}` })
}

// The words along an arc: the lower half's are written the other way, so that they stay upright
const ArcShape = <M>(h: Html.H<M>, arc: Arc, shown: boolean, night: boolean) => {
  const middle = (arc.from + spanOf(arc.from, arc.to) / 2) % 1440
  const under = !Num.between(middle, { minimum: 360, maximum: 1080 })
  const id = `dial-${Str.replaceAll(arc.id, /[^a-z0-9]/giu, '-')}`
  return h.g
    .key(`arc ${arc.id}`)
    .class('dial-arc', arc.done && 'done', shown && 'shown')
    .attr('data-place', arc.place)
    .children(
      // The night slept draws itself on the home's arrival (motion.css): a length of 1 to draw by
      h.path.attrs({ d: arcOf(arc.from, arc.to, RING), pathLength: night ? '1' : undefined }),
      arc.label !== '' && [
        h.path.class('dial-words').attrs({
          id,
          d: arcOf(arc.from, arc.to, under ? RING + 5.5 : RING - 5.5, under),
        }),
        h.svgText.children(
          h.textPath
            .attrs({ href: `#${id}`, startOffset: '50%', 'text-anchor': 'middle' })
            .children(arc.label)
        ),
      ]
    )
}

// The one shown is drawn whole, ringed; `order` is its rank in the day, the pins landing one after
// the other on arrival (motion.css)
const PinShape = <M>(
  h: Html.H<M>,
  { moment, at: minutes }: Stop,
  shown: boolean,
  order: number
) => {
  const point = pointAt(minutes, RING)
  const size = shown ? BIG : pinSize(moment)
  return h.g
    .key(`pin ${moment.id}`)
    .class('dial-pin', shown && 'shown')
    .attrs({ 'data-place': moment.place, 'data-state': moment.state })
    .style({ '--order': String(order) })
    .children(
      shown && h.circle.class('dial-halo').attrs({ ...at(point), r: String(BIG + 5) }),
      h.circle.class('dial-dot').attrs({ ...at(point), r: String(size) }),
      size === BIG && Glyph(h, momentIcon(moment), { ...point, size: 17 })
    )
}

// Eight rays round a disc; at night, a crescent. `since`: the wake, which it goes round from on
// the home's arrival (motion.css), as a turn back from now
const Now = <M>(h: Html.H<M>, now: number, day: boolean, since: number | null) => {
  const { x, y } = pointAt(now, SUN_AT)
  return h.g
    .class('dial-now', since !== null && 'travels')
    .style(
      since === null ? {} : { '--since': `${-Num.round((spanOf(since, now) / 1440) * 360, 1)}deg` }
    )
    .children(
      Line(h, now, WELL + 4, SUN_AT - 18),
      h.g.attr('transform', `translate(${x} ${y})`).children(
        day
          ? [
              h.circle.attrs({ cx: '0', cy: '0', r: '8.5' }),
              h.path.attrs({
                d: Arr.join(
                  Arr.makeBy(8, (index) => {
                    const angle = (index * Math.PI) / 4
                    const along = (radius: number) =>
                      `${(radius * Math.cos(angle)).toFixed(1)} ${(radius * Math.sin(angle)).toFixed(1)}`
                    return `M${along(12.5)}L${along(16)}`
                  }),
                  ''
                ),
              }),
            ]
          : h.path.class('dial-moon').attrs({ d: 'M3 -11A11.5 11.5 0 1 0 11 4A9 9 0 0 1 3 -11Z' })
      )
    )
}

// What the slider says: the moment's hour or its state, and its name
export const saidOf = (moment: Moment) => `${momentWhen(moment)}, ${moment.title}`

// The drawing alone, decorative: the slider around it (day-board.ts) and the centre say it
export const DialFace = <M>(
  h: Html.H<M>,
  view: Pick<DayView, 'clock' | 'today'> & Nights,
  stops: ReadonlyArray<Stop>,
  shown: string | null
) => {
  const now = minuteOf(view.clock)
  const sun = sunOf(view.today)
  const arcs = arcsOf(view, stops)
  const pins = pinsOf(stops)
  const slept = Arr.findFirst(arcs, (arc) => arc.id === 'wake').pipe(Option.getOrUndefined)
  // An hour under the sun gives it its place
  const clear = (minutes: number) => Math.min(spanOf(minutes, now), spanOf(now, minutes)) > 38
  return h.svg.attrs({ viewBox: `0 0 ${SIZE} ${SIZE}`, 'aria-hidden': 'true' }).children(
    h.circle.class('dial-face').attrs({ cx: '200', cy: '200', r: String(RIM) }),
    h.path.class('dial-lit').attrs({ d: sectorOf(sun.rise, sun.set, RIM) }),
    Arr.map(TICKS, ({ minutes, size }) =>
      Line(h, minutes, RIM - (size === 'quarter' ? 6 : 10), RIM - 2)
        .key(String(minutes))
        .class(`dial-tick ${size}`)
    ),
    Arr.map(
      HOURS,
      (hour) =>
        clear(hour * 60) &&
        h.svgText
          .key(String(hour))
          .class('dial-hour', hour % 6 === 0 && 'major')
          .attrs({
            x: String(pointAt(hour * 60, HOUR_AT).x),
            y: String(pointAt(hour * 60, HOUR_AT).y),
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
          })
          .children(String(hour))
    ),
    h.circle.class('dial-track').attrs({ cx: '200', cy: '200', r: String(RING) }),
    h.circle.class('dial-well').attrs({ cx: '200', cy: '200', r: String(WELL) }),
    // The night slept, pale, under the arc that draws itself over it
    slept !== undefined &&
      h.path
        .class('dial-night-track')
        .attrs({ d: arcOf(slept.from, slept.to, RING), 'data-place': slept.place }),
    Arr.map(arcs, (arc) => ArcShape(h, arc, arc.id === shown, arc === slept)),
    Now(h, now, Num.between(now, { minimum: sun.rise, maximum: sun.set }), slept?.to ?? null),
    // The one shown last, over its neighbours
    Arr.map(
      [
        ...Arr.filter(pins, ({ moment }) => moment.id !== shown),
        ...Arr.filter(pins, ({ moment }) => moment.id === shown),
      ],
      (pin) => PinShape(h, pin, pin.moment.id === shown, pins.indexOf(pin))
    )
  )
}
