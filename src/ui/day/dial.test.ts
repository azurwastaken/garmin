import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Moment } from '../../day/day.ts'

import {
  arcOf,
  arcsOf,
  minutesAt,
  pinsOf,
  pointAt,
  shownOf,
  SIZE,
  spanOf,
  stopsOf,
  sunOf,
  underFinger,
} from './dial.ts'

// The dial's geometry on a made-up day

const moment = (over: Partial<Moment> & Pick<Moment, 'id'>): Moment => ({
  kind: 'thing',
  clock: null,
  state: 'ahead',
  minutes: null,
  sport: null,
  place: 'day',
  title: over.id,
  detail: null,
  href: null,
  tick: null,
  ...over,
})

const WAKE = moment({ id: 'wake', kind: 'wake', clock: '07:10', state: 'done', place: 'health' })
const COFFEE = moment({ id: 'coffee', clock: '07:20', state: 'done', place: 'meals' })
const RIDE = moment({ id: 'ride', clock: '10:00', minutes: 120, state: 'done', place: 'sport' })
const CALL = moment({ id: 'call', clock: '18:30' })
const BED = moment({ id: 'bed', clock: '00:20', place: 'health' })
const RUN = moment({ id: 'run', minutes: 50, state: 'now', place: 'sport' })
const READ = moment({ id: 'read', place: 'ahead' })

// The night that ended, the one to come
const MORNING = {
  part: 'morning',
  night: { from: '23:10', to: '07:10' },
  tonight: { from: '21:30', to: '06:20' },
} as const

const NOW = 14 * 60
const STOPS = stopsOf([WAKE, COFFEE, RIDE, CALL, BED], [RUN, READ], NOW)
const ids = (stops: typeof STOPS) => Arr.map(stops, (stop) => stop.moment.id)

describe('the dial', () => {
  test('puts noon at the top, midnight at the bottom, the morning on the left', () => {
    expect(pointAt(720, 100)).toStrictEqual({ x: 200, y: 100 })
    expect(pointAt(0, 100)).toStrictEqual({ x: 200, y: 300 })
    expect(pointAt(360, 100)).toStrictEqual({ x: 100, y: 200 })
    expect(pointAt(1080, 100)).toStrictEqual({ x: 300, y: 200 })
  })

  test('reads back the time a point is at, none at the very centre', () => {
    for (const minutes of [0, 95, 360, 719, 1080, 1439]) {
      const { x, y } = pointAt(minutes, 140)
      expect(Math.abs((minutesAt(x, y) ?? -10) - minutes)).toBeLessThanOrEqual(1)
    }
    expect(minutesAt(SIZE / 2, SIZE / 2)).toBeNull()
  })

  test('goes past midnight', () => {
    expect(spanOf(23 * 60, 7 * 60)).toBe(480)
    // Under half a turn: the short arc; over: the long one
    expect(arcOf(23 * 60, 7 * 60, 140)).toContain('0 0 1')
    expect(arcOf(20 * 60, 12 * 60, 140)).toContain('0 1 1')
  })

  test('goes through the day in order, what is now at now, a bed past midnight last', () => {
    expect(ids(STOPS)).toStrictEqual(['wake', 'coffee', 'ride', 'run', 'call', 'bed'])
  })

  test('keeps a wake and a run before 05:00 first, at their hour, a bed past midnight last', () => {
    const early = { ...WAKE, clock: '04:30' }
    const run = moment({ id: 'dawn-run', clock: '04:45', state: 'done', place: 'sport' })
    const stops = stopsOf([early, run, CALL, BED], [], NOW)
    expect(ids(stops)).toStrictEqual(['wake', 'dawn-run', 'call', 'bed'])
    const [wake, , call, bed] = pinsOf(stops)
    expect([wake?.at, call?.at, bed?.at]).toStrictEqual([270, 1110, 20])
  })

  test('draws what lasts as an arc, the night first', () => {
    const arcs = arcsOf(MORNING, STOPS)
    expect(Arr.map(arcs, ({ id, from, to, label }) => ({ id, from, to, label }))).toStrictEqual([
      { id: 'wake', from: 1390, to: 430, label: 'Nuit' },
      { id: 'ride', from: 600, to: 720, label: 'ride' },
      // Too short for its name
      { id: 'run', from: NOW, to: NOW + 50, label: '' },
    ])
    expect(arcsOf({ ...MORNING, night: { from: null, to: '07:10' } }, [])).toStrictEqual([])
  })

  test('draws the night to come from the evening on, in the place of the last one', () => {
    const night = { id: 'bed', from: 1290, to: 380, label: 'Cette nuit', done: false }
    for (const part of ['evening', 'night'] as const) {
      expect(arcsOf({ ...MORNING, part }, [])).toStrictEqual([{ ...night, place: 'health' }])
    }
    // Without a plan for it, the last one stays
    const [slept] = arcsOf({ ...MORNING, part: 'evening', tonight: null }, [])
    expect(slept?.id).toBe('wake')
  })

  test('never lays a pin on the one before', () => {
    const pins = pinsOf(STOPS)
    expect(ids(pins)).toStrictEqual(['wake', 'coffee', 'call', 'bed'])
    const [wake, coffee] = pins
    expect(spanOf(wake?.at ?? 0, coffee?.at ?? 0)).toBeGreaterThan(20)
    // The bed past midnight stays there
    expect(pins[3]?.at).toBe(20)
  })

  test('shows what was chosen, else what is now, else what comes, else the last', () => {
    const shown = (stops: typeof STOPS, chosen: string | null) => shownOf(stops, chosen)?.moment.id
    expect(shown(STOPS, 'coffee')).toBe('coffee')
    expect(shown(STOPS, null)).toBe('run')
    expect(shown(STOPS, 'gone')).toBe('run')
    expect(shown(stopsOf([WAKE, CALL], [], NOW), null)).toBe('call')
    expect(shown(stopsOf([WAKE, COFFEE], [], NOW), null)).toBe('coffee')
    expect(shown([], null)).toBeUndefined()
  })

  test('finds what the finger is on: a pin near it, the arc under it, else the nearest pin', () => {
    const arcs = arcsOf(MORNING, STOPS)
    const under = (minutes: number) => underFinger(arcs, pinsOf(STOPS), minutes)
    expect(under(18 * 60 + 40)).toBe('call')
    expect(under(11 * 60)).toBe('ride')
    expect(under(3 * 60)).toBe('wake')
    expect(under(20 * 60)).toBe('call')
    expect(underFinger([], [], 0)).toBeNull()
  })

  // Paris, to five minutes (the almanac's hours)
  test.for([
    { day: '2026-12-21', rise: 8 * 60 + 41, set: 16 * 60 + 56 },
    { day: '2026-06-21', rise: 5 * 60 + 47, set: 21 * 60 + 58 },
    { day: '2026-03-20', rise: 6 * 60 + 55, set: 19 * 60 + 4 },
  ])('knows the sun of $day', ({ day, rise, set }) => {
    const sun = sunOf(day)
    expect(Math.abs(sun.rise - rise)).toBeLessThanOrEqual(5)
    expect(Math.abs(sun.set - set)).toBeLessThanOrEqual(5)
  })
})
