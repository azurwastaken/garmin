import { it } from '@effect/vitest'
import { Array as Arr, Effect, Record as Rec, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { anatomyCatalog } from '../../test/fixtures.ts'

import {
  CatalogJson,
  bodyMismatch,
  closestIds,
  isShown,
  labelFrom,
  painLevel,
  pinRadius,
  readPalette,
  searchStructures,
  structureLabel,
} from './catalog.ts'
import type { Catalog, Layer } from './catalog.ts'

const catalog: Catalog = anatomyCatalog
const everything = () => true
const ids = (found: ReadonlyArray<readonly [string, unknown]>) => Arr.map(found, ([id]) => id)

describe('the structures', () => {
  test('names a structure with the side the note gives', () => {
    expect(structureLabel('vaste latéral (quadriceps)', 'right')).toBe(
      'vaste latéral (quadriceps), côté droit'
    )
    expect(structureLabel('ligne blanche', 'left')).toBe('ligne blanche, côté gauche')
    expect(structureLabel('ligne blanche', 'midline')).toBe('ligne blanche')
    // By its id, which stays when the catalog is not there
    expect(labelFrom(catalog)('vastus_lateralis_r')).toBe('vaste latéral (quadriceps), côté droit')
    expect(labelFrom(null)('vastus_lateralis_r')).toBe('vastus_lateralis_r')
  })

  test('peels by layer and side, the midline always on its side', () => {
    const muscles = new Set<Layer>(['muscle'])
    expect(isShown({ kind: 'muscle', side: 'right' }, muscles, 'both')).toBe(true)
    expect(isShown({ kind: 'muscle', side: 'right' }, muscles, 'left')).toBe(false)
    expect(isShown({ kind: 'fascia', side: 'midline' }, new Set(['surface']), 'left')).toBe(true)
    expect(isShown({ kind: 'cartilage', side: 'left' }, new Set(['ligament']), 'left')).toBe(true)
    expect(isShown({ kind: 'fascia', side: 'midline' }, muscles, 'both')).toBe(false)
  })

  test('finds a structure by its French, older French or English name, or its id', () => {
    // By French name: "tendon proximal du vaste latéral" before "vaste latéral (quadriceps)"
    expect(ids(searchStructures(catalog, 'VASTE LATERAL', everything))).toStrictEqual([
      'vastus_lateralis_proximal_tendon_l',
      'vastus_lateralis_proximal_tendon_r',
      'vastus_lateralis_l',
      'vastus_lateralis_r',
    ])
    expect(ids(searchStructures(catalog, 'vaste externe', everything))).toStrictEqual([
      'vastus_lateralis_l',
      'vastus_lateralis_r',
    ])
    expect(ids(searchStructures(catalog, 'patellar', everything))).toStrictEqual([
      'patellar_ligament_r',
    ])
    expect(ids(searchStructures(catalog, 'ligne', (id) => id !== 'linea_alba'))).toStrictEqual([])
    expect(searchStructures(catalog, '', everything)).toHaveLength(6)
  })

  test('names the ids nearest an unknown one, the asked side first', () => {
    expect(closestIds(catalog, 'vastus_lateralis_right', 'right')[0]).toBe('vastus_lateralis_r')
    expect(closestIds(catalog, 'vaste_lateral_droit', 'right')[0]).toBe('vastus_lateralis_r')
    expect(closestIds(catalog, 'vastus_lateralis_left', 'left')).toStrictEqual([
      'vastus_lateralis_l',
      'vastus_lateralis_proximal_tendon_l',
      'vastus_lateralis_r',
    ])
    expect(closestIds(catalog, 'achilles', 'left')).toStrictEqual([])
  })
})

describe('the names as read', () => {
  const read = Schema.decodeUnknownEffect(CatalogJson)
  const achilles = {
    achilles_tendon_l: {
      latin: 'tendo calcaneus',
      english: 'Achilles tendon',
      french: "tendon d'Achille",
      french_alt: "tendon calcanéen d'Achille",
      kind: 'tendon',
      side: 'left',
      region: 'lower_leg',
    },
  }

  // The catalogue's straight apostrophe once reached the pages, each set to fix it
  it.effect('take the typographic apostrophe, once and for every page', () =>
    Effect.gen(function* () {
      const found = yield* read(achilles)
      expect(found['achilles_tendon_l']?.french).toBe('tendon d’Achille')
      expect(found['achilles_tendon_l']?.french_alt).toBe('tendon calcanéen d’Achille')
      const again = yield* read(yield* Schema.encodeEffect(CatalogJson)(found))
      expect(again).toStrictEqual(found)
    })
  )

  it.effect('are still found with either apostrophe typed', () =>
    Effect.gen(function* () {
      const found = yield* read(achilles)
      for (const query of ["d'achille", 'd’achille', 'achille']) {
        expect(ids(searchStructures(found, query, everything))).toStrictEqual(['achilles_tendon_l'])
      }
    })
  )
})

describe('a pinned pain', () => {
  test('fits the catalog: a known structure, on its side, a point on the model', () => {
    const body = { structure: 'vastus_lateralis_r', point: [-0.12, 0.62, 0.03] } as const
    expect(bodyMismatch({ ...body, side: 'right' }, catalog)).toBeNull()
    expect(bodyMismatch({ structure: 'linea_alba', side: 'left' }, catalog)).toBeNull()
    expect(bodyMismatch({ structure: 'vastus_lateralis_r', side: 'left' }, catalog)).toBe(
      'vastus_lateralis_r is on the right side, not left.'
    )
    expect(bodyMismatch({ structure: 'vastus_lateralis_right', side: 'right' }, catalog)).toBe(
      'Unknown structure "vastus_lateralis_right"; closest: vastus_lateralis_r, vastus_lateralis_proximal_tendon_r, vastus_lateralis_l.'
    )
    for (const structure of ['__proto__', 'constructor', 'achilles_tendon_l']) {
      expect(bodyMismatch({ structure, side: 'left' }, catalog)).toMatch(/^Unknown structure/u)
    }
  })

  test('refuses a point off the model, with or without the catalog', () => {
    for (const known of [catalog, null]) {
      expect(bodyMismatch({ structure: 'x', side: 'right', point: [1.9, 1.9, 1.9] }, known)).toBe(
        'The point [1.9,1.9,1.9] is outside the anatomy model.'
      )
      expect(
        bodyMismatch({ structure: 'vastus_lateralis_r', side: 'right', point: [0, -0.2, 0] }, known)
      ).toMatch(/outside/u)
    }
    // Without the catalog, any id the schema takes
    expect(bodyMismatch({ structure: 'x', side: 'right', point: [-0.12, 0.62, 0.03] }, null)).toBe(
      null
    )
  })

  test('takes a point anywhere on the whole body, head to toes and out to the hands', () => {
    // The top of the head, the upper back, a hand
    for (const point of [
      [0, 1.7, 0.02],
      [0.05, 1.4, -0.12],
      [-0.33, 0.85, 0.02],
    ] as const) {
      expect(bodyMismatch({ structure: 'x', side: 'right', point }, null)).toBeNull()
    }
    // Above the head, past the hands
    for (const point of [
      [0, 1.8, 0],
      [0.45, 0.85, 0],
    ] as const) {
      expect(bodyMismatch({ structure: 'x', side: 'right', point }, null)).toMatch(/outside/u)
    }
  })

  test('takes its colour and size from its intensity', () => {
    expect(Arr.map([0, 3, 4, 6, 7, 10], (pain) => painLevel(pain))).toStrictEqual([
      'low',
      'low',
      'mid',
      'mid',
      'high',
      'high',
    ])
    expect(pinRadius(0)).toBeCloseTo(0.006)
    expect(pinRadius(10)).toBeCloseTo(0.018)
  })
})

describe('the scene palette', () => {
  const style = (sheet: Record<string, string>) => ({
    getPropertyValue: (name: string) => sheet[name] ?? '',
  })
  const sheet: Record<string, string> = {
    '--page': ' #f5f5f3',
    '--ink': '#0a0a0a ',
    '--axis': '#8a8a86',
    '--series-1': ' #0f6b67',
    '--good': '#a3e635',
    '--warning-ink': '#fbbf24',
    '--critical': ' #ff5470',
    '--sport': ' #0a6be0',
    '--body-drawing': ' ink',
  }

  test("reads the sheet's variables, trimmed", () => {
    expect(readPalette(style(sheet))).toStrictEqual({
      stage: '#f5f5f3',
      base: '#0a0a0a',
      axis: '#8a8a86',
      highlight: '#0f6b67',
      pain: { low: '#a3e635', mid: '#fbbf24', high: '#ff5470' },
      // One blue at two strengths: look.ts's opacities tell them apart
      worked: { primary: '#0a6be0', secondary: '#0a6be0' },
      drawing: 'ink',
    })
  })

  test('draws the body as a hologram only when the sheet says so, in ink otherwise', () => {
    const drawing = (value: string | undefined) =>
      readPalette(
        style(
          value === undefined
            ? Rec.remove(sheet, '--body-drawing')
            : { ...sheet, '--body-drawing': value }
        )
      ).drawing
    expect(drawing(' hologram ')).toBe('hologram')
    expect(drawing('ink')).toBe('ink')
    expect(drawing(undefined)).toBe('ink')
    expect(drawing('neon')).toBe('ink')
    expect(drawing('Hologram')).toBe('ink')
  })
})
