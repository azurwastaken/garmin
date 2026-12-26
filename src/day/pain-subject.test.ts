import { describe, expect, test } from 'vitest'

import { painSubject } from './brief.ts'

// The subject of the home's pain line, from the label the morning gives (structureLabel's)

describe('painSubject', () => {
  test('says the everyday name when the catalog gives one, with its side', () => {
    expect(painSubject('gastrocnémien médial (mollet), côté droit')).toBe('Ton mollet droit est')
    expect(painSubject('vaste latéral (quadriceps), côté gauche')).toBe('Ton quadriceps gauche est')
    expect(painSubject('tendon rotulien, côté droit')).toBe('Ton tendon rotulien droit est')
  })

  // The home had its own table: « Ton malléole latérale droit », « Ton tendons fibulaires droit
  // est », « Ton symphyse pubienne »
  test('agrees with the body page on every name', () => {
    expect(painSubject('malléole latérale, côté droit')).toBe('Ta malléole latérale droite est')
    expect(painSubject('tendons fibulaires, côté droit')).toBe('Tes tendons fibulaires droits sont')
    expect(painSubject('symphyse pubienne')).toBe('Ta symphyse pubienne est')
    expect(painSubject('digastrique, ventre antérieur, côté gauche')).toBe(
      'Ton digastrique gauche, ventre antérieur est'
    )
  })

  test('falls back on a plain subject for an id the catalog does not name', () => {
    expect(painSubject('patellar_tendon_r')).toBe('Ta douleur notée est')
  })

  // A midline structure is its bare French name, one word or more
  test('tells an id from a name of one word by its underscore', () => {
    expect(painSubject('sacrum')).toBe('Ton sacrum est')
    expect(painSubject('coccyx')).toBe('Ton coccyx est')
  })

  test('agrees another verb as it agrees « est »', () => {
    const gone = { one: 'ne fait plus mal', many: 'ne font plus mal' }
    expect(painSubject('tendons fibulaires, côté droit', gone)).toBe(
      'Tes tendons fibulaires droits ne font plus mal'
    )
    expect(painSubject('malléole latérale, côté gauche', gone)).toBe(
      'Ta malléole latérale gauche ne fait plus mal'
    )
  })
})
