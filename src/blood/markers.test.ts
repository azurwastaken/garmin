import { describe, expect, test } from '@effect/vitest'
import { Record as Rec } from 'effect'

import { BIODATABASE, changeLimit, EUBIVAS, inUnit, MARKER_KEYS, MARKERS } from './markers.ts'
import type { MarkerKey } from './markers.ts'

// The catalogue against figures worked out outside the app: the reference change values from the
// published CVs (log-normal, to 0.1), the factors from molar masses (within 0.2 %)

describe('the markers', () => {
  test('are the fifty of the catalogue, each variation with its source', () => {
    expect(MARKER_KEYS).toHaveLength(50)
    expect(Rec.keys(MARKERS)).toStrictEqual([...MARKER_KEYS])
    for (const spec of Rec.values(MARKERS)) {
      expect([EUBIVAS, BIODATABASE, undefined]).toContain(spec.variation?.source)
    }
  })

  test.for<[MarkerKey, string, string]>([
    ['albumin', '8.4', '7.8'],
    ['alt', '37.3', '27.1'],
    ['ck', '49.3', '33.0'],
    ['crp', '134.1', '57.3'],
    ['ferritin', '54.9', '35.4'],
    ['glucose', '14.0', '12.3'],
    ['hemoglobin', '9.2', '8.5'],
    ['iron', '123.5', '55.2'],
    ['potassium', '11.5', '10.3'],
    ['sodium', '1.9', '1.8'],
    ['triglycerides', '72.6', '42.1'],
    ['tsh', '68.3', '40.6'],
  ])('%s changes past +%s %% or −%s %%', ([key, up, down]) => {
    const variation = MARKERS[key].variation
    expect(variation).not.toBeNull()
    const limit = changeLimit(variation ?? { cvi: 0, cva: 0 })
    expect([limit.up.toFixed(1), limit.down.toFixed(1)]).toStrictEqual([up, down])
  })

  test('has no variation where none is published: a change without a verdict', () => {
    for (const key of [
      'vitamin_d',
      'vitamin_b12',
      'neutrophils',
      'lymphocytes',
      'adjusted_calcium',
      'egfr',
      'transferrin_saturation',
    ] as const) {
      expect(MARKERS[key].variation).toBeNull()
    }
  })

  test.for<[MarkerKey, string, number]>([
    ['glucose', 'g/L', 5.5507],
    ['creatinine', 'mg/dL', 88.402],
    ['urea', 'g/L', 16.651],
    ['ldl', 'mg/dL', 0.025863],
    ['adjusted_calcium', 'mg/L', 0.024951],
    ['ft4', 'ng/dL', 12.872],
    ['vitamin_d', 'ng/mL', 2.496],
    ['vitamin_b12', 'pg/mL', 0.73781],
    ['testosterone', 'ng/mL', 3.4672],
    ['cortisol', 'µg/dL', 27.589],
    ['iron', 'µg/dL', 0.17907],
    ['hemoglobin', 'mmol/L', 16.114],
    ['hemoglobin', 'g/dL', 10],
    ['leukocytes', '/mm³', 0.001],
    ['platelets', '10⁹/L', 1],
    ['neutrophils', '10^3/µL', 1],
  ])('%s in %s is %s times its unit', ([key, unit, factor]) => {
    expect(Math.abs((inUnit(key, 1, unit) ?? 0) / factor - 1)).toBeLessThan(0.002)
  })

  test.for<[MarkerKey, string, number | null]>([
    // the micro sign and the Greek mu are one, and spaces or case change nothing
    ['creatinine', 'µmol/L', 88],
    ['creatinine', '\u03BCmol/L', 88],
    ['creatinine', ' µmol / l ', 88],
    // G/L is cells for the leukocytes, grams for haemoglobin: each in its own table
    ['leukocytes', 'g/l', 88],
    ['hemoglobin', 'G/L', 88],
    ['leukocytes', '/µL', 0.088],
    // What a table does not know is never guessed
    ['potassium', 'mg/L', null],
    ['hba1c', 'mmol/mol', null],
    ['lpa', 'nmol/L', null],
    ['egfr', 'mL/min/1,73m²', 88],
  ])('reads 88 %s of %s', ([key, unit, expected]) => {
    const value = inUnit(key, 88, unit)
    expect(value === null ? null : Number(value.toFixed(6))).toBe(expected)
  })

  // The ways labs' software writes one unit, each read as the one the table knows
  test.for<[MarkerKey, string, string]>([
    ['leukocytes', '10*9/L', 'G/L'],
    ['leukocytes', 'x10^9/L', 'G/L'],
    ['leukocytes', 'x 10⁹/L', 'G/L'],
    ['leukocytes', '10E9/L', 'G/L'],
    ['leukocytes', '10*3/µL', 'G/L'],
    ['platelets', '/uL', '/mm3'],
    ['hemoglobin', 'g/100 mL', 'g/dL'],
    ['glucose', 'mg/100 mL', 'mg/dL'],
    ['creatinine', 'umol/L', 'µmol/L'],
    ['ferritin', 'ug/L', 'µg/L'],
    ['tsh', 'uUI/mL', 'µUI/mL'],
    ['tsh', 'µIU/mL', 'µUI/mL'],
    ['tsh', 'mIU/L', 'mUI/L'],
    ['ck', 'IU/L', 'UI/L'],
  ])('reads %s in %s as in %s', ([key, written, known]) => {
    expect(inUnit(key, 1, written)).not.toBeNull()
    expect(inUnit(key, 1, written)).toBe(inUnit(key, 1, known))
  })

  // Nothing guessed beyond them: an enzyme's U is no micro sign, a count no mass
  test.for<[MarkerKey, string]>([
    ['hemoglobin', '10*9/L'],
    ['ck', 'µkat/L'],
    ['leukocytes', '10*6/L'],
    ['creatinine', 'mol/L'],
    ['potassium', ''],
  ])('leaves %s in %s unknown', ([key, written]) => {
    expect(inUnit(key, 1, written)).toBeNull()
  })

  test('reads U/L and UI/L alike for an enzyme, never as micro units', () => {
    expect(inUnit('ck', 1, 'U/L')).toBe(1)
    expect(inUnit('ck', 1, 'UI/L')).toBe(1)
  })
})
