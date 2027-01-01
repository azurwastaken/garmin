import { describe, expect, test } from '@effect/vitest'
import { Option, Result, Schema, String as Str } from 'effect'

import { codeTyped } from './code.ts'
import { AnswerJson, knownOfProduct, productOf } from './product.ts'

// Open Food Facts' answers, in the shape of its version 3.6, of products made up

const CODE = Result.getOrThrow(codeTyped('2012345678903'))
const decodeAnswer = Schema.decodeUnknownOption(AnswerJson)
const of = (answer: object) => productOf(CODE, Option.getOrThrow(decodeAnswer(answer)))

const read = (value: number, source = 'packaging') => ({ value, source, unit: 'g', modifier: '' })
const FIGURES = {
  'energy-kcal': read(62),
  'energy-kj': read(262),
  carbohydrates: read(4.7),
  proteins: read(4.1),
  fat: read(3),
}
const answered = (set: object | null) =>
  of({
    status: 'success',
    product: { product_name_fr: 'Yaourt nature', nutrition: { aggregated_set: set } },
  })
const sold = (nutrients: object, per: string | undefined = '100g') =>
  answered({ per, preparation: 'as_sold', nutrients })?.nutrients
const named = (names: object) => of({ product: names })?.name

const UNKNOWN = { kcal: null, protein_g: null, carb_g: null, fat_g: null }

describe('a product as Open Food Facts answers it', () => {
  test('gives its name, what it is counted in, and the four figures of its pack', () => {
    const product = answered({ per: '100g', preparation: 'as_sold', nutrients: FIGURES })
    expect(product).toStrictEqual({
      code: CODE,
      name: 'Yaourt nature',
      unit: 'g',
      nutrients: { kcal: 62, protein_g: 4.1, carb_g: 4.7, fat_g: 3 },
    })
    expect(answered({ per: '100ml', preparation: 'as_sold', nutrients: FIGURES })).toStrictEqual({
      ...product,
      unit: 'ml',
    })
  })

  test('0 g on the pack is 0; what is not said is not known', () => {
    expect(
      sold({ 'energy-kcal': read(0), carbohydrates: read(0), proteins: { source: 'packaging' } })
    ).toStrictEqual({ kcal: 0, protein_g: null, carb_g: 0, fat_g: null })
    expect(answered(null)?.nutrients).toStrictEqual(UNKNOWN)
    expect(of({ product: { product_name: 'Yaourt' } })).toMatchObject({
      unit: 'g',
      nutrients: UNKNOWN,
    })
  })

  test('the energy said in kJ alone is turned into kcal', () => {
    expect(sold({ 'energy-kj': read(2250) })?.kcal).toBe(537.8)
  })

  test('a figure its maker gave is taken; one they worked out themselves is not', () => {
    expect(sold({ ...FIGURES, fat: read(3, 'manufacturer') })?.fat_g).toBe(3)
    expect(sold({ ...FIGURES, fat: read(3, 'estimate') })?.fat_g).toBeNull()
    expect(sold({ ...FIGURES, fat: { value: 3 } })?.fat_g).toBeNull()
  })

  test('a figure that cannot be for 100 g is not known', () => {
    expect(
      sold({
        'energy-kcal': read(9000),
        carbohydrates: read(100.4),
        proteins: read(-1),
        fat: read(100),
      })
    ).toStrictEqual({ kcal: null, protein_g: null, carb_g: null, fat_g: 100 })
  })

  test('figures for a serving, a litre, nothing said, or the dish once made: none is', () => {
    for (const per of ['serving', '1l', '']) {
      expect(sold(FIGURES, per)).toStrictEqual(UNKNOWN)
    }
    for (const set of [
      { preparation: 'as_sold', nutrients: FIGURES },
      { per: '100g', preparation: 'prepared', nutrients: FIGURES },
      { per: '100g', nutrients: FIGURES },
    ]) {
      expect(answered(set)).toMatchObject({ unit: 'g', nutrients: UNKNOWN })
    }
  })

  test('is called by its French name, else the other, else its brand, else its code', () => {
    const all = { product_name_fr: ' Yaourt ', product_name: 'Yogurt', brands: 'La Laiterie' }
    expect(named(all)).toBe('Yaourt')
    expect(named({ ...all, product_name_fr: '  ' })).toBe('Yogurt')
    expect(named({ ...all, product_name_fr: null, product_name: '' })).toBe('La Laiterie')
    expect(named({})).toBe('Produit 2012345678903')
    expect(named({ product_name: Str.repeat('a', 300) })).toBe(Str.repeat('a', 200))
  })

  test('is none when the answer holds none', () => {
    expect(of({ status: 'failure' })).toBeNull()
    expect(of({ status: 'failure', product: null })).toBeNull()
  })

  test('starts the form with its figures for 100, the amount still to say', () => {
    const product = answered({ per: '100ml', preparation: 'as_sold', nutrients: FIGURES })
    expect(product === null ? null : knownOfProduct(product)).toStrictEqual({
      nutrients: { kcal: 62, protein_g: 4.1, carb_g: 4.7, fat_g: 3 },
      quantity: { amount: null, per: 100, unit: 'ml' },
    })
  })
})
