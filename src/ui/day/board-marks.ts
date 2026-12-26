import { Array as Arr, Number as Num, Option, Order } from 'effect'
import type { Html } from 'effect/ui/html'

import { present } from '../../numbers.ts'

import type { Band } from './board-words.ts'

// The tiles' small drawings: a line over its usual band, columns with the last one apart. They
// stretch to their tile (the line keeps its width, non-scaling), say nothing to a screen reader
// (the tile's words do) and take the place's colour.

const W = 100
const H = 40
// Room above and below the line, so that its end dot is never cut
const PAD = 4

const scaleOf = (values: ReadonlyArray<number>, band: Band | null) => {
  const all = [...values, ...(band === null ? [] : [band.lo, band.hi])]
  const [lo, hi] = Arr.isArrayNonEmpty(all)
    ? [Arr.min(all, Order.Number), Arr.max(all, Order.Number)]
    : [0, 1]
  const span = hi > lo ? hi - lo : 1
  return (value: number) => Num.round(H - PAD - ((value - lo) / span) * (H - 2 * PAD), 2)
}

// The line through the values present, broken where one is missing; its points as shares of the
// box (0 to 1), for the end dot
export const lineOf = (values: ReadonlyArray<number | null>, band: Band | null) => {
  const y = scaleOf(present(values), band)
  const x = (index: number) =>
    Num.round(values.length <= 1 ? W / 2 : (index / (values.length - 1)) * W, 2)
  const { path } = Arr.reduce(values, { path: '', joined: false }, (acc, value, index) =>
    value === null
      ? { path: acc.path, joined: false }
      : { path: `${acc.path}${acc.joined ? 'L' : 'M'}${x(index)} ${y(value)}`, joined: true }
  )
  const lastIndex = Option.getOrUndefined(Arr.findLastIndex(values, (value) => value !== null))
  const last = lastIndex === undefined ? null : values[lastIndex]
  return {
    path,
    band: band === null ? null : { top: y(band.hi), bottom: y(band.lo) },
    end:
      lastIndex === undefined || last === null || last === undefined
        ? null
        : { left: x(lastIndex) / W, top: y(last) / H },
  }
}

export const Spark = <M>(
  h: Html.H<M>,
  values: ReadonlyArray<number | null>,
  band: Band | null = null
) => {
  const line = lineOf(values, band)
  return (
    line.path !== '' &&
    h.div
      .class('board-spark')
      .attr('aria-hidden', 'true')
      .children(
        h.svg.attrs({ viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' }).children(
          line.band !== null &&
            h.rect.class('board-band').attrs({
              x: '0',
              y: String(line.band.top),
              width: String(W),
              height: String(Math.max(1, line.band.bottom - line.band.top)),
            }),
          h.path.class('board-line').attr('d', line.path)
        ),
        line.end !== null &&
          h.i.style({ left: `${line.end.left * 100}%`, top: `${line.end.top * 100}%` })
      )
  )
}

// Columns from a common floor, the last one apart: this week, not done yet
export const Columns = <M>(h: Html.H<M>, values: ReadonlyArray<number>) => {
  const top = Math.max(1, ...values)
  return h.ol
    .class('board-columns')
    .attr('aria-hidden', 'true')
    .children(
      Arr.map(values, (value, index) =>
        h.li
          .key(String(index))
          .class(index === values.length - 1 && 'last')
          .children(h.i.style({ height: `${Math.max(2, (value / top) * 100)}%` }))
      )
    )
}
