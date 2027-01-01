import { describe, expect, test } from '@effect/vitest'
import { Array as Arr, Record as Rec, Result } from 'effect'

import { codeTyped } from '../../food/code.ts'
import type { Product } from '../../food/product.ts'

import { resumed, scanned } from './scan.ts'
import type { Scan, ScanEvent } from './scan.ts'

const CODE = Result.getOrThrow(codeTyped('2012345678903'))
const OTHER = Result.getOrThrow(codeTyped('20123451'))
const PRODUCT: Product = {
  code: CODE,
  name: 'Yaourt nature',
  unit: 'g',
  nutrients: { kcal: 62, protein_g: 4.1, carb_g: 4.7, fat_g: 3 },
}

// Every step, and every event on each: 7 on 5
const STEPS = {
  filming: { at: 'filming', code: null },
  typing: { at: 'typing', typed: '2012345678903', blind: true, error: 'Trop court.' },
  asking: { at: 'asking', code: CODE },
  found: { at: 'found', product: PRODUCT },
  lost: { at: 'lost', code: CODE, why: { kind: 'unknown' } },
} satisfies Record<string, Scan>
const EVENTS = {
  read: { kind: 'read', code: OTHER },
  blind: { kind: 'blind' },
  'chose-typing': { kind: 'chose-typing' },
  typed: { kind: 'typed', text: '20123' },
  submitted: { kind: 'submitted' },
  found: { kind: 'found', product: PRODUCT },
  lost: { kind: 'lost', why: { kind: 'offline' } },
} satisfies Record<ScanEvent['kind'], ScanEvent>

const typing = (typed: string, more: { blind?: boolean; error?: string } = {}) => ({
  at: 'typing',
  typed,
  blind: false,
  error: null,
  ...more,
})
// What each one leads to; what is not here changes nothing
const LEADS: Record<keyof typeof STEPS, Partial<Record<ScanEvent['kind'], object>>> = {
  filming: {
    read: { at: 'filming', code: OTHER },
    blind: typing('', { blind: true }),
    'chose-typing': typing(''),
  },
  typing: {
    typed: typing('20123', { blind: true }),
    submitted: { at: 'asking', code: CODE },
  },
  asking: {
    found: { at: 'found', product: PRODUCT },
    lost: { at: 'lost', code: CODE, why: { kind: 'offline' } },
  },
  found: {},
  lost: { 'chose-typing': typing('2012345678903') },
}

describe('the steps of a code', () => {
  test('each event leads each step where it should, and nowhere when it is not its own', () => {
    for (const [step, scan] of Rec.toEntries(STEPS)) {
      for (const [kind, event] of Rec.toEntries(EVENTS)) {
        expect({ step, kind, to: scanned(scan, event) }).toStrictEqual({
          step,
          kind,
          to: LEADS[step][kind] ?? scan,
        })
      }
    }
  })

  test('a code read is the one searched, and goes on to the field with the film lost or left', () => {
    const read: Scan = { at: 'filming', code: CODE }
    expect(scanned(read, { kind: 'submitted' })).toStrictEqual({ at: 'asking', code: CODE })
    expect(scanned(read, { kind: 'blind' })).toStrictEqual(typing(CODE, { blind: true }))
    expect(scanned(read, { kind: 'chose-typing' })).toStrictEqual(typing(CODE))
  })

  test('digits that are no code are kept, with what is wrong, and searched for by nobody', () => {
    const wrong = typing('2012345678904')
    const typed: Scan = { at: 'typing', typed: '2012345678904', blind: false, error: null }
    expect(scanned(typed, { kind: 'submitted' })).toStrictEqual({
      ...wrong,
      error: 'Ce code n’est pas valide. Vérifie les chiffres.',
    })
    expect(scanned({ ...typed, typed: '201234567890' }, { kind: 'submitted' })).toStrictEqual(
      typing('201234567890', { error: 'Saisis les 8 ou 13 chiffres du code.' })
    )
  })

  test('come back to, the film and the search are the typed code, its digits kept', () => {
    const back: ReadonlyArray<readonly [Scan, object]> = [
      [STEPS.filming, typing('')],
      [{ at: 'filming', code: CODE }, typing(CODE)],
      [STEPS.typing, STEPS.typing],
      [STEPS.asking, typing(CODE)],
      [STEPS.found, STEPS.found],
      [STEPS.lost, STEPS.lost],
    ]
    expect(Arr.map(back, ([scan]) => resumed(scan))).toStrictEqual(
      Arr.map(back, ([, expected]) => expected)
    )
  })
})
