import { Array as Arr, Result } from 'effect'
import { describe, expect, test } from 'vitest'

import type { HevyPreview } from '../../strength/import-hevy.ts'

import { chosenIn, chosenWords, KEEP, leftOut, linksOf } from './hevy-stage.ts'

const ROWS = [
  { id: 'barbell_bent_over_row', name: 'Tirage à la barre' },
  { id: 'dumbbell_row_bilateral', name: 'Tirage avec haltères' },
]

const previewOf = (change: Partial<HevyPreview> = {}): HevyPreview => ({
  today: '2026-12-26',
  read: 6,
  add: 4,
  aside: 2,
  left: { unset: 0, ahead: 0 },
  noted: [],
  unsure: [],
  ...change,
})

// Twelve names, the most done first, every other one with an exercise proposed
const names = Arr.makeBy(12, (index) => `Row ${index + 1}`)
const preview = previewOf({
  unsure: Arr.map(names, (name, index) => ({
    name,
    guess: index % 2 === 0 ? 'barbell_bent_over_row' : null,
    among: ROWS,
  })),
})
const valuesOf = (links: ReturnType<typeof linksOf>) => Arr.map(links, ({ value }) => value)

describe('the names of a file, each to an exercise or kept', () => {
  test('the ten most done are on what is proposed, or ask; the others keep their name', () => {
    const links = linksOf({ preview, chosen: {}, lost: [] }, {})
    expect(valuesOf(links)).toStrictEqual([
      ...Arr.flatten(Arr.replicate(['barbell_bent_over_row', ''], 5)),
      KEEP,
      KEEP,
    ])
    expect(
      Result.match(chosenIn(links), { onFailure: ({ name }) => name, onSuccess: () => null })
    ).toBe('Row 2')
  })

  test('one whose exercise went asks again, wherever it stands; every other stays as it was said', () => {
    const chosen = { 'Row 1': null, 'Row 2': 'dumbbell_row_bilateral', 'Row 3': null }
    const few = previewOf({ unsure: Arr.take(preview.unsure, 4) })
    // Its list proposes another now: not chosen in its place
    const links = linksOf({ preview: few, chosen, lost: ['Row 4'] }, {})
    expect(valuesOf(links)).toStrictEqual([KEEP, 'dumbbell_row_bilateral', KEEP, ''])
    const late = linksOf({ preview, chosen: {}, lost: ['Row 12'] }, {})
    expect(Arr.map(Arr.drop(late, 10), ({ value, open }) => [value, open])).toStrictEqual([
      [KEEP, false],
      ['', true],
    ])
    expect(
      chosenIn(linksOf({ preview: few, chosen, lost: ['Row 4'] }, { 'Row 4': KEEP }))
    ).toStrictEqual(Result.succeed({ ...chosen, 'Row 4': null }))
  })

  test('they are counted in words', () => {
    expect(chosenWords({ a: 'plank', b: null, c: 'push_ups' })).toBe(
      '2 noms reliés · 1 nom conservé'
    )
    expect(chosenWords({ a: null })).toBe('1 nom conservé')
  })
})

test('the sessions left out say why, unless their name does', () => {
  const words = (change: Partial<HevyPreview>) => {
    const left = leftOut(previewOf(change))
    return left === null ? null : [left.label, left.count, ...left.why]
  }
  expect(words({})).toBe(null)
  expect(words({ left: { unset: 1, ahead: 0 } })).toStrictEqual(['Sans série à noter', 1])
  expect(words({ left: { unset: 1, ahead: 2 } })).toStrictEqual([
    'Séances écartées',
    3,
    '1 séance ne contient aucune série à importer.',
    '2 séances ont une date à venir.',
  ])
  expect(words({ read: 2, add: 0, aside: 0, left: { unset: 2, ahead: 0 } })).toStrictEqual([
    'Séances écartées',
    2,
    'Ces séances ne contiennent aucune série à importer.',
  ])
})
