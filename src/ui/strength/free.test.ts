import { describe, expect, test } from '@effect/vitest'
import { Array as Arr, Result, Schema } from 'effect'

import { instantOf } from '../../caffeine/intake.ts'
import { SavedLogJson } from '../../strength/log.ts'
import type { Choice } from '../../strength/strength.ts'

import {
  blockOf,
  blockWords,
  keptIn,
  KeptDraft,
  logOf,
  takesMore,
  withBlock,
  withoutBlock,
  written,
  wrongWords,
} from './free.ts'
import type { Draft, Typed } from './free.ts'
import { LUNGE, PLANK, ROW } from './testing.ts'

const START = Date.parse('2026-12-26T09:00:00.000Z')
const after = (minutes: number) => START + minutes * 60_000

type Added = readonly [Choice, Partial<Typed>]
const sent = (draft: Draft | null, [choice, typed]: Added, minutes = 0) =>
  blockOf(
    { sets: 3, amount: 10, kg: 30, ...typed },
    { choice, draft, at: instantOf(after(minutes)) }
  )
const wrongIn = (draft: Draft | null, ...added: Added) =>
  Result.match(sent(draft, added), { onFailure: (wrong) => wrong, onSuccess: () => null })
// Ten minutes from an exercise to the next
const noted = (first: Added, ...rest: ReadonlyArray<Added>) =>
  Arr.reduce(rest, withBlock(null, Result.getOrThrow(sent(null, first))), (draft, added, index) =>
    withBlock(draft, Result.getOrThrow(sent(draft, added, (index + 1) * 10)))
  )
// So many exercises of 30 sets, and a last one
const many = (choice: Choice, exercises: number, last: number) =>
  noted(
    [choice, { sets: last }],
    ...Arr.makeBy(exercises, (n): Added => [{ ...choice, id: `other_${n}` }, { sets: 30 }])
  )

describe('The sets a free session adds', () => {
  test('each field has its bounds, the first wrong one is named', () => {
    const wrongs = (field: keyof Typed, typed: ReadonlyArray<number | null>, choice = ROW) =>
      Arr.map(typed, (value) => wrongIn(null, choice, { [field]: value }))

    expect(wrongs('sets', [null, 0, 2.5, 31])).toStrictEqual(Arr.replicate('sets', 4))
    expect(wrongs('sets', [1, 30])).toStrictEqual([null, null])
    expect(wrongs('amount', [null, 0, 9.5, 301])).toStrictEqual(Arr.replicate('amount', 4))
    expect(wrongs('amount', [1, 300])).toStrictEqual([null, null])
    expect(wrongs('amount', [0, 301, 3600, 3601], PLANK)).toStrictEqual([
      'amount',
      null,
      null,
      'amount',
    ])
    expect(wrongs('kg', [null, -1, 500.5])).toStrictEqual(Arr.replicate('kg', 3))
    expect(wrongs('kg', [0, 22.5, 500])).toStrictEqual([null, null, null])
    expect(wrongs('kg', [null], PLANK)).toStrictEqual([null])
    expect(wrongIn(null, ROW, { sets: 0, amount: 0, kg: null })).toBe('sets')
    expect(wrongIn(null, ROW, { amount: 0, kg: null })).toBe('amount')
  })

  test('30 sets an exercise, those already noted among them; 400 in all, a side never one', () => {
    const begun = noted([ROW, { sets: 28 }])

    expect(wrongIn(begun, ROW, { sets: 3 })).toBe('sets')
    expect(wrongIn(begun, ROW, { sets: 2 })).toBe(null)
    expect(wrongIn(begun, LUNGE, { sets: 30 })).toBe(null)
    expect(wrongIn(many(ROW, 13, 9), PLANK, { sets: 1 })).toBe(null)
    expect(wrongIn(many(ROW, 13, 10), PLANK, { sets: 1 })).toBe('full')
    expect(wrongIn(many(LUNGE, 6, 20), PLANK, { sets: 1 })).toBe(null)
    expect(Schema.is(SavedLogJson)(logOf(many(LUNGE, 13, 10)))).toBe(true)
  })

  test('each refusal says what to put right', () => {
    expect(
      Arr.map(['sets', 'full', 'amount', 'kg'] as const, (wrong) => wrongWords(wrong, ROW))
    ).toStrictEqual([
      'Vérifie le nombre de séries. La limite est de 30 par exercice.',
      'Vérifie le nombre de séries. La limite est de 400 par séance.',
      'Saisis de 1 à 300 répétitions.',
      'Saisis une charge entre 0 et 500\u00A0kg.',
    ])
    expect(wrongWords('amount', PLANK)).toBe('Saisis une durée de 1 à 3\u00A0600 secondes.')
  })

  test('in words: how many, of what, its sides, its load', () => {
    const draft = noted([ROW, {}], [LUNGE, { kg: 16 }], [PLANK, { sets: 1, amount: 45 }])

    expect(Arr.map(draft.blocks, blockWords)).toStrictEqual([
      '3 séries de 10 · 30 kg',
      '3 séries de 10 par côté · 16 kg par main',
      '1 série de 45 s',
    ])
  })
})

describe('A free session', () => {
  test('takes no more four hours after its last exercise, emptied it does', () => {
    const draft = noted([ROW, {}], [PLANK, {}])

    expect(takesMore(draft, after(10 + 240))).toBe(true)
    expect(takesMore(draft, after(10 + 241))).toBe(false)
    expect(sent(draft, [ROW, { sets: 0 }], 10 + 241)).toStrictEqual(Result.fail('late'))
    expect(takesMore(withoutBlock(noted([ROW, {}]), instantOf(START)), after(1000))).toBe(true)
  })

  test('keeps the hour it was begun when its first exercise goes', () => {
    const draft = noted([ROW, {}], [PLANK, {}])

    expect(withoutBlock(draft, instantOf(START))).toStrictEqual({
      begun: instantOf(START),
      blocks: [draft.blocks[1]],
    })
  })

  test('goes to the logbook a row a set, a row a side, an exercise come back to going on', () => {
    const log = logOf(
      noted(
        [ROW, { sets: 2 }],
        [LUNGE, { sets: 2, amount: 8, kg: 16 }],
        [PLANK, { sets: 1, amount: 45 }],
        [ROW, { sets: 1, amount: 6, kg: 40 }]
      )
    )

    expect(
      Arr.map(log.sets, ({ exercise, set, side, reps, seconds, weight_kg }) => [
        exercise,
        set,
        side,
        reps,
        seconds,
        weight_kg,
      ])
    ).toStrictEqual([
      [ROW.id, 1, null, 10, null, 30],
      [ROW.id, 2, null, 10, null, 30],
      [LUNGE.id, 1, 'left', 8, null, 16],
      [LUNGE.id, 1, 'right', 8, null, 16],
      [LUNGE.id, 2, 'left', 8, null, 16],
      [LUNGE.id, 2, 'right', 8, null, 16],
      [PLANK.id, 1, null, null, 45, null],
      [ROW.id, 3, null, 6, null, 40],
    ])
    expect([log.time, log.finished]).toStrictEqual([instantOf(START), instantOf(after(30))])
  })

  test('is read back from this browser; the page’s own where nothing reads', () => {
    const draft = noted([ROW, {}])
    const own = noted([PLANK, {}])

    for (const kept of [KeptDraft.Open({ draft }), KeptDraft.Ended({ draft })]) {
      expect(keptIn(written(kept), own)).toStrictEqual(kept)
    }
    for (const stored of [null, '{', '{"_tag":"Open","draft":{"begun":"hier","blocks":[]}}']) {
      expect(keptIn(stored, own)).toStrictEqual(KeptDraft.Open({ draft: own }))
    }
  })
})
