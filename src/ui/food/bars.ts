import { Array as Arr, Option, Order } from 'effect'

import { codeOf } from '../../food/code.ts'
import type { Code } from '../../food/code.ts'

// The bar code of a picture, without I/O: EAN-13 and EAN-8, as GS1 draws them. Read here: what the
// browsers have of their own is in a few of them alone, and not in the iPhone's. A row of the picture
// is cut into dark and light runs, whose widths say the digits; the code is the one two rows say, its
// last digit right.

// How light each pixel is, 0 to 255, row after row
export interface Picture {
  readonly width: number
  readonly height: number
  readonly luma: Uint8Array
}

// A digit is four runs, seven modules in all
type Four = readonly [number, number, number, number]
const MODULES = 7
// Its set L, on the left of the middle; on the right, the same widths dark for light
const L: Arr.NonEmptyReadonlyArray<Four> = [
  [3, 2, 1, 1],
  [2, 2, 2, 1],
  [2, 1, 2, 2],
  [1, 4, 1, 1],
  [1, 1, 3, 2],
  [1, 2, 3, 1],
  [1, 1, 1, 4],
  [1, 3, 1, 2],
  [1, 2, 1, 3],
  [3, 1, 1, 2],
]
// Its other set on the left, each digit from right to left
const G = Arr.map(L, ([a, b, c, d]): Four => [d, c, b, a])
// The first of thirteen digits has no bars: the sets of the six after it say it
// cspell:disable
const FIRST = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
]
// cspell:enable

interface Run {
  readonly dark: boolean
  readonly from: number
  readonly to: number
}
const widthOf = ({ from, to }: Run) => to - from

// Less than this between the lightest and the darkest about a pixel: nothing is printed there
const CONTRAST = 24

// The runs of a row, dark and light in turn: an edge is where it crosses the middle of its extremes,
// `reach` pixels about
const runsOf = (row: Float32Array, reach: number): ReadonlyArray<Run> => {
  const edges: Array<{ readonly x: number; readonly dark: boolean }> = []
  let before = 0
  for (let x = 0; x < row.length; x += 1) {
    let low = 255
    let high = 0
    for (let i = Math.max(0, x - reach); i <= Math.min(row.length - 1, x + reach); i += 1) {
      const value = row[i] ?? 0
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
    const level = (row[x] ?? 0) - (low + high) / 2
    const last = edges.at(-1)
    if (high - low >= CONTRAST && level < 0 !== last?.dark) {
      // Between this pixel and the one before, where the line through both crosses
      edges.push({ x: last === undefined ? 0 : x - level / (level - before), dark: level < 0 })
    }
    before = level
  }
  return Arr.map(edges, ({ x, dark }, at) => ({
    dark,
    from: x,
    to: edges[at + 1]?.x ?? row.length,
  }))
}

// The same row, from right to left
const turned = (runs: ReadonlyArray<Run>) =>
  Arr.map(Arr.reverse(runs), ({ dark, from, to }) => ({ dark, from: -to, to: -from }))

// How far four runs are from a digit's, in modules. Ink spreads, a dark run is wider than drawn and the
// light ones beside it narrower: two runs together, from an edge to the next like it, weigh more than
// one alone, and past most of a module they are another digit's
const offOf = ([a, b, c, d]: Four, [p, q, r, s]: Four) => {
  const unit = (a + b + c + d) / MODULES
  const off = (width: number, modules: number) => Math.abs(width / unit - modules)
  const first = off(a + b, p + q)
  const second = off(b + c, q + r)
  return Math.max(first, second) < 0.8
    ? first + second + 0.35 * (off(a, p) + off(b, q) + off(c, r) + off(d, s))
    : Number.POSITIVE_INFINITY
}

interface Digit {
  readonly set: 'L' | 'G'
  readonly digit: number
  readonly off: number
}
const BY_OFF = Order.mapInput(Order.Number, ({ off }: Digit) => off)

const candidates = (runs: Four, set: 'L' | 'G') =>
  Arr.map(set === 'L' ? L : G, (drawn, digit): Digit => ({ set, digit, off: offOf(runs, drawn) }))

// The digits of one side, four runs each; none when one of them is no digit's
const digitsOf = (widths: ReadonlyArray<number>, hasG: boolean) =>
  Option.all(
    Arr.map(Arr.chunksOf(widths, 4), ([a, b = 0, c = 0, d = 0]) => {
      const runs: Four = [a, b, c, d]
      const all = candidates(runs, 'L')
      const best = Arr.min(hasG ? Arr.appendAll(all, candidates(runs, 'G')) : all, BY_OFF)
      return best.off < 1.7 ? Option.some(best) : Option.none()
    })
  )

const said = (digits: ReadonlyArray<Digit>, of: 'set' | 'digit') =>
  Arr.join(
    Arr.map(digits, (digit) => String(digit[of])),
    ''
  )

// The code drawn from the run `start` on, `half` digits on each side of its middle: three runs of one
// module, the left, five of one module, the right, three again, in a light margin
const codeAt = (runs: ReadonlyArray<Run>, start: number, half: 4 | 6): Option.Option<Code> => {
  const count = 8 * half + 11
  const first = runs[start]
  const last = runs[start + count - 1]
  if (first === undefined || last === undefined || !first.dark) {
    return Option.none()
  }
  const unit = (last.to - first.from) / (2 * half * MODULES + 11)
  const isMargin = (run: Run | undefined) => run === undefined || widthOf(run) >= 2 * unit
  if (!isMargin(runs[start - 1]) || !isMargin(runs[start + count])) {
    return Option.none()
  }
  const part = (from: number, length: number) =>
    Arr.map(Arr.take(Arr.drop(runs, start + from), length), widthOf)
  const side = 4 * half
  const ones = [...part(0, 3), ...part(3 + side, 5), ...part(8 + 2 * side, 3)]
  if (!Arr.every(ones, (width) => width > 0.35 * unit && width < 2 * unit)) {
    return Option.none()
  }
  return Option.flatMap(
    Option.all([digitsOf(part(3, side), half === 6), digitsOf(part(8 + side, side), false)]),
    ([left, right]) => {
      const key = half === 6 ? String(FIRST.indexOf(said(left, 'set'))) : ''
      return codeOf(`${key}${said(left, 'digit')}${said(right, 'digit')}`)
    }
  )
}

// The code a row says, from either end: its edges sought near by, then farther about
const codeOfRow = (row: Float32Array): Option.Option<Code> => {
  for (const reach of [
    Math.max(6, Math.round(row.length / 40)),
    Math.max(12, Math.round(row.length / 14)),
  ]) {
    const runs = runsOf(row, reach)
    for (const line of [runs, turned(runs)]) {
      for (let start = 0; start < line.length; start += 1) {
        const code = Option.orElse(codeAt(line, start, 6), () => codeAt(line, start, 4))
        if (Option.isSome(code)) {
          return code
        }
      }
    }
  }
  return Option.none()
}

// A row, the mean of its line and of those about it
const rowAt = ({ width, height, luma }: Picture, y: number) => {
  const row = new Float32Array(width)
  const lines = Arr.filter([y - 1, y, y + 1], (line) => line >= 0 && line < height)
  for (const line of lines) {
    for (let x = 0; x < width; x += 1) {
      row[x] = (row[x] ?? 0) + (luma[line * width + x] ?? 0) / lines.length
    }
  }
  return row
}

// This many rows are read, from the middle outwards
const ROWS = 41

export const codeIn = (picture: Picture): Code | null => {
  const seen = new Set<Code>()
  const step = Math.max(1, Math.floor(picture.height / (ROWS + 1)))
  for (let i = 0; i < ROWS; i += 1) {
    const aside = Math.ceil(i / 2) * step
    const y = Math.floor(picture.height / 2) + (i % 2 === 0 ? aside : -aside)
    const code = y >= 0 && y < picture.height ? codeOfRow(rowAt(picture, y)) : Option.none()
    if (Option.isSome(code)) {
      if (seen.has(code.value)) {
        return code.value
      }
      seen.add(code.value)
    }
  }
  return null
}
