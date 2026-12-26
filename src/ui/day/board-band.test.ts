import { Array as Arr } from 'effect'
import { describe, expect, test } from 'vitest'

import type { Moment } from '../../day/day.ts'

import { frameOf, hoursOf, PIN, piecesOf, pinsOnBand, placeOf, stretchesOf } from './board-band.ts'
import { stopsOf } from './dial.ts'

// The band's geometry on a made-up day: a phone's two rows of 12 hours, a desktop's one of 24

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

const COFFEE = moment({ id: 'coffee', clock: '07:20', state: 'done', place: 'meals' })
const RIDE = moment({ id: 'ride', clock: '10:00', minutes: 120, state: 'done', place: 'sport' })
const LUNCH = moment({ id: 'lunch', clock: '12:30', place: 'meals' })
const CALL = moment({ id: 'call', clock: '12:40' })
const BED = moment({ id: 'bed', clock: '00:20', place: 'health' })
const STOPS = stopsOf([COFFEE, RIDE, LUNCH, CALL, BED], [], 14 * 60)
const MORNING = {
  part: 'morning',
  night: { from: '23:10', to: '07:02' },
  tonight: { from: '21:30', to: '06:20' },
} as const

const PHONE = frameOf(358)
const DESK = frameOf(1064)

describe('the band', () => {
  test('folds in two rows of 12 hours under 600 pixels', () => {
    expect(PHONE).toStrictEqual({ rows: 2, per: 720, length: 330, height: 148 })
    expect(DESK).toStrictEqual({ rows: 1, per: 1440, length: 1036, height: 68 })
  })

  test('puts a time on its row, midnight at both ends', () => {
    expect(placeOf(PHONE, 0)).toStrictEqual({ row: 0, x: 14 })
    expect(placeOf(PHONE, 360)).toStrictEqual({ row: 0, x: 179 })
    expect(placeOf(PHONE, 720)).toStrictEqual({ row: 1, x: 14 })
    expect(placeOf(PHONE, 1440)).toStrictEqual({ row: 1, x: 344 })
    expect(placeOf(DESK, 720)).toStrictEqual({ row: 0, x: 532 })
  })

  test('cuts a stretch where a row ends', () => {
    expect(stretchesOf(PHONE, 600, 840)).toStrictEqual([
      { row: 0, x: 289, width: 55 },
      { row: 1, x: 14, width: 55 },
    ])
    expect(stretchesOf(DESK, 600, 840)).toStrictEqual([{ row: 0, x: 445.7, width: 172.7 }])
    expect(stretchesOf(PHONE, 900, 900)).toStrictEqual([])
  })

  test('draws last night from midnight and what lasts at its hour', () => {
    expect(
      Arr.map(piecesOf(DESK, MORNING, STOPS), ({ id, label, x, width, done }) => ({
        id,
        label,
        x,
        width,
        done,
      }))
    ).toStrictEqual([
      { id: 'wake', label: 'Nuit', x: 14, width: 303.6, done: true },
      { id: 'ride', label: 'ride', x: 445.7, width: 86.3, done: true },
    ])
    // A night that started after midnight starts where it started
    const early = { ...MORNING, night: { from: '01:00', to: '07:00' } }
    expect(piecesOf(DESK, early, [])[0]?.x).toBe(57.2)
    expect(piecesOf(DESK, { ...MORNING, night: null }, [])).toStrictEqual([])
  })

  test('adds the night to come in the evening, up to midnight', () => {
    const pieces = piecesOf(DESK, { ...MORNING, part: 'evening' }, [])
    expect(Arr.map(pieces, ({ id, label, done }) => [id, label, done])).toStrictEqual([
      ['wake', 'Nuit', true],
      ['bed', 'Cette nuit', false],
    ])
    const [, bed] = pieces
    expect((bed?.x ?? 0) + (bed?.width ?? 0)).toBeCloseTo(placeOf(DESK, 1440).x)
  })

  test('ends the band with a bedtime past midnight, keeps a done one where it was', () => {
    const [bed] = pinsOnBand(DESK, stopsOf([BED], [], 0), [])
    const [slept] = pinsOnBand(DESK, stopsOf([{ ...BED, state: 'done' }], [], 0), [])
    expect(bed?.x).toBe(placeOf(DESK, 1440).x)
    expect(slept?.x).toBe(placeOf(DESK, 20).x)
  })

  test('sets the pins apart, never past the band, the stretches left to themselves', () => {
    const pieces = piecesOf(PHONE, MORNING, STOPS)
    const pins = pinsOnBand(PHONE, STOPS, pieces)
    expect(Arr.map(pins, ({ moment: { id } }) => id)).toStrictEqual([
      'coffee',
      'lunch',
      'call',
      'bed',
    ])
    const [coffee, lunch, call, bed] = pins
    expect(coffee?.r).toBe(PIN.small)
    // Lunch and the call ten minutes apart: the call is pushed on by two discs and a gap
    expect(lunch?.row).toBe(1)
    expect((call?.x ?? 0) - (lunch?.x ?? 0)).toBeCloseTo(2 * PIN.big + 2)
    expect(bed).toStrictEqual({ moment: BED, r: PIN.big, row: 1, x: 344 })
  })

  test('pulls the last pins back from the end, one after the other', () => {
    const late = [moment({ id: 'a', clock: '23:50' }), moment({ id: 'b', clock: '23:55' })]
    const pins = pinsOnBand(DESK, stopsOf(late, [], 0), [])
    expect(Arr.map(pins, ({ x }) => x)).toStrictEqual([1022, 1050])
  })

  test('writes the hours every three, midnight again at the end', () => {
    const hours = hoursOf(PHONE)
    expect(Arr.map(hours, ({ hour }) => hour)).toStrictEqual([0, 3, 6, 9, 12, 15, 18, 21, 0])
    expect(hours[4]).toStrictEqual({ hour: 12, row: 1, x: 14 })
    expect(hours[8]).toStrictEqual({ hour: 0, row: 1, x: 344 })
  })
})
