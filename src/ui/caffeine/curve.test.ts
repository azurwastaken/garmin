import { it } from '@effect/vitest'
import { Array as Arr, Effect, String as Str } from 'effect'
import { HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import { instantOf } from '../../caffeine/intake.ts'
import { FollowPointer, WatchWidth } from '../charts/shared.ts'
import { WatchClock } from '../clock.ts'

import { CaffeineCurve, cutoffPath, shapeOf } from './curve.ts'
import { intakeOf, todayOf } from './testing.ts'

// A day of points every hour, Paris taken as UTC for the test: a coffee at 8 h, bed at 23 h
const at = (hour: number, minute = 0) => Date.UTC(2026, 2, 10, hour, minute)
const clockOf = (hour: number) => `${Str.padStart(String(hour), 2, '0')}:00`
const curve = Arr.map(Arr.range(0, 23), (hour) => ({
  at: instantOf(at(hour)),
  clock: clockOf(hour),
  mg: hour < 8 ? 0 : 150 * 0.5 ** ((hour - 8) / 5),
}))
const coffee = { time: instantOf(at(8)), clock: '08:00', mg: 150 }
const plot = { width: 400, height: 240 }
const cutoff = { at: instantOf(at(13, 30)), clock: '13:30' }

describe('shapeOf', () => {
  test('draws from 6 h to bed, the coffee on the baseline, the cut-off marked', () => {
    const shape = shapeOf({ curve, intakes: [coffee], cutoff, now: null, plot })
    expect(shape?.points[0]?.clock).toBe('06:00')
    expect(shape?.bedtime).toMatchObject({ clock: '23:00', x: 384 })
    expect(Arr.map(shape?.cups ?? [], (cup) => cup.mg)).toStrictEqual([150])
    expect(shape?.cutoff?.clock).toBe('13:30')
    // Without the browser's clock, the line is whole
    expect(shape?.now).toBeNull()
    expect(shape?.future).toBe('')
    // The axis leaves bedtime's place free: 21 h is too near 23 h
    expect(Arr.map(shape?.hours ?? [], (hour) => hour.label)).toStrictEqual([
      '6\u00A0h',
      '9\u00A0h',
      '12\u00A0h',
      '15\u00A0h',
      '18\u00A0h',
    ])
  })

  test('starts at the hour of an earlier coffee, and splits the line at now', () => {
    const early = { time: instantOf(at(5, 20)), clock: '05:20', mg: 63 }
    const shape = shapeOf({ curve, intakes: [early, coffee], cutoff, now: at(12, 30), plot })
    expect(shape?.points[0]?.clock).toBe('05:00')
    expect(shape?.cups).toHaveLength(2)
    // Halfway between 12 h and 13 h
    expect(shape?.now?.mg).toBeCloseTo((150 * 0.5 ** 0.8 + 150 * 0.5 ** 1) / 2)
    expect(shape?.future).not.toBe('')
  })

  test('marks no last coffee when no more is advised', () => {
    const shape = shapeOf({ curve, intakes: [coffee], cutoff: null, now: null, plot })
    expect(shape?.cutoff).toBeNull()
  })

  test('draws nothing without two points to join', () => {
    expect(shapeOf({ curve: Arr.take(curve, 6), intakes: [], cutoff, now: null, plot })).toBeNull()
  })
})

describe('cutoffPath', () => {
  const line = { x: 200, from: 32, to: 180 }

  test('is a line from the top to the threshold', () => {
    expect(cutoffPath(line, null)).toBe('M200.0,32.0V180.0')
    expect(cutoffPath(line, { left: 40, right: 180, y: 90 })).toBe('M200.0,32.0V180.0')
  })

  test('leaves the name of now whole where it crosses it', () => {
    expect(cutoffPath(line, { left: 120, right: 240, y: 90 })).toBe(
      'M200.0,32.0V74.0 M200.0,96.0V180.0'
    )
    // Up against the top, nothing above the name
    expect(cutoffPath(line, { left: 120, right: 240, y: 44 })).toBe('M200.0,50.0V180.0')
  })
})

describe('CaffeineCurve', () => {
  const coffees = [intakeOf('08:00', 'filter', 150)]

  it.effect('draws the last coffee at the last one more, and none once it is gone', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(CaffeineCurve, { curve, today: todayOf(coffees) })
      s.expectMount(WatchWidth())
        .expectMount(FollowPointer())
        .expect(Locator.text('maintenant', { exact: false }))
        .toBeAbsent()
        .mounted(WatchClock, at(12, 30))
        .expect(Locator.text('maintenant', { exact: false }))
        .toExist()
        .expect(Locator.text('Dernier café 13:40'))
        .toExist()
        // Past the cut-off of a coffee alone (13:52), no hour at all
        .props({ curve, today: todayOf(coffees, { cutoff_passed: true }) })
        .expect(Locator.text('Dernier café', { exact: false }))
        .toBeAbsent()
    })
  )
})
