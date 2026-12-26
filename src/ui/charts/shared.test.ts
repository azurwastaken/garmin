import { assert, describe, test } from '@effect/vitest'

import { shortDate } from '../../format.ts'

import {
  arrowKey,
  formatValue,
  keptOnTouch,
  labelEvery,
  minuteMark,
  minuteMarks,
  monthName,
  niceMax,
  shortDay,
} from './shared.ts'

const key = (
  name: string,
  modifiers: { readonly alt?: boolean; readonly shift?: boolean } = {}
) => ({
  key: name,
  alt: modifiers.alt ?? false,
  meta: false,
  ctrl: false,
  shift: modifiers.shift ?? false,
})

describe('formatValue', () => {
  test('writes a number with its decimals and its unit', () => {
    assert.strictEqual(formatValue({ kind: 'number' }, 54.6), '55')
    assert.strictEqual(formatValue({ kind: 'number', digits: 1 }, 71.25), '71,3')
    assert.strictEqual(formatValue({ kind: 'number', unit: 'mg' }, 1250), '1\u202F250 mg')
    assert.strictEqual(formatValue({ kind: 'number', digits: 1, unit: 'kg' }, 70), '70 kg')
  })

  test('writes paces, durations and times of day', () => {
    assert.strictEqual(formatValue({ kind: 'pace' }, 312), '5:12')
    assert.strictEqual(formatValue({ kind: 'pace' }, 0), '–')
    assert.strictEqual(formatValue({ kind: 'hours' }, 7500), '2 h 05')
    assert.strictEqual(formatValue({ kind: 'duration' }, 3725), '1:02:05')
    // Minutes from noon, and minutes from midnight
    assert.strictEqual(formatValue({ kind: 'clock' }, 700), '23:40')
    assert.strictEqual(formatValue({ kind: 'minuteOfDay' }, 832), '13:52')
  })
})

describe('shortDay', () => {
  test('writes a day without its year', () => {
    assert.strictEqual(shortDay('2026-11-03'), '3 nov.')
  })
})

describe('monthName', () => {
  test('takes the month of a day as it is written, in full or short', () => {
    assert.strictEqual(monthName(shortDate, '2026-08-01'), 'août')
    assert.strictEqual(monthName(shortDate, '2026-02-14'), 'février')
    assert.strictEqual(monthName(shortDay, '2026-07-01'), 'juil.')
    assert.strictEqual(monthName(shortDay, '2026-05-20'), 'mai')
  })
})

describe('niceMax', () => {
  test('rounds up to a number whose half is round too', () => {
    assert.strictEqual(niceMax(0), 1)
    assert.strictEqual(niceMax(-3), 1)
    assert.strictEqual(niceMax(7), 8)
    assert.strictEqual(niceMax(16.5), 20)
    assert.strictEqual(niceMax(100), 100)
    assert.strictEqual(niceMax(101), 120)
  })
})

describe('labelEvery', () => {
  test('thins the labels down to the room there is', () => {
    assert.strictEqual(labelEvery(5, 8), 1)
    assert.strictEqual(labelEvery(30, 8), 4)
    assert.strictEqual(labelEvery(0, 8), 1)
  })
})

describe('minuteMarks', () => {
  test('marks a session at round minutes, six at most', () => {
    assert.deepStrictEqual([...minuteMarks(0, 81)], [0, 15, 30, 45, 60, 75])
    assert.deepStrictEqual([...minuteMarks(0, 5)], [0, 1, 2, 3, 4, 5])
    assert.deepStrictEqual([...minuteMarks(0, 48)], [0, 10, 20, 30, 40])
    assert.deepStrictEqual([...minuteMarks(3, 48)], [10, 20, 30, 40])
    assert.deepStrictEqual([...minuteMarks(0, 0)], [0])
    // A day of trail
    assert.deepStrictEqual([...minuteMarks(0, 1500)], [0, 360, 720, 1080, 1440])
  })

  test('says a mark as a length', () => {
    assert.strictEqual(minuteMark(0), '0')
    assert.strictEqual(minuteMark(45), '45\u00A0min')
    assert.strictEqual(minuteMark(60), '1\u00A0h')
    assert.strictEqual(minuteMark(75), '1\u00A0h\u00A015')
  })
})

describe('arrowKey', () => {
  test('lands on the latest mark first, then steps', () => {
    assert.strictEqual(arrowKey(key('ArrowLeft'), 5, null, 3), 3)
    assert.strictEqual(arrowKey(key('ArrowRight'), 5, null, 3), 3)
    assert.strictEqual(arrowKey(key('ArrowLeft'), 5, 3, 3), 2)
    assert.strictEqual(arrowKey(key('ArrowRight'), 5, 3, 3), 4)
  })

  test('stops at both ends, and jumps to them', () => {
    assert.strictEqual(arrowKey(key('ArrowLeft'), 5, 0, 4), 0)
    assert.strictEqual(arrowKey(key('ArrowRight'), 5, 4, 4), 4)
    assert.strictEqual(arrowKey(key('Home'), 5, 3, 4), 0)
    assert.strictEqual(arrowKey(key('End'), 5, null, 2), 4)
    // No mark has data: the first one
    assert.strictEqual(arrowKey(key('ArrowLeft'), 5, null, -1), 0)
  })

  test('leaves the other keys, the modified ones and an empty chart alone', () => {
    assert.isUndefined(arrowKey(key('Tab'), 5, 2, 4))
    assert.isUndefined(arrowKey(key('ArrowLeft', { alt: true }), 5, 2, 4))
    assert.isUndefined(arrowKey(key('ArrowRight', { shift: true }), 5, 2, 4))
    assert.isUndefined(arrowKey(key('ArrowLeft'), 0, null, -1))
  })
})

describe('keptOnTouch', () => {
  test('keeps the readout when a finger lifts, clears it when a mouse leaves', () => {
    const left = keptOnTouch('left')
    assert.isUndefined(left({ pointerType: 'touch' }))
    assert.strictEqual(left({ pointerType: 'mouse' }), 'left')
    assert.strictEqual(left({ pointerType: 'pen' }), 'left')
  })
})
