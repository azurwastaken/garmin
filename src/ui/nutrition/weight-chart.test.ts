import { Array as Arr, Number as Num, Option, String as Str } from 'effect'
import { describe, expect, test } from 'vitest'

import { weightShape } from './weight-chart.ts'

// Ten days from 30 November, a weigh-in every other day, a band on the last five
const DAYS = Arr.makeBy(10, (index) => ({
  day: index === 0 ? '2026-11-30' : `2026-12-0${index}`,
  weight_kg: index % 2 === 0 ? 72 - index * 0.1 : null,
  mean: 72 - index * 0.1,
  lo: index >= 5 ? 71 - index * 0.2 : null,
  hi: index >= 5 ? 72 - index * 0.1 : null,
}))

const PLOT = { width: 400, height: 240 }

describe('weightShape', () => {
  test('draws a target near the weights, and names the first of the month', () => {
    const shape = weightShape(DAYS, 70, PLOT)
    expect(shape?.target.y).not.toBeNull()
    expect(shape?.lo).toBe(69)
    expect(shape?.readings).toHaveLength(5)
    expect(Arr.map(shape?.months ?? [], (month) => month.label)).toStrictEqual(['déc.'])
    expect(shape?.last?.kg).toBeCloseTo(71.1)
  })

  test('says a far target rather than flatten the weights for it', () => {
    const shape = weightShape(DAYS, 60, PLOT)
    expect(shape?.target.y).toBeNull()
    expect(shape?.lo).toBe(70)
  })

  test('keeps the band inside the plot, one shape for one run', () => {
    const shape = weightShape(DAYS, 70, PLOT)
    const corridor = shape?.corridor ?? ''
    expect(Option.getOrThrow(Str.match(/Z/gu)(corridor))).toHaveLength(1)
    const ys = Arr.map(
      Option.getOrElse(Str.match(/,[0-9.]+/gu)(corridor), () => []),
      (y) => Number(Str.slice(1)(y))
    )
    expect(
      Arr.every(ys, (y) =>
        Num.between(y, { minimum: shape?.top ?? 0, maximum: shape?.bottom ?? 0 })
      )
    ).toBe(true)
  })

  test('draws nothing without a weight', () => {
    expect(
      weightShape(
        [{ day: '2026-12-01', weight_kg: null, mean: null, lo: null, hi: null }],
        70,
        PLOT
      )
    ).toBeNull()
  })
})
