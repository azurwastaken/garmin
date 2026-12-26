import { Array as Arr, Schema } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { DayView } from '../../day/day.ts'
import { minuteOf } from '../../days.ts'
import { WatchWidth } from '../charts/shared.ts'
import { Glyph } from '../kit/icons.ts'

import {
  frameOf,
  hoursOf,
  PIN,
  piecesOf,
  pinsOnBand,
  placeOf,
  ROW,
  stretchesOf,
  trackTop,
} from './board-band.ts'
import type { Frame, Piece, Pin } from './board-band.ts'
import { daySaid } from './board-words.ts'
import { stopsOf, sunOf } from './dial.ts'
import { momentIcon } from './moment-look.ts'

// The day as a band across the board: the dial unrolled, midnight to midnight, the lit hours paler,
// last night and the sessions as stretches of the track, the rest as pins, now a line across. It
// draws at its real width (two rows of 12 hours on a phone); its words are daySaid's.

const BandMessage = UiSchema.TaggedEnum({ Resized: { width: Schema.Finite } })
type H = Html.H<typeof BandMessage.Type>

// Room for a stretch's name
const LABEL_FROM = 56

// The lit part of each row: sunrise to sunset
const Lit = (h: H, frame: Frame, today: string) => {
  const sun = sunOf(today)
  return Arr.map(stretchesOf(frame, sun.rise, sun.set), ({ row, x, width }) =>
    h.rect
      .key(`lit ${row}`)
      .class('band-lit')
      .attrs({
        x: String(x),
        y: String(trackTop(row)),
        width: String(width),
        height: String(ROW.track),
        rx: String(ROW.track / 2),
      })
  )
}

const PieceShape = (h: H, piece: Piece) =>
  h.g
    .key(`piece ${piece.id} ${piece.row}`)
    .class('band-piece', piece.done && 'done')
    .attr('data-place', piece.place)
    .children(
      h.rect.attrs({
        x: String(piece.x),
        y: String(trackTop(piece.row) + 2),
        width: String(Math.max(4, piece.width)),
        height: String(ROW.track - 4),
        rx: String((ROW.track - 4) / 2),
      }),
      piece.width >= LABEL_FROM &&
        piece.label !== '' &&
        h.svgText
          .attrs({
            x: String(piece.x + piece.width / 2),
            y: String(trackTop(piece.row) + ROW.track / 2),
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
          })
          .children(piece.label)
    )

const PinShape = (h: H, pin: Pin) => {
  const y = trackTop(pin.row) + ROW.track / 2
  return h.g
    .key(`pin ${pin.moment.id}`)
    .class('band-pin')
    .attrs({ 'data-place': pin.moment.place, 'data-state': pin.moment.state })
    .children(
      h.circle.attrs({ cx: String(pin.x), cy: String(y), r: String(pin.r) }),
      pin.r === PIN.big && Glyph(h, momentIcon(pin.moment), { x: pin.x, y, size: 15 })
    )
}

// A line across the track, the clock over it
const Now = (h: H, frame: Frame, clock: string) => {
  const { row, x } = placeOf(frame, minuteOf(clock))
  const top = trackTop(row)
  return h.g.class('band-now').children(
    h.line.attrs({
      x1: String(x),
      x2: String(x),
      y1: String(top - 4),
      y2: String(top + ROW.track + 4),
    }),
    h.svgText.attrs({ x: String(x), y: String(top - 9), 'text-anchor': 'middle' }).children(clock)
  )
}

export const DayBand = Html.component({
  name: 'DayBand',
  props: Schema.Struct({
    view: Json<
      Pick<DayView, 'clock' | 'today' | 'part' | 'night' | 'tonight' | 'moments' | 'anytime'>
    >(),
  }),
  model: Schema.Struct({ width: Schema.Finite }),
  message: BandMessage,
}).make({
  // A phone's, until it is measured
  init: () => ({ width: 358 }),
  update: ($, { width }) => (width === $.model.width ? $.model : { width }),
  view: (h, model) => {
    const { view } = h.props
    const frame = frameOf(model.width)
    const stops = stopsOf(view.moments, view.anytime, minuteOf(view.clock))
    const pieces = piecesOf(frame, view, stops)
    const pins = pinsOnBand(frame, stops, pieces)
    return h.figure
      .class('day-band')
      .onMount(WatchWidth().pipe(Mount.map((width) => BandMessage.Resized({ width }))))
      .children(
        h.svg
          .attrs({
            viewBox: `0 0 ${model.width} ${frame.height}`,
            role: 'img',
            'aria-label': daySaid({
              night: view.night,
              moments: Arr.map(stops, ({ moment }) => moment),
            }),
          })
          .children(
            Arr.makeBy(frame.rows, (row) =>
              h.rect
                .key(`track ${row}`)
                .class('band-track')
                .attrs({
                  x: String(placeOf(frame, row * frame.per).x),
                  y: String(trackTop(row)),
                  width: String(frame.length),
                  height: String(ROW.track),
                  rx: String(ROW.track / 2),
                })
            ),
            Lit(h, frame, view.today),
            Arr.map(hoursOf(frame), ({ hour, row, x }, index) =>
              h.svgText
                .key(`hour ${index}`)
                .class('band-hour', hour % 12 === 0 && 'major')
                .attrs({
                  x: String(x),
                  y: String(trackTop(row) + ROW.track + 15),
                  'text-anchor': 'middle',
                })
                .children(String(hour))
            ),
            Arr.map(pieces, (piece) => PieceShape(h, piece)),
            Now(h, frame, view.clock),
            Arr.map(pins, (pin) => PinShape(h, pin))
          )
      )
  },
})
