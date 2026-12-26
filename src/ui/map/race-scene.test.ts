import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  closer,
  followCamera,
  frameOf,
  GLIDE_MS,
  groundOf,
  inwards,
  middle,
  orbitCamera,
  pressed,
  reliefStops,
  touchMovesMap,
  uncrowded,
  wheelMovesMap,
} from './race-scene.ts'
import type { Mode, Motion } from './race-scene.ts'
import type { TrackPoint } from './track.ts'

const COLORS = ['#000001', '#000002', '#000003', '#000004', '#000005']

const altitudesOf = (stops: ReadonlyArray<number | string>) =>
  Arr.filter(stops, (stop) => typeof stop === 'number')

describe('reliefStops', () => {
  test('spreads the colors in order over the course, a quarter of its span past each end', () => {
    expect(reliefStops([33, 29, 50, 41], COLORS)).toStrictEqual([
      23.75,
      '#000001',
      31.625,
      '#000002',
      39.5,
      '#000003',
      47.375,
      '#000004',
      55.25,
      '#000005',
    ])
  })

  test('counts 20 m of relief on a flat course (a 30 m ramp)', () => {
    const altitudes = altitudesOf(reliefStops([35, 35, 35], COLORS))
    expect(altitudes[0]).toBe(20)
    expect(altitudes.at(-1)).toBe(50)
  })

  test('keeps a mountain course whole', () => {
    const altitudes = altitudesOf(reliefStops([1035, 2525, 1800], COLORS))
    expect(altitudes[0]).toBeLessThan(1035)
    expect(altitudes.at(-1)).toBeGreaterThan(2525)
  })

  test('stays finite and ascending around 0 m without altitudes', () => {
    const altitudes = altitudesOf(reliefStops([], COLORS))
    expect(altitudes).toStrictEqual([-15, -7.5, 0, 7.5, 15])
  })

  test('gives one color one stop', () => {
    expect(reliefStops([10, 30], ['#000001'])).toStrictEqual([5, '#000001'])
  })
})

// A course a point every ~11 m, `north` points northward then `east` points eastward
const course = (north: number, east: number): ReadonlyArray<TrackPoint> => [
  ...Array.from({ length: north }, (_, i): TrackPoint => [6.87, 45.92 + i * 1e-4, 1035, i, null]),
  ...Array.from({ length: east }, (_, i): TrackPoint => [
    6.87 + (i + 1) * 1e-4,
    45.92 + (north - 1) * 1e-4,
    1035,
    north + i,
    null,
  ]),
]

describe('followCamera', () => {
  test('stands on the point, looking along the course', () => {
    const camera = followCamera(course(30, 0), 3)
    expect(camera?.center[0]).toBe(6.87)
    expect(camera?.center[1]).toBeCloseTo(45.9203, 9)
    expect(camera?.bearing).toBeCloseTo(0)
  })

  test('keeps the last step’s heading at the finish', () => {
    const track = course(20, 20)
    const camera = followCamera(track, track.length - 1)
    expect(camera?.center).toStrictEqual([track[39]?.[0], track[39]?.[1]])
    expect(camera?.bearing).toBeCloseTo(90, 0)
  })

  test('has no camera past the end or on a course of one point', () => {
    expect(followCamera(course(30, 0), 30)).toBeNull()
    expect(followCamera(course(1, 0), 0)).toBeNull()
  })
})

describe('orbitCamera', () => {
  const from = [6.8, 45.9] as const
  const to = [6.9, 46] as const

  test('starts where the camera is, at its bearing', () => {
    expect(orbitCamera(from, to, -20, 0)).toStrictEqual({ center: [6.8, 45.9], bearing: -20 })
    expect(orbitCamera(from, to, -20, -16).center).toStrictEqual([6.8, 45.9])
  })

  test('glides to the course’s centre, then stays there while it turns', () => {
    const [halfLon, halfLat] = orbitCamera(from, to, -20, GLIDE_MS / 2).center
    expect(halfLon).toBeCloseTo(6.85, 9)
    expect(halfLat).toBeCloseTo(45.95, 9)
    for (const elapsed of [GLIDE_MS, 90_000]) {
      const [lon, lat] = orbitCamera(from, to, -20, elapsed).center
      expect(lon).toBeCloseTo(6.9, 9)
      expect(lat).toBeCloseTo(46, 9)
    }
    expect(orbitCamera(from, to, -20, 90_000).bearing).toBeCloseTo(340, 9)
  })
})

describe('closer', () => {
  const at = { x: 200, y: 150 }
  const room = { left: 20, top: 90, right: 340, bottom: 270 }

  test('brings a course drawn small to the room it has, its middle on the room’s', () => {
    const drawn = frameOf([
      { x: 180, y: 140 },
      { x: 260, y: 170 },
      { x: 200, y: 185 },
    ])
    expect(drawn).toStrictEqual({ left: 180, top: 140, right: 260, bottom: 185 })
    const camera = closer(drawn, room, at)
    // 80 by 45 px in 320 by 180: four times larger
    expect(camera?.zoom).toBe(2)
    const landed = (value: number, from: number, middle: number) => middle + (value - from) * 4
    expect(landed(220, camera?.x ?? 0, at.x)).toBe(180)
    expect(landed(162.5, camera?.y ?? 0, at.y)).toBe(180)
  })

  test('goes no closer than the relief is worth, and not at all when the room is full', () => {
    expect(closer({ left: 200, top: 150, right: 201, bottom: 151 }, room, at)?.zoom).toBe(2)
    expect(closer({ left: 0, top: 80, right: 400, bottom: 280 }, room, at)).toBeNull()
  })
})

describe('inwards', () => {
  test('moves a name near an edge to be whole, and leaves the others', () => {
    expect(inwards({ x: 30, width: 100 }, 360)).toBe(24)
    expect(inwards({ x: 340, width: 100 }, 360)).toBe(-34)
    expect(inwards({ x: 180, width: 100 }, 360)).toBe(0)
  })

  test('leaves a point off the map, and a name wider than the map', () => {
    expect(inwards({ x: -5, width: 100 }, 360)).toBe(0)
    expect(inwards({ x: 30, width: 400 }, 360)).toBe(0)
  })
})

describe('uncrowded', () => {
  const name = (x: number, y: number) => ({ x, y, width: 80, height: 20 })

  test('writes the names that stand apart', () => {
    expect(uncrowded([name(100, 100), name(190, 100), name(100, 130)])).toStrictEqual([
      true,
      true,
      true,
    ])
  })

  test('leaves out the one that would touch a more important one, above or beside it', () => {
    expect(uncrowded([name(100, 100), name(150, 105), name(100, 85)])).toStrictEqual([
      true,
      false,
      false,
    ])
  })

  test('leaves out a name under the map’s controls', () => {
    const controls = { x: 340, y: 200, width: 40, height: 190 }
    expect(uncrowded([name(330, 100), name(100, 100)], [controls])).toStrictEqual([false, true])
  })

  test('writes a name whose only neighbour is left out', () => {
    expect(uncrowded([name(100, 100), name(170, 100), name(240, 100)])).toStrictEqual([
      true,
      false,
      true,
    ])
  })

  test('has nothing to say of no names', () => {
    expect(uncrowded([])).toStrictEqual([])
  })
})

describe('pressed', () => {
  test.for<[Motion, Mode, boolean, Motion | 'step']>([
    ['still', 'flight', false, 'flight'],
    ['still', 'orbit', false, 'orbit'],
    ['flight', 'flight', false, 'still'],
    ['flight', 'orbit', false, 'orbit'],
    ['orbit', 'orbit', false, 'still'],
    ['orbit', 'flight', false, 'flight'],
    ['still', 'flight', true, 'step'],
    ['still', 'orbit', true, 'step'],
    ['flight', 'flight', true, 'still'],
    ['flight', 'orbit', true, 'still'],
    ['orbit', 'orbit', true, 'still'],
    ['orbit', 'flight', true, 'still'],
  ])('%s, %s pressed (reduced: %s) → %s', ([motion, mode, reduced, next]) => {
    expect(pressed(motion, mode, reduced)).toBe(next)
  })
})

describe('middle', () => {
  test('is the centre of a box', () => {
    expect(middle([2, 48, 3, 49])).toStrictEqual([2.5, 48.5])
  })
})

describe('groundOf', () => {
  test('drapes the photos unless the visitor chose the relief', () => {
    expect(groundOf(null, true)).toBe('satellite')
    expect(groundOf('satellite', true)).toBe('satellite')
    expect(groundOf('relief', true)).toBe('relief')
    // A value from another version, or a hand-edited one, is no choice
    expect(groundOf('moon', true)).toBe('satellite')
  })

  test('keeps the relief for a course without photos, whatever was chosen', () => {
    expect(groundOf(null, false)).toBe('relief')
    expect(groundOf('satellite', false)).toBe('relief')
  })
})

describe('which hand on the map stops a flight or an orbit', () => {
  test.for<[boolean, number, boolean]>([
    [false, 1, true],
    [true, 1, false],
    [true, 2, true],
    [true, 3, true],
  ])('a touch (cooperative: %s, %i fingers) moves the map: %s', ([cooperative, touches, moves]) => {
    expect(touchMovesMap(cooperative, touches)).toBe(moves)
  })

  test.for<[boolean, boolean, boolean, boolean]>([
    [false, false, false, true],
    [true, false, false, false],
    [true, true, false, true],
    [true, false, true, true],
  ])(
    'a wheel (cooperative: %s, ctrl: %s, bypass key: %s) moves the map: %s',
    ([cooperative, ctrl, bypassed, moves]) => {
      expect(wheelMovesMap(cooperative, ctrl, bypassed)).toBe(moves)
    }
  )
})
