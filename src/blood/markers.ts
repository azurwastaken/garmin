import { Record as Rec, String as Str, pipe } from 'effect'

// The blood markers the app knows, without I/O, for the server and the browser alike: each one's
// French name, its unit and the others it converts from, its normal variation from one draw to the
// next, and the values a lab telephones a doctor for. Every figure comes with its source.

// Normal variation (CVA, the lab's own; CVI, the body's own, in percent): the EuBIVAS study
// (Carobene 2022, CCLM 60(4):505-517), else the 2014 database, which gives the CVI alone
export const EUBIVAS = 'https://doi.org/10.1515/cclm-2021-0370'
export const BIODATABASE = 'https://westgard.com/biodatabase1.htm'
// The values a British lab phones a clinician for: Royal College of Pathologists, G158 v2, May 2026
export const G158 = 'https://www.rcpath.org/asset/BB86B370-1545-4C5A-B5826A2C431934F5/'

export const MARKER_KEYS = [
  'hemoglobin',
  'hematocrit',
  'leukocytes',
  'neutrophils',
  'lymphocytes',
  'platelets',
  'ferritin',
  'iron',
  'transferrin',
  'transferrin_saturation',
  'glucose',
  'hba1c',
  'insulin',
  'creatinine',
  'egfr',
  'cystatin_c',
  'urea',
  'uric_acid',
  'cholesterol',
  'hdl',
  'ldl',
  'non_hdl',
  'triglycerides',
  'apob',
  'lpa',
  'sodium',
  'potassium',
  'chloride',
  'calcium',
  'adjusted_calcium',
  'magnesium',
  'phosphate',
  'ast',
  'alt',
  'ggt',
  'alp',
  'ldh',
  'ck',
  'bilirubin',
  'crp',
  'tsh',
  'ft4',
  'ft3',
  'vitamin_d',
  'vitamin_b12',
  'folate',
  'testosterone',
  'cortisol',
  'albumin',
  'total_protein',
] as const
export type MarkerKey = (typeof MARKER_KEYS)[number]

interface Variation {
  readonly cvi: number
  readonly cva: number
}

// G158's limits, in the marker's own unit; a value that reaches one is over it (its note a: ≤ and
// ≥). timesUpper: that many times the upper bound the lab printed
interface Alert {
  readonly low?: number
  readonly high?: number
  readonly timesUpper?: number
}

export interface MarkerSpec {
  readonly label: string
  readonly group: string
  readonly unit: string
  // The other units as printed, each with its factor to `unit`
  readonly units: Record<string, number>
  readonly variation: Variation | null
  readonly alert: Alert | null
}

const eubivas = (cva: number, cvi: number): Variation => ({ cva, cvi })
// The 2014 database gives no CVA: half the CVI, the usual desirable limit for imprecision
const cvi2014 = (cvi: number): Variation => ({ cva: cvi / 2, cvi })

// Their factors from molar masses (the check's units.py)
const CELLS = {
  '10^9/L': 1,
  'Giga/L': 1,
  '/mm3': 0.001,
  '/µL': 0.001,
  '10^3/mm3': 1,
  '10^3/µL': 1,
}
const ENZYME = { 'U/L': 1 }
const INTERNATIONAL_UNITS = { 'µUI/mL': 1, 'mU/L': 1, 'µU/mL': 1 }
const CHOLESTEROL = { 'g/L': 2.586, 'mg/dL': 0.02586 }
const CALCIUM = { 'mg/L': 0.02495, 'mg/dL': 0.2495 }
const EQUIVALENTS = { 'mEq/L': 1 }
const GRAMS_PER_DL = { 'g/dL': 10 }

const spec = (
  label: string,
  group: string,
  unit: string,
  units: Record<string, number>,
  variation: Variation | null,
  alert: Alert | null = null
): MarkerSpec => ({ label, group, unit, units, variation, alert })

const BLOOD = 'Numération'
const IRON = 'Fer'
const SUGAR = 'Sucre'
const KIDNEYS = 'Reins'
const LIPIDS = 'Lipides'
const SALTS = 'Ions et minéraux'
const LIVER = 'Foie et muscles'
const INFLAMMATION = 'Inflammation'
const THYROID = 'Thyroïde'
const VITAMINS = 'Vitamines'
const HORMONES = 'Hormones'
const PROTEINS = 'Protéines'

// A row's variation: eubivas(CVA, CVI) from the EuBIVAS study (EUBIVAS), cvi2014(CVI) from the 2014
// database (BIODATABASE), null where neither publishes one. Its alert: G158 (G158). Haemoglobin's is
// 70 g/L whatever the cells' size (G158 allows 50 for a micro- or macrocytic anaemia), the
// platelets' 600 G/L (it also lists 1,000): the safer of the two each time. The haematocrit's 55 %
// is on haemoglobin's line of Table B1
export const MARKERS: Record<MarkerKey, MarkerSpec> = {
  hemoglobin: spec('Hémoglobine', BLOOD, 'g/L', { 'g/dL': 10, 'mmol/L': 16.11 }, cvi2014(2.85), {
    low: 70,
    high: 190,
  }),
  hematocrit: spec('Hématocrite', BLOOD, '%', { 'L/L': 100 }, cvi2014(2.7), { high: 55 }),
  leukocytes: spec('Leucocytes', BLOOD, 'G/L', CELLS, cvi2014(11.4)),
  neutrophils: spec('Neutrophiles', BLOOD, 'G/L', CELLS, null, { low: 0.5, high: 50 }),
  lymphocytes: spec('Lymphocytes', BLOOD, 'G/L', CELLS, null, { high: 50 }),
  platelets: spec('Plaquettes', BLOOD, 'G/L', CELLS, cvi2014(9.1), { low: 30, high: 600 }),
  ferritin: spec('Ferritine', IRON, 'µg/L', { 'ng/mL': 1 }, cvi2014(14.2)),
  iron: spec(
    'Fer sérique',
    IRON,
    'µmol/L',
    { 'µg/dL': 0.1791, 'µg/L': 0.01791, 'mg/L': 17.91 },
    cvi2014(26.5)
  ),
  transferrin: spec('Transferrine', IRON, 'g/L', { 'mg/dL': 0.01 }, eubivas(2.69, 3.4)),
  transferrin_saturation: spec('Saturation de la transferrine', IRON, '%', {}, null),
  glucose: spec(
    'Glycémie',
    SUGAR,
    'mmol/L',
    { 'g/L': 5.551, 'mg/dL': 0.05551 },
    eubivas(0.58, 4.7),
    { low: 2.5, high: 25 }
  ),
  // mmol/mol is not converted: compared with another mmol/mol only
  hba1c: spec('Hémoglobine glyquée (HbA1c)', SUGAR, '%', {}, cvi2014(1.9)),
  insulin: spec('Insuline', SUGAR, 'mUI/L', INTERNATIONAL_UNITS, eubivas(3.1, 25.3)),
  creatinine: spec(
    'Créatinine',
    KIDNEYS,
    'µmol/L',
    { 'mg/L': 8.84, 'mg/dL': 88.4 },
    eubivas(1.1, 4.4),
    { high: 354 }
  ),
  egfr: spec('DFG estimé', KIDNEYS, 'mL/min/1,73m²', { 'mL/min/1.73m²': 1 }, null),
  cystatin_c: spec('Cystatine C', KIDNEYS, 'mg/L', {}, eubivas(2.54, 3.9)),
  urea: spec('Urée', KIDNEYS, 'mmol/L', { 'g/L': 16.65, 'mg/dL': 0.1665 }, eubivas(2.32, 14.1), {
    high: 30,
  }),
  uric_acid: spec(
    'Acide urique',
    KIDNEYS,
    'µmol/L',
    { 'mg/L': 5.948, 'mg/dL': 59.48 },
    eubivas(0.86, 8.32)
  ),
  cholesterol: spec('Cholestérol total', LIPIDS, 'mmol/L', CHOLESTEROL, eubivas(0.98, 5.18)),
  hdl: spec('Cholestérol HDL', LIPIDS, 'mmol/L', CHOLESTEROL, eubivas(0.56, 5.67)),
  ldl: spec('Cholestérol LDL', LIPIDS, 'mmol/L', CHOLESTEROL, eubivas(1.77, 8.46)),
  non_hdl: spec('Cholestérol non-HDL', LIPIDS, 'mmol/L', CHOLESTEROL, eubivas(1.47, 6.88)),
  triglycerides: spec(
    'Triglycérides',
    LIPIDS,
    'mmol/L',
    { 'g/L': 1.129, 'mg/dL': 0.01129 },
    eubivas(1.8, 19.8),
    { high: 30 }
  ),
  apob: spec('Apolipoprotéine B', LIPIDS, 'g/L', { 'mg/dL': 0.01 }, eubivas(1.5, 6.7)),
  // nmol/L does not convert: compared with another nmol/L only
  lpa: spec('Lipoprotéine (a)', LIPIDS, 'mg/L', { 'g/L': 1000, 'mg/dL': 10 }, eubivas(3.1, 8.9)),
  sodium: spec('Sodium', SALTS, 'mmol/L', EQUIVALENTS, eubivas(0.4, 0.53), {
    low: 120,
    high: 160,
  }),
  potassium: spec('Potassium', SALTS, 'mmol/L', EQUIVALENTS, eubivas(0.41, 3.92), {
    low: 2.5,
    high: 6.5,
  }),
  chloride: spec('Chlore', SALTS, 'mmol/L', EQUIVALENTS, eubivas(0.4, 0.98)),
  calcium: spec('Calcium', SALTS, 'mmol/L', CALCIUM, eubivas(0.85, 1.81)),
  adjusted_calcium: spec('Calcium corrigé', SALTS, 'mmol/L', CALCIUM, null, {
    low: 1.5,
    high: 3.5,
  }),
  magnesium: spec(
    'Magnésium',
    SALTS,
    'mmol/L',
    { 'mg/L': 0.04114, 'mg/dL': 0.4114 },
    eubivas(2.48, 2.88),
    { low: 0.4 }
  ),
  phosphate: spec(
    'Phosphore',
    SALTS,
    'mmol/L',
    { 'mg/L': 0.03229, 'mg/dL': 0.3229 },
    eubivas(2.87, 7.67),
    { low: 0.3 }
  ),
  ast: spec('ASAT', LIVER, 'UI/L', ENZYME, eubivas(5.5, 9.5), { timesUpper: 15 }),
  alt: spec('ALAT', LIVER, 'UI/L', ENZYME, eubivas(6.7, 9.3), { timesUpper: 15 }),
  ggt: spec('Gamma-GT', LIVER, 'UI/L', ENZYME, eubivas(8.7, 8.9)),
  alp: spec('Phosphatases alcalines', LIVER, 'UI/L', ENZYME, eubivas(2.8, 5.3)),
  ldh: spec('LDH', LIVER, 'UI/L', ENZYME, eubivas(1.2, 5.2)),
  ck: spec('Créatine kinase', LIVER, 'UI/L', ENZYME, eubivas(0.9, 14.5), { high: 5000 }),
  bilirubin: spec(
    'Bilirubine totale',
    LIVER,
    'µmol/L',
    { 'mg/L': 1.71, 'mg/dL': 17.1 },
    eubivas(2.98, 20.9)
  ),
  crp: spec('CRP', INFLAMMATION, 'mg/L', { 'mg/dL': 10 }, eubivas(11.1, 29.4), { high: 300 }),
  tsh: spec('TSH', THYROID, 'mUI/L', INTERNATIONAL_UNITS, eubivas(1.46, 18.9)),
  ft4: spec(
    'T4 libre',
    THYROID,
    'pmol/L',
    { 'ng/L': 1.287, 'pg/mL': 1.287, 'ng/dL': 12.87 },
    eubivas(1.71, 4.8)
  ),
  ft3: spec('T3 libre', THYROID, 'pmol/L', { 'ng/L': 1.536, 'pg/mL': 1.536 }, eubivas(1.77, 5)),
  vitamin_d: spec('Vitamine D', VITAMINS, 'nmol/L', { 'ng/mL': 2.496, 'µg/L': 2.496 }, null),
  vitamin_b12: spec('Vitamine B12', VITAMINS, 'pmol/L', { 'ng/L': 0.7378, 'pg/mL': 0.7378 }, null),
  folate: spec('Folates', VITAMINS, 'nmol/L', { 'µg/L': 2.266, 'ng/mL': 2.266 }, cvi2014(24)),
  testosterone: spec(
    'Testostérone',
    HORMONES,
    'nmol/L',
    { 'ng/mL': 3.467, 'µg/L': 3.467, 'ng/dL': 0.03467 },
    cvi2014(9.25)
  ),
  cortisol: spec(
    'Cortisol',
    HORMONES,
    'nmol/L',
    { 'µg/dL': 27.59, 'µg/L': 2.759, 'ng/mL': 2.759 },
    eubivas(3.6, 15.5)
  ),
  albumin: spec('Albumine', PROTEINS, 'g/L', GRAMS_PER_DL, eubivas(1.5, 2.5)),
  total_protein: spec('Protéines totales', PROTEINS, 'g/L', GRAMS_PER_DL, eubivas(0.97, 2.6)),
}

// A unit as the look-up reads it: NFKC (the micro sign becomes the Greek μ, 10⁹ becomes 109), no
// case, no space, and the ways labs' software writes one unit made one: 10*9, x10^9 and 10E9 as
// 10⁹, /100 mL as /dL, IU as UI, a u for the micro sign. Nothing is guessed beyond them: U/L stays
// an enzyme's unit
export const foldedUnit = (unit: string) =>
  pipe(
    unit,
    Str.normalize('NFKC'),
    Str.toLowerCase,
    Str.replaceAll(/\s+/gu, ''),
    Str.replace(/^[x×]?10[*^e]?(?=\d)/u, '10'),
    Str.replaceAll('/100ml', '/dl'),
    Str.replaceAll(/iu(?=\/)/gu, 'ui'),
    Str.replaceAll(/(^|\/)u(?=mol|g\/|g$|ui\/|l$)/gu, '$1\u03BC')
  )

// Each marker's own table, its keys folded: G/L is cells for the leukocytes, grams for haemoglobin
const FACTORS: Record<MarkerKey, ReadonlyMap<string, number>> = Rec.map(
  MARKERS,
  ({ unit, units }) =>
    new Map([
      [foldedUnit(unit), 1],
      ...Rec.collect(units, (other, factor): [string, number] => [foldedUnit(other), factor]),
    ])
)

// A product without the floating point's last digits, so that a value converted onto a limit is
// on it (0.1 × 3 is 0.30000000000000004)
export const withoutNoise = (value: number) => Number(value.toPrecision(12))

// The value in the marker's own unit; null in a unit its table does not know
export const inUnit = (marker: MarkerKey, value: number, unit: string): number | null => {
  const factor = FACTORS[marker].get(foldedUnit(unit))
  return factor === undefined ? null : withoutNoise(value * factor)
}

// The reference change value, log-normal as EuBIVAS works it out (PMC8340502), in percent: a rise
// past `up` or a fall past `down` is more than the marker's normal variation
export const changeLimit = (variation: { readonly cvi: number; readonly cva: number }) => {
  const k =
    1.96 *
    Math.SQRT2 *
    Math.sqrt(Math.log(1 + (variation.cva / 100) ** 2 + (variation.cvi / 100) ** 2))
  return { up: 100 * (Math.exp(k) - 1), down: 100 * (1 - Math.exp(-k)) }
}
