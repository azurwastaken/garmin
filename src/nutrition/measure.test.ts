import { Result, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  ChangeJson,
  EntryJson,
  measurementsView,
  valuesOf,
  withMeasures,
  withoutMeasures,
} from './measure.ts'
import type { Change, Entry } from './measure.ts'

// Made-up measurements: no real health data in the repository

const TODAY = '2026-12-28'
// The hips alone on the 21st, in the file in no order of theirs
const HIPS: Entry = { day: '2026-12-21', hips: 94.5 }
const FIRST: Entry = { day: '2026-12-14', waist: 78, chest: 96.5, hips: 95 }
const LAST: Entry = { day: TODAY, waist: 77, left_arm: 31.2 }
const FILE = [HIPS, FIRST, LAST]

const laid = (day: string, change: Change, current: ReadonlyArray<Entry> | null = FILE) =>
  withMeasures(current, { day, change, today: TODAY })
// The file after a change, read as it is shown: the latest first
const after = (...asked: Parameters<typeof laid>) =>
  measurementsView(Result.getOrThrow(laid(...asked)).next, TODAY).days

describe('a sheet of measurements', () => {
  test.for([
    [15, true],
    [210, true],
    [14.9, false],
    [210.1, false],
    // 77 and 77.5 cm, their comma misplaced or lost
    [7.7, false],
    [775, false],
    [null, true],
  ] as const)('a change to %d cm is taken: %s', ([waist, isTaken]) => {
    expect(Schema.is(ChangeJson)({ waist })).toBe(isTaken)
  })

  test('is of a real day, and holds one measurement at least', () => {
    const isEntry = Schema.is(EntryJson)
    expect(isEntry(LAST)).toBe(true)
    expect(isEntry({ day: TODAY })).toBe(false)
    expect(isEntry({ day: '2026-02-30', waist: 77 })).toBe(false)
    expect(isEntry({ day: TODAY, waist: 775 })).toBe(false)
  })

  test('gives its values in the order they are asked', () => {
    expect(valuesOf({ hips: 95, left_arm: 31.2, waist: 78 })).toStrictEqual([
      { part: 'waist', cm: 78 },
      { part: 'left_arm', cm: 31.2 },
      { part: 'hips', cm: 95 },
    ])
  })
})

describe('a change laid over a day', () => {
  test('keeps what was not touched, and the other days', () => {
    const changed = { ...FIRST, waist: 78.4 }
    expect(Result.getOrThrow(laid(FIRST.day, { waist: 78.4 })).answer).toStrictEqual(changed)
    expect(after(FIRST.day, { waist: 78.4 })).toStrictEqual([LAST, HIPS, changed])
  })

  test('a day never noted is one more, in a file there or not', () => {
    const one = { day: '2026-12-26', waist: 77.5 }
    expect(after(one.day, { waist: 77.5 })).toStrictEqual([LAST, one, HIPS, FIRST])
    expect(after(one.day, { waist: 77.5 }, null)).toStrictEqual([one])
  })

  test('null takes a value away, and the last one its day', () => {
    expect(after(FIRST.day, { hips: null })).toStrictEqual([
      LAST,
      HIPS,
      { day: FIRST.day, waist: 78, chest: 96.5 },
    ])
    expect(Result.getOrThrow(laid(HIPS.day, { hips: null })).answer).toBeNull()
    expect(after(HIPS.day, { hips: null })).toStrictEqual([LAST, FIRST])
    // Of a day without a sheet, nothing is left either
    expect(after('2026-12-26', { hips: null })).toStrictEqual([LAST, HIPS, FIRST])
  })

  test('is kept to a tenth of a centimetre', () => {
    expect(after(HIPS.day, { waist: 77.349 })).toContainEqual({ ...HIPS, waist: 77.3 })
  })

  test('is taken today, and refused on a day to come', () => {
    expect(after(TODAY, { waist: 76.5 })).toStrictEqual([{ ...LAST, waist: 76.5 }, HIPS, FIRST])
    expect(laid('2026-12-29', { waist: 77 })).toStrictEqual(
      Result.fail('Un jour à venir ne se note pas encore.')
    )
  })
})

describe('a sheet erased', () => {
  test('is the one that was shown, whatever the order of its keys; the others stay', () => {
    const shown = { hips: 95, chest: 96.5, waist: 78, day: FIRST.day }
    expect(withoutMeasures(FILE, shown)).toStrictEqual({
      next: [HIPS, LAST],
      answer: { kind: 'erased' },
    })
  })

  test('gone already, it is done', () => {
    const erased = { kind: 'erased' }
    expect(withoutMeasures([HIPS], FIRST)).toStrictEqual({ next: [HIPS], answer: erased })
    expect(withoutMeasures(null, FIRST)).toStrictEqual({ next: [], answer: erased })
  })

  test.for([
    { ...FIRST, waist: 78.4 },
    { day: FIRST.day, waist: 78, chest: 96.5 },
    { ...FIRST, left_arm: 31 },
  ])('changed since, nothing goes, and it is given back as it is: %o', (entry) => {
    const file = [HIPS, entry]
    expect(withoutMeasures(file, FIRST)).toStrictEqual({
      next: file,
      answer: { kind: 'changed', entry },
    })
  })
})

describe('the measurements read', () => {
  test('compare each part with the last time it was taken', () => {
    expect(measurementsView(FILE, TODAY)).toStrictEqual({
      today: TODAY,
      days: [LAST, HIPS, FIRST],
      parts: [
        {
          part: 'waist',
          latest: { day: TODAY, cm: 77 },
          before: { day: FIRST.day, cm: 78, change_cm: -1 },
        },
        { part: 'chest', latest: { day: FIRST.day, cm: 96.5 }, before: null },
        { part: 'left_arm', latest: { day: TODAY, cm: 31.2 }, before: null },
        {
          part: 'hips',
          latest: { day: HIPS.day, cm: 94.5 },
          before: { day: FIRST.day, cm: 95, change_cm: -0.5 },
        },
      ],
    })
  })

  test('the change is a tenth of a centimetre, not what two binary numbers leave', () => {
    const { parts } = measurementsView(
      [
        { day: '2026-12-01', waist: 77.9 },
        { day: TODAY, waist: 78.2 },
      ],
      TODAY
    )
    expect(parts).toMatchObject([{ before: { change_cm: 0.3 } }])
  })

  test('are nothing without a file', () => {
    expect(measurementsView(null, TODAY)).toStrictEqual({ today: TODAY, days: [], parts: [] })
  })
})
