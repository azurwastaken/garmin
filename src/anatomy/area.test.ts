import { describe, expect, test } from 'vitest'

import { areaOf, plainNames, wholeName } from './area.ts'

// An area of the catalog as one speaks of it, over made-up names

describe('an area as one speaks of it', () => {
  test('agrees the possessive and the side with the noun', () => {
    expect(areaOf('tendon d’Achille', 'left').said).toBe('ton tendon d’Achille gauche')
    expect(areaOf('bandelette ilio-tibiale', 'right').said).toBe(
      'ta bandelette ilio-tibiale droite'
    )
    expect(areaOf('rotule', 'right').said).toBe('ta rotule droite')
    expect(areaOf('moyen fessier', 'left').said).toBe('ton moyen fessier gauche')
  })

  test('says « ton » before a vowel, whatever the gender', () => {
    expect(areaOf('aponévrose plantaire', 'right').said).toBe('ton aponévrose plantaire droite')
  })

  test('puts the side before what is in brackets or after a comma', () => {
    expect(areaOf('vaste latéral (quadriceps)', 'right').said).toBe(
      'ton vaste latéral droit (quadriceps)'
    )
    expect(areaOf('digastrique, ventre antérieur', 'left').said).toBe(
      'ton digastrique gauche, ventre antérieur'
    )
  })

  test('reads the noun past an ordinal, and knows a plural', () => {
    expect(areaOf('10e côte', 'left').said).toBe('ta 10e côte gauche')
    expect(areaOf('5e métatarsien', 'right').said).toBe('ton 5e métatarsien droit')
    expect(areaOf('ligaments croisés', 'right')).toStrictEqual({
      said: 'tes ligaments croisés droits',
      name: 'ligaments croisés droits',
      plural: true,
      pronoun: 'ils',
    })
  })

  // The home's own table said « Ton malléole latérale droit », « Ton tendons fibulaires droit est »,
  // « Ton symphyse pubienne »
  test('knows the names the home once got wrong', () => {
    expect(areaOf('malléole latérale', 'right').said).toBe('ta malléole latérale droite')
    expect(areaOf('tendons fibulaires', 'right')).toStrictEqual({
      said: 'tes tendons fibulaires droits',
      name: 'tendons fibulaires droits',
      plural: true,
      pronoun: 'ils',
    })
    expect(areaOf('symphyse pubienne', 'midline').said).toBe('ta symphyse pubienne')
  })

  test('gives no side to the midline', () => {
    expect(areaOf('ligne blanche', 'midline').said).toBe('ta ligne blanche')
  })

  test('says a label by its everyday name, with the anatomical one when it differs', () => {
    expect(plainNames('gastrocnémien médial (mollet), côté droit')).toMatchObject({
      area: { name: 'mollet droit', pronoun: 'il' },
      anatomical: 'gastrocnémien médial',
    })
    expect(plainNames('tendon d’Achille, côté gauche')).toMatchObject({
      area: { said: 'ton tendon d’Achille gauche' },
      anatomical: null,
    })
    expect(plainNames('bourse sous-acromiale (bursite), côté droit')).toMatchObject({
      area: { name: 'bourse sous-acromiale droite', pronoun: 'elle' },
      anatomical: null,
    })
    expect(plainNames('gastrocnemius_medial_r')).toBeNull()
  })

  test('says a structure whole, the everyday name first', () => {
    expect(wholeName('gastrocnémien médial (mollet), côté droit')).toBe(
      'mollet droit, gastrocnémien médial'
    )
    expect(wholeName('rotule, côté gauche')).toBe('rotule gauche')
    expect(wholeName('gastrocnemius_medial_r')).toBe('gastrocnemius_medial_r')
  })
})
