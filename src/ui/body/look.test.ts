import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Catalog, ScenePalette } from '../../anatomy/catalog.ts'

import {
  clickOf,
  facing,
  hoverOf,
  lookKey,
  lookOf,
  PIN,
  pinAt,
  pointOf,
  SCAN_MS,
  scanHeight,
  screenOf,
  TARGET_ACROSS,
  targetRadius,
  TOUCH_REACH,
  TURN_MS,
  turnAngle,
} from './look.ts'
import type { Hit, PinOnScreen } from './look.ts'

// What the body map's scene decides without three.js, over a made-up catalog and palette

const catalog: Catalog = {
  femur_r: {
    latin: 'Femur',
    english: 'Femur',
    french: 'fémur',
    french_alt: null,
    kind: 'bone',
    side: 'right',
    region: 'thigh',
  },
  vastus_lateralis_r: {
    latin: 'Musculus vastus lateralis',
    english: 'Vastus lateralis (quadriceps)',
    french: 'vaste latéral (quadriceps)',
    french_alt: 'vaste externe',
    kind: 'muscle',
    side: 'right',
    region: 'thigh',
  },
}

const palette: ScenePalette = {
  stage: '#ffffff',
  base: '#111111',
  axis: '#777777',
  highlight: '#008080',
  pain: { low: '#00aa00', mid: '#aaaa00', high: '#aa0000' },
  worked: { primary: '#0000aa', secondary: '#6666aa' },
  drawing: 'hologram',
}

const state = { catalog, selected: null, hovered: null, heat: {}, palette }

const hit = (name: string, z = 0): Hit => ({ name, point: [0, 1, z] })

describe('a structure’s look', () => {
  test('draws a structure with nothing on it in ink, at its tissue’s strength', () => {
    expect(lookOf('femur_r', state)).toStrictEqual({
      color: '#111111',
      opacity: 0.6,
      fill: 0.04,
      laidOver: false,
    })
    expect(lookOf('vastus_lateralis_r', state)).toStrictEqual({
      color: '#111111',
      opacity: 0.4,
      fill: 0.04,
      laidOver: false,
    })
    // A mesh the catalog does not know
    expect(lookOf('unknown', state).opacity).toBe(0.4)
  })

  test('colours a pain by its level: 0–3, 4–6, 7–10', () => {
    const look = (pain: number) => lookOf('femur_r', { ...state, heat: { femur_r: pain } }).color
    expect(Arr.map([0, 3, 4, 6, 7, 10], (pain) => look(pain))).toStrictEqual([
      '#00aa00',
      '#00aa00',
      '#aaaa00',
      '#aaaa00',
      '#aa0000',
      '#aa0000',
    ])
    expect(lookOf('femur_r', { ...state, heat: { femur_r: 5 } })).toMatchObject({
      opacity: 0.9,
      fill: 0.35,
    })
  })

  test('shows what a session works under the pains, the primary muscles stronger', () => {
    const worked = { femur_r: 'primary', vastus_lateralis_r: 'secondary' } as const
    expect(lookOf('femur_r', { ...state, worked })).toStrictEqual({
      color: '#0000aa',
      opacity: 0.85,
      fill: 0.12,
      laidOver: false,
    })
    expect(lookOf('vastus_lateralis_r', { ...state, worked })).toStrictEqual({
      color: '#6666aa',
      opacity: 0.55,
      fill: 0.12,
      laidOver: false,
    })
    expect(lookOf('femur_r', { ...state, worked, heat: { femur_r: 8 } }).color).toBe('#aa0000')
  })

  test('highlights what is hovered or selected over everything else', () => {
    const highlight = { color: '#008080', opacity: 1, fill: 0.3, laidOver: true }
    const busy = { ...state, heat: { femur_r: 8 }, worked: { femur_r: 'primary' } as const }
    expect(lookOf('femur_r', { ...busy, hovered: 'femur_r' })).toStrictEqual(highlight)
    expect(lookOf('femur_r', { ...busy, selected: 'femur_r' })).toStrictEqual(highlight)
  })

  test('never reads an inherited key as a pain or a role', () => {
    expect(lookOf('constructor', state)).toStrictEqual({
      color: '#111111',
      opacity: 0.4,
      fill: 0.04,
      laidOver: false,
    })
  })

  test('keys a material by its whole look', () => {
    const look = { color: '#111111', opacity: 0.6, fill: 0.04, laidOver: false }
    expect(lookKey(look)).toBe('#111111|0.6|0.04|added')
    expect(lookKey({ ...look, laidOver: true })).toBe('#111111|0.6|0.04|over')
    expect(lookKey(lookOf('femur_r', state))).not.toBe(lookKey(lookOf('vastus_lateralis_r', state)))
  })

  test('lays what hurts or is pointed at over the hologram’s light, which adds up', () => {
    expect(lookOf('femur_r', state).laidOver).toBe(false)
    const worked = { femur_r: 'primary', vastus_lateralis_r: 'secondary' } as const
    expect(lookOf('femur_r', { ...state, worked }).laidOver).toBe(false)
    expect(lookOf('vastus_lateralis_r', { ...state, worked }).laidOver).toBe(false)
    for (const pain of [2, 5, 8]) {
      expect(lookOf('femur_r', { ...state, heat: { femur_r: pain } }).laidOver).toBe(true)
    }
    expect(lookOf('femur_r', { ...state, hovered: 'femur_r' }).laidOver).toBe(true)
    expect(lookOf('femur_r', { ...state, selected: 'femur_r' }).laidOver).toBe(true)
  })

  test('knows what is laid over by what it is, not by its colour', () => {
    // A sheet that gives a session's muscles the pains' colour
    const same = { ...palette, worked: { primary: '#aa0000', secondary: '#aa0000' } }
    const worked = { femur_r: 'primary' } as const
    expect(lookOf('femur_r', { ...state, palette: same, worked }).laidOver).toBe(false)
  })
})

describe('the hologram’s arrival', () => {
  const model = { bottom: 0.01, top: 1.27 }

  test('goes up from the model’s lowest point to its highest, slow at both ends', () => {
    expect(scanHeight(0, model)).toBe(0.01)
    expect(scanHeight(SCAN_MS / 2, model)).toBeCloseTo(0.64)
    expect(scanHeight(SCAN_MS - 1, model)).toBeCloseTo(1.27, 4)
    const heights = Arr.map([0, 100, 400, 800, 1200, 1500], (at) => scanHeight(at, model) ?? 0)
    expect(Arr.every(Arr.zip(heights, Arr.drop(heights, 1)), ([a, b]) => b > a)).toBe(true)
    // Slow at the start: its first tenth of the time covers less than a tenth of the height
    expect(scanHeight(SCAN_MS / 10, model) ?? 0).toBeLessThan(0.01 + 0.126)
  })

  test('is over once past the top, and starts at the bottom whatever the clock says', () => {
    expect(scanHeight(SCAN_MS, model)).toBeNull()
    expect(scanHeight(60_000, model)).toBeNull()
    expect(scanHeight(-5, model)).toBe(0.01)
  })
})

describe('a pointer on the model', () => {
  test('rounds a hit point to the millimetre', () => {
    expect(pointOf({ x: 0.123_456, y: 1.000_49, z: -0.0996 })).toStrictEqual([0.123, 1, -0.1])
  })

  test('hovers the nearest structure, a pin in front or not', () => {
    expect(hoverOf([])).toBeNull()
    expect(
      hoverOf([hit(`${PIN}t1`), hit('femur_r', 0.1), hit('vastus_lateralis_r')])
    ).toStrictEqual({
      id: 'femur_r',
      point: [0, 1, 0.1],
    })
    expect(hoverOf([hit(`${PIN}t1`)])).toBeNull()
  })

  test('picks the nearest structure of a click that did not drag', () => {
    const hits = [hit('vastus_lateralis_r', 0.1), hit('femur_r')]
    expect(clickOf(hits, hits, 0)).toStrictEqual({
      tag: 'pick',
      id: 'vastus_lateralis_r',
      point: [0, 1, 0.1],
    })
    expect(clickOf(hits, hits, 4)).toMatchObject({ tag: 'pick' })
    // A drag turns the model
    expect(clickOf(hits, hits, 5)).toBeNull()
    // Pressed off the model, released on it
    expect(clickOf(hits, [], 0)).toBeNull()
  })

  test('gives the click to a pin, even with a structure in front', () => {
    const hits = [hit('femur_r'), hit(`${PIN}2026-12-01T08:00:00.000Z`)]
    expect(clickOf(hits, hits, 0)).toStrictEqual({ tag: 'pin', time: '2026-12-01T08:00:00.000Z' })
    // A pin's click has no drag limit
    expect(clickOf(hits, hits, 40)).toStrictEqual({ tag: 'pin', time: '2026-12-01T08:00:00.000Z' })
    // Only a pin that was pressed is clicked, and it still keeps the structure from being picked
    expect(clickOf(hits, [hit('femur_r')], 0)).toBeNull()
    // Of two pins, the nearest pressed one
    const two = [hit(`${PIN}a`), hit(`${PIN}b`)]
    expect(clickOf(two, [hit(`${PIN}b`)], 0)).toStrictEqual({ tag: 'pin', time: 'b' })
  })

  test('reads a still click on nothing as a miss', () => {
    expect(clickOf([], [], 0)).toStrictEqual({ tag: 'missed' })
    expect(clickOf([], [hit('femur_r')], 2)).toStrictEqual({ tag: 'missed' })
    expect(clickOf([], [], 3)).toBeNull()
  })

  const pin = (name: string, x: number, radius = 9): PinOnScreen => ({
    hit: hit(`${PIN}${name}`),
    x,
    y: 0,
    radius,
  })

  test('draws a target the halo’s size, never fewer pixels across than a pointer needs', () => {
    expect(targetRadius(0.02, 0.0005)).toBe(20)
    expect(targetRadius(0.002, 0.0005)).toBe(TARGET_ACROSS / 2)
  })

  test('gives a pointer the pin whose target holds it, ring and middle', () => {
    const pins = [pin('a', 0), pin('b', 100, 20)]
    expect(pinAt(pins, { x: 0, y: 0 }, false)?.name).toBe(`${PIN}a`)
    expect(pinAt(pins, { x: 9, y: 0 }, false)?.name).toBe(`${PIN}a`)
    expect(pinAt(pins, { x: 6, y: 7 }, false)).toBeNull()
    expect(pinAt(pins, { x: 81, y: 0 }, false)?.name).toBe(`${PIN}b`)
    expect(pinAt([], { x: 0, y: 0 }, true)).toBeNull()
  })

  test('reaches farther around a pin for a finger than for a mouse', () => {
    const pins = [pin('a', 0)]
    expect(pinAt(pins, { x: 0, y: TOUCH_REACH }, false)).toBeNull()
    expect(pinAt(pins, { x: 0, y: TOUCH_REACH }, true)?.name).toBe(`${PIN}a`)
    expect(pinAt(pins, { x: 0, y: TOUCH_REACH + 1 }, true)).toBeNull()
    // A wider target than a finger keeps its own size
    expect(pinAt([pin('a', 0, 30)], { x: 0, y: 28 }, true)?.name).toBe(`${PIN}a`)
  })

  test('gives an overlap to the nearest pin', () => {
    const pins = [pin('a', 0), pin('b', 16)]
    expect(pinAt(pins, { x: 7, y: 0 }, false)?.name).toBe(`${PIN}a`)
    expect(pinAt(pins, { x: 9, y: 0 }, false)?.name).toBe(`${PIN}b`)
    // A finger between two pins: the nearer, not the first
    expect(pinAt(pins, { x: 10, y: 0 }, true)?.name).toBe(`${PIN}b`)
  })

  test('places a label from normalized device coordinates', () => {
    const size = { width: 400, height: 200 }
    expect(screenOf({ x: 0, y: 0 }, size)).toStrictEqual([200, 100])
    expect(screenOf({ x: -1, y: 1 }, size)).toStrictEqual([0, 0])
    expect(screenOf({ x: 1, y: -1 }, size)).toStrictEqual([400, 200])
  })
})

describe('the turn to a pain opened from the list', () => {
  test('faces a point from its side of the model, none on the vertical axis', () => {
    expect(facing([0, 1, 0.1])).toBe(0)
    expect(facing([0.1, 1, 0])).toBeCloseTo(Math.PI / 2)
    expect(facing([-0.1, 1, 0])).toBeCloseTo(-Math.PI / 2)
    expect(Math.abs(facing([0, 0.2, -0.1]) ?? 0)).toBeCloseTo(Math.PI)
    expect(facing([0.005, 1, 0.005])).toBeNull()
  })

  test('goes the short way round, slow at both ends, and stops once there', () => {
    expect(turnAngle(0, Math.PI / 2, 0)).toBe(0)
    expect(turnAngle(0, Math.PI / 2, TURN_MS / 2)).toBeCloseTo(Math.PI / 4)
    expect(turnAngle(0, Math.PI / 2, TURN_MS)).toBeNull()
    // From just left of the back to just right of it: through the back, not the front
    expect(turnAngle(3, -3, TURN_MS / 2)).toBeCloseTo(Math.PI)
  })
})
