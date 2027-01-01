import { describe, expect, test } from '@effect/vitest'
import { Array as Arr, Number as Num, Option, Record as Rec, Result, String as Str } from 'effect'

import { codeTyped } from '../../food/code.ts'

import { codeIn } from './bars.ts'
import type { Picture } from './bars.ts'

// The bars are drawn here from GS1's own tables, a module a figure, 1 a dark one: the reader has them
// as widths

const LEFT = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
]
const turned = (bars: string) => Arr.join(Arr.reverse(Str.split(bars, '')), '')
const SETS = {
  L: LEFT,
  R: Arr.map(LEFT, (bars) =>
    Arr.join(
      Arr.map(Str.split(bars, ''), (module) => (module === '1' ? '0' : '1')),
      ''
    )
  ),
}
const G = Arr.map(SETS.R, turned)
// The sets of the six digits after the first, which they say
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

const drawnBy = (sets: string, digits: string) =>
  Arr.join(
    Arr.map(Arr.zip(Str.split(sets, ''), Str.split(digits, '')), ([set, digit]) => {
      const table = set === 'G' ? G : SETS[set === 'R' ? 'R' : 'L']
      return table[Number(digit)] ?? ''
    }),
    ''
  )
// The bars of a code, whether its last digit is right or not
const barsOf = (code: string) => {
  const isLong = code.length === 13
  const digits = isLong ? Str.slice(1)(code) : code
  const half = digits.length / 2
  const sets = isLong ? (FIRST[Number(code[0])] ?? '') : 'LLLL'
  const left = drawnBy(sets, Str.slice(0, half)(digits))
  const right = drawnBy(Str.repeat('R', half), Str.slice(half)(digits))
  return `101${left}01010${right}101`
}

// The light margin a code needs on each side
const QUIET = Str.repeat('0', 9)
const margined = (bars: string) => `${QUIET}${bars}${QUIET}`

interface Look {
  // The pixels of a module
  readonly unit: number
  // How far each pixel is mixed with those beside it
  readonly blur: number
  readonly dark: number
  readonly light: number
}
const PLAIN: Look = { unit: 3, blur: 0, dark: 30, light: 220 }

// A row of bars as a lens gives it: each pixel the mean of what it covers
const rowOf = (bars: string, { unit, blur, dark, light }: Look) => {
  const at = (x: number) => (bars[Math.floor(x / unit)] === '1' ? dark : light)
  const samples = Arr.range(0, 9)
  return Arr.makeBy(Math.floor(bars.length * unit), (x) =>
    Num.round(
      Num.sumAll(Arr.map(samples, (i) => at(x - blur + ((i + 0.5) / 10) * (1 + 2 * blur)))) / 10,
      0
    )
  )
}

// Tall enough that the rows read are further apart than the lines each is the mean of
const HEIGHT = 210
// The rows at these heights, and plain light everywhere else
const picture = (rowAt: (y: number) => ReadonlyArray<number> | null, width: number): Picture => ({
  width,
  height: HEIGHT,
  luma: Uint8Array.from(
    Arr.flatMap(Arr.range(0, HEIGHT - 1), (y) => rowAt(y) ?? Arr.replicate(220, width))
  ),
})
const drawn = (bars: string, look: Partial<Look> = {}) => {
  const row = rowOf(margined(bars), { ...PLAIN, ...look })
  return picture(() => row, row.length)
}

const LONG = '2012345678903'
const SHORT = '20123451'
// Each first digit, and each digit in both halves
const LONGS = Arr.map(Arr.range(0, 9), (first) => {
  const body = `${first}${Arr.join(
    Arr.map(Arr.range(0, 10), (at) => String((first + at * 7) % 10)),
    ''
  )}`
  return Option.getOrThrow(
    Arr.findFirst(
      Arr.map(Arr.range(0, 9), (key) => `${body}${key}`),
      (code) => Result.isSuccess(codeTyped(code))
    )
  )
})

describe('the code in a picture', () => {
  test('reads each digit of thirteen, and eight', () => {
    expect(Arr.map(LONGS, (code) => codeIn(drawn(barsOf(code))))).toStrictEqual(LONGS)
    expect(codeIn(drawn(barsOf(SHORT)))).toBe(SHORT)
  })

  test('reads it upside down, small, out of focus and in the dark', () => {
    const looks = { small: { unit: 1.7 }, blurred: { blur: 1 }, dim: { dark: 40, light: 90 } }
    for (const code of [LONG, SHORT]) {
      const bars = barsOf(code)
      expect(codeIn(drawn(turned(bars)))).toBe(code)
      expect(Rec.map(looks, (look) => codeIn(drawn(bars, look)))).toStrictEqual(
        Rec.map(looks, () => code)
      )
    }
  })

  test('two rows say it, and the same digits', () => {
    const long = rowOf(margined(barsOf(LONG)), PLAIN)
    const other = rowOf(margined(barsOf('2000000000015')), PLAIN)
    const middle = HEIGHT / 2
    const near = (y: number, at: number) => Math.abs(y - at) <= 1
    const one = (y: number) => (near(y, middle) ? long : null)
    expect(codeIn(picture(one, long.length))).toBeNull()
    expect(
      codeIn(picture((y) => one(y) ?? (near(y, middle + 10) ? other : null), long.length))
    ).toBeNull()
    expect(
      codeIn(picture((y) => one(y) ?? (near(y, middle + 10) ? long : null), long.length))
    ).toBe(LONG)
  })

  test('a code whose last digit is not right is none', () => {
    expect(codeIn(drawn(barsOf('2012345678904')))).toBeNull()
    expect(codeIn(drawn(barsOf('20123452')))).toBeNull()
  })

  test('a code without its margins, cut by what is printed beside it, is none', () => {
    const row = rowOf(`1${barsOf(SHORT)}1`, PLAIN)
    expect(codeIn(picture(() => row, row.length))).toBeNull()
  })

  test('stripes and a case’s own code say nothing', () => {
    expect(codeIn(drawn(Str.repeat('10', 60)))).toBeNull()
    // Two digits at a time, wide and narrow (ITF-14, on the cartons)
    // cspell:disable
    const WIDE = [
      'nnwwn',
      'wnnnw',
      'nwnnw',
      'wwnnn',
      'nnwnw',
      'wnwnn',
      'nwwnn',
      'nnnww',
      'wnnwn',
      'nwnwn',
    ]
    // cspell:enable
    const pairs = Arr.map(Arr.chunksOf(Str.split('12012345678903', ''), 2), ([bar, space]) =>
      Arr.join(
        Arr.map(
          Arr.zip(Str.split(WIDE[Number(bar)] ?? '', ''), Str.split(WIDE[Number(space)] ?? '', '')),
          ([dark, light]) => `${dark === 'w' ? '111' : '1'}${light === 'w' ? '000' : '0'}`
        ),
        ''
      )
    )
    expect(codeIn(drawn(`1010${Arr.join(pairs, '')}11101`))).toBeNull()
  })

  test('a page of text says nothing', () => {
    const WIDTH = 340
    const row = (bars: string) =>
      rowOf(Str.slice(0, WIDTH)(Str.padEnd(WIDTH, '0')(margined(bars))), { ...PLAIN, unit: 2 })
    // Twenty rows a picture, each read twice
    const ROWS = 20
    const page = (rows: ReadonlyArray<ReadonlyArray<number>>) =>
      codeIn(picture((y) => rows[Math.floor((y - 3) / 10)] ?? null, 2 * WIDTH))
    const code = row(barsOf(LONG))
    expect(
      Arr.makeBy(ROWS, (at) => page(Arr.makeBy(ROWS, (i) => (i === at ? code : row('')))))
    ).toStrictEqual(Arr.replicate(LONG, ROWS))
    // Runs of any width, dark and light in turn: 400 rows of them
    const next = (seed: number) => (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    const text = (seed: number) => {
      const [, runs] = Arr.mapAccum(Arr.range(0, 119), seed, (from, at) => {
        const to = next(from)
        return [
          to,
          Str.repeat(at % 2 === 0 ? '1' : '0', 1 + (Math.floor(to / 65_536) % 4)),
        ] as const
      })
      return row(Arr.join(runs, ''))
    }
    const pages = Arr.chunksOf(Arr.map(Arr.range(1, 400), text), ROWS)
    expect(Arr.map(pages, page)).toStrictEqual(Arr.replicate(null, 400 / ROWS))
  })

  test('an empty picture says nothing', () => {
    expect(codeIn({ width: 0, height: 0, luma: new Uint8Array() })).toBeNull()
    expect(codeIn(picture(() => null, 300))).toBeNull()
  })
})
